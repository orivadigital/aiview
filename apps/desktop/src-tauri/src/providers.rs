//! Requests to the person's AI provider, made here so the key never has to
//! exist inside the window.
//!
//! The window asks "send this to OpenAI"; this side checks that the address
//! really is OpenAI's, takes the key out of the system keychain, adds it, and
//! returns the answer. A page that somehow ran script in the window could ask
//! for explanations, but could not read the key or send it anywhere else.

use std::collections::HashMap;
use std::time::Duration;

use serde::Serialize;
use url::Url;

const SERVICE: &str = "app.aiview.desktop";

/// How the key travels for each provider, and the only host it may travel to.
struct Provider {
    host: &'static str,
    header: &'static str,
    prefix: &'static str,
}

fn provider(id: &str) -> Option<Provider> {
    let bearer = |host| Provider {
        host,
        header: "authorization",
        prefix: "Bearer ",
    };
    Some(match id {
        "anthropic" => Provider {
            host: "api.anthropic.com",
            header: "x-api-key",
            prefix: "",
        },
        "openai" => bearer("api.openai.com"),
        "google" => bearer("generativelanguage.googleapis.com"),
        "xai" => bearer("api.x.ai"),
        "deepseek" => bearer("api.deepseek.com"),
        _ => return None,
    })
}

/// A model on this machine: no key, and only ever this machine.
fn is_loopback(url: &Url) -> bool {
    match url.host() {
        Some(url::Host::Domain(name)) => name == "localhost",
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
        None => false,
    }
}

/// Decides whether a request may go out, and with which key header.
/// Returns the header name and the prefix its value takes, or nothing for a local model.
pub fn allow(id: &str, address: &str) -> Result<Option<(&'static str, &'static str)>, String> {
    let url = Url::parse(address).map_err(|_| "not an address".to_string())?;
    if id == "local" {
        return if is_loopback(&url) && matches!(url.scheme(), "http" | "https") {
            Ok(None)
        } else {
            Err("a local model must be on this computer".into())
        };
    }
    let known = provider(id).ok_or_else(|| format!("unknown provider: {id}"))?;
    if url.scheme() != "https" || url.host_str() != Some(known.host) || url.port().is_some() {
        return Err(format!(
            "{id} requests may only go to https://{}",
            known.host
        ));
    }
    Ok(Some((known.header, known.prefix)))
}

fn entry(id: &str) -> Result<keyring::Entry, String> {
    provider(id).ok_or_else(|| format!("unknown provider: {id}"))?;
    keyring::Entry::new(SERVICE, id).map_err(|e| e.to_string())
}

fn stored(id: &str) -> Result<Option<String>, String> {
    match entry(id)?.get_password() {
        Ok(key) => Ok(Some(key)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Saves the key the person pasted. It goes straight to the keychain.
#[tauri::command]
pub fn key_set(provider: String, key: String) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("empty key".into());
    }
    entry(&provider)?
        .set_password(key)
        .map_err(|e| e.to_string())
}

/// Whether a key is saved. The key itself is never handed back to the window.
#[tauri::command]
pub fn key_has(provider: String) -> Result<bool, String> {
    Ok(stored(&provider)?.is_some())
}

#[tauri::command]
pub fn key_forget(provider: String) -> Result<(), String> {
    match entry(&provider)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[derive(Serialize)]
pub struct Reply {
    status: u16,
    body: String,
}

/// Headers the window may set. Anything that carries identity is ours to set.
const PASSED_ON: [&str; 4] = [
    "content-type",
    "accept",
    "anthropic-version",
    "anthropic-beta",
];

/// Sends one request to a provider with the person's key attached.
#[tauri::command]
pub async fn provider_send(
    client: tauri::State<'_, reqwest::Client>,
    provider: String,
    url: String,
    method: String,
    headers: HashMap<String, String>,
    body: Option<String>,
) -> Result<Reply, String> {
    let auth = allow(&provider, &url)?;
    let method = match method.as_str() {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        other => return Err(format!("method not allowed: {other}")),
    };
    let mut request = client
        .request(method, &url)
        .timeout(Duration::from_secs(60));
    for (name, value) in &headers {
        if PASSED_ON.contains(&name.to_ascii_lowercase().as_str()) {
            request = request.header(name, value);
        }
    }
    if let Some((header, prefix)) = auth {
        // No key saved: answer as the provider would, so the window shows "check your key".
        let Some(key) = stored(&provider)? else {
            return Ok(Reply {
                status: 401,
                body: r#"{"error":{"message":"no key saved"}}"#.into(),
            });
        };
        request = request.header(header, format!("{prefix}{key}"));
    }
    if let Some(body) = body {
        request = request.body(body);
    }
    let response = request
        .send()
        .await
        .map_err(|e| e.without_url().to_string())?;
    let status = response.status().as_u16();
    let body = response
        .text()
        .await
        .map_err(|e| e.without_url().to_string())?;
    Ok(Reply { status, body })
}

#[cfg(test)]
mod tests {
    use super::allow;

    #[test]
    fn a_key_only_travels_to_its_own_provider() {
        assert_eq!(
            allow("anthropic", "https://api.anthropic.com/v1/messages"),
            Ok(Some(("x-api-key", "")))
        );
        assert_eq!(
            allow("openai", "https://api.openai.com/v1/chat/completions"),
            Ok(Some(("authorization", "Bearer ")))
        );
        assert!(allow("openai", "https://api.openai.com.evil.example/v1").is_err());
        assert!(allow("openai", "https://evil.example/?api.openai.com").is_err());
        assert!(allow("openai", "http://api.openai.com/v1").is_err());
        assert!(allow("openai", "https://api.openai.com:8443/v1").is_err());
        assert!(allow("openai", "https://user@evil.example/").is_err());
        assert!(allow("somebody", "https://api.openai.com/v1").is_err());
    }

    #[test]
    fn a_local_model_stays_on_this_computer_and_gets_no_key() {
        assert_eq!(
            allow("local", "http://127.0.0.1:11434/v1/chat/completions"),
            Ok(None)
        );
        assert_eq!(allow("local", "http://localhost:1234/v1/models"), Ok(None));
        assert_eq!(allow("local", "http://[::1]:8080/v1/models"), Ok(None));
        assert!(allow("local", "http://192.168.0.10:11434/v1").is_err());
        assert!(allow("local", "https://api.openai.com/v1").is_err());
        assert!(allow("local", "file:///etc/passwd").is_err());
    }
}
