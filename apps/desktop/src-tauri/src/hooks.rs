//! Control over agents that offer hooks (today: Claude Code).
//!
//! Two small jobs. First, a listener on this computer only, which the agent's
//! hooks call before it acts; each call is passed to the window, which decides,
//! and the answer travels back. Second, adding and removing AIView's own entry
//! in the agent's settings file, only when the person asks, leaving everything
//! else in that file exactly as it was.
//!
//! If AIView is closed the hooks cannot connect, and the agent treats that as
//! "no opinion": it behaves as if AIView had never been installed.

use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter, Manager, State};

/// Claude Code gives a hook ten minutes. Answer just before, so a call is never cut off.
const HOLD: Duration = Duration::from_secs(595);
const FIRST_PORT: u16 = 47_615;
const PORTS_TRIED: u16 = 20;
const MAX_BODY: u64 = 2 * 1024 * 1024;
/// How AIView recognises its own entry among the person's hooks.
const MARK: &str = "/aiview/hook/";
const EVENTS: [&str; 2] = ["PreToolUse", "PermissionRequest"];

pub struct Hooks {
    port: u16,
    token: String,
    next: AtomicU64,
    waiting: Mutex<HashMap<u64, Sender<Option<String>>>>,
}

#[derive(Clone, Serialize)]
struct Call {
    id: u64,
    agent: String,
    body: String,
}

fn random_token() -> Result<String, String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// The secret the hooks present, kept across restarts so the settings entry stays valid.
fn stored_token(dir: &Path) -> Result<String, String> {
    let file = dir.join("hook-token");
    if let Ok(token) = fs::read_to_string(&file) {
        if token.trim().len() >= 32 {
            return Ok(token.trim().to_string());
        }
    }
    let token = random_token()?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    fs::write(&file, &token).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&file, fs::Permissions::from_mode(0o600));
    }
    Ok(token)
}

/// Starts the listener. Returns nothing when no port could be opened: the app then only watches.
pub fn start(app: &AppHandle) -> Option<Hooks> {
    let dir = app.path().app_data_dir().ok()?;
    let token = stored_token(&dir).ok()?;
    let (server, port) = (FIRST_PORT..FIRST_PORT + PORTS_TRIED).find_map(|port| {
        tiny_http::Server::http(("127.0.0.1", port))
            .ok()
            .map(|s| (s, port))
    })?;

    let app = app.clone();
    thread::Builder::new()
        .name("hooks".into())
        .spawn(move || {
            for request in server.incoming_requests() {
                let app = app.clone();
                // One thread per call: a call may wait minutes for the person.
                let _ = thread::Builder::new()
                    .name("hook-call".into())
                    .spawn(move || answer(&app, request));
            }
        })
        .ok()?;

    Some(Hooks {
        port,
        token,
        next: AtomicU64::new(1),
        waiting: Mutex::new(HashMap::new()),
    })
}

fn header<'a>(request: &'a tiny_http::Request, name: &str) -> Option<&'a str> {
    request
        .headers()
        .iter()
        .find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name))
        .map(|h| h.value.as_str())
}

fn respond(request: tiny_http::Request, status: u16, body: String) {
    let json = tiny_http::Header::from_bytes("Content-Type", "application/json").expect("header");
    let _ = request.respond(
        tiny_http::Response::from_string(body)
            .with_status_code(status)
            .with_header(json),
    );
}

fn answer(app: &AppHandle, mut request: tiny_http::Request) {
    let hooks = app.state::<Option<Hooks>>();
    let Some(hooks) = hooks.as_ref() else {
        return respond(request, 503, String::new());
    };

    let agent = request.url().strip_prefix(MARK).map(str::to_string);
    let authorized =
        header(&request, "authorization") == Some(format!("Bearer {}", hooks.token).as_str());
    // A web page open in a browser could reach this port. Browsers always say where a POST comes from.
    let from_page = header(&request, "origin").is_some();
    let (Some(agent), true, false, true) = (
        agent,
        authorized,
        from_page,
        *request.method() == tiny_http::Method::Post,
    ) else {
        return respond(request, 403, String::new());
    };

    let mut body = String::new();
    if request
        .as_reader()
        .take(MAX_BODY)
        .read_to_string(&mut body)
        .is_err()
    {
        return respond(request, 400, String::new());
    }

    let id = hooks.next.fetch_add(1, Ordering::Relaxed);
    let (decided, decision) = channel();
    hooks
        .waiting
        .lock()
        .expect("hooks lock")
        .insert(id, decided);
    // Nobody listening means nobody can decide: no opinion, straight away.
    let reply = match app.emit("aiview://hook", Call { id, agent, body }) {
        Ok(()) => decision.recv_timeout(HOLD).ok().flatten(),
        Err(_) => None,
    };
    hooks.waiting.lock().expect("hooks lock").remove(&id);
    // An empty 200 is how a hook says "carry on as if I were not here".
    respond(request, 200, reply.unwrap_or_default());
}

/// The window's answer to one call. No body means no opinion.
#[tauri::command]
pub fn hook_reply(hooks: State<Option<Hooks>>, id: u64, body: Option<String>) {
    if let Some(hooks) = hooks.as_ref() {
        if let Some(decided) = hooks.waiting.lock().expect("hooks lock").remove(&id) {
            let _ = decided.send(body);
        }
    }
}

fn claude_settings(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .home_dir()
        .map_err(|e| e.to_string())?
        .join(".claude")
        .join("settings.json"))
}

fn is_ours(group: &Value) -> bool {
    group["hooks"].as_array().is_some_and(|hooks| {
        hooks
            .iter()
            .any(|hook| hook["url"].as_str().is_some_and(|url| url.contains(MARK)))
    })
}

/// Whether the settings carry AIView's entry, pointing at this listener.
pub fn connected(settings: &Value, url: &str) -> bool {
    EVENTS.iter().all(|event| {
        settings["hooks"][event].as_array().is_some_and(|groups| {
            groups.iter().any(|group| {
                group["hooks"]
                    .as_array()
                    .is_some_and(|hooks| hooks.iter().any(|hook| hook["url"] == url))
            })
        })
    })
}

/// Takes AIView's entry out. Everything the person or other tools put there stays.
pub fn without_ours(mut settings: Value) -> Value {
    if let Some(hooks) = settings.get_mut("hooks").and_then(Value::as_object_mut) {
        for event in EVENTS {
            let emptied = hooks
                .get_mut(event)
                .and_then(Value::as_array_mut)
                .is_some_and(|groups| {
                    groups.retain(|group| !is_ours(group));
                    groups.is_empty()
                });
            if emptied {
                hooks.remove(event);
            }
        }
        if hooks.is_empty() {
            settings.as_object_mut().expect("object").remove("hooks");
        }
    }
    settings
}

/// Puts AIView's entry in, replacing an older one of its own.
pub fn with_ours(settings: Value, url: &str, token: &str) -> Result<Value, String> {
    let mut settings = without_ours(settings);
    let root = settings
        .as_object_mut()
        .ok_or("settings.json is not an object")?;
    let hooks = root
        .entry("hooks")
        .or_insert_with(|| Value::Object(Map::new()))
        .as_object_mut()
        .ok_or("\"hooks\" in settings.json is not an object")?;
    for event in EVENTS {
        hooks
            .entry(event)
            .or_insert_with(|| Value::Array(vec![]))
            .as_array_mut()
            .ok_or_else(|| format!("\"hooks.{event}\" in settings.json is not a list"))?
            .push(json!({
                "hooks": [{
                    "type": "http",
                    "url": url,
                    "timeout": 600,
                    "headers": { "Authorization": format!("Bearer {token}") }
                }]
            }));
    }
    Ok(settings)
}

fn read(path: &Path) -> Result<Value, String> {
    match fs::read_to_string(path) {
        Ok(text) if text.trim().is_empty() => Ok(json!({})),
        // A file AIView cannot read with certainty is a file it does not touch.
        Ok(text) => serde_json::from_str(&text)
            .map_err(|e| format!("could not read {}: {e}", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!({})),
        Err(e) => Err(e.to_string()),
    }
}

fn write(path: &Path, settings: &Value) -> Result<(), String> {
    let dir = path.parent().ok_or("no folder")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    // Keep the file as it was before AIView first changed it.
    let backup = path.with_extension("json.before-aiview");
    if path.exists() && !backup.exists() {
        fs::copy(path, &backup).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())? + "\n";
    // Written beside and moved into place, so a crash never leaves half a file.
    let draft = path.with_extension("json.aiview-draft");
    fs::write(&draft, text).map_err(|e| e.to_string())?;
    fs::rename(&draft, path).map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct ControlStatus {
    /// The listener is up, so control is possible at all.
    available: bool,
    connected: bool,
    /// The file that is changed when the person connects or disconnects.
    settings: String,
}

fn hook_url(hooks: &Hooks, agent: &str) -> String {
    format!("http://127.0.0.1:{}{MARK}{agent}", hooks.port)
}

fn only_claude(agent: &str) -> Result<(), String> {
    if agent == "claude-code" {
        Ok(())
    } else {
        Err(format!("no control for: {agent}"))
    }
}

#[tauri::command]
pub fn control_status(
    app: AppHandle,
    hooks: State<Option<Hooks>>,
    agent: String,
) -> Result<ControlStatus, String> {
    only_claude(&agent)?;
    let path = claude_settings(&app)?;
    let connected = match hooks.as_ref() {
        Some(hooks) => {
            let settings = read(&path).unwrap_or_else(|_| json!({}));
            let url = hook_url(hooks, &agent);
            // The port can differ from last time. The entry is AIView's own, so it is kept pointing here.
            if !connected(&settings, &url) && settings != without_ours(settings.clone()) {
                write(&path, &with_ours(settings, &url, &hooks.token)?)?;
            }
            connected(&read(&path).unwrap_or_else(|_| json!({})), &url)
        }
        None => false,
    };
    Ok(ControlStatus {
        available: hooks.is_some(),
        connected,
        settings: path.display().to_string(),
    })
}

/// Adds or removes AIView's entry in the agent's settings. Only ever called by the person's own click.
#[tauri::command]
pub fn control_connect(
    app: AppHandle,
    hooks: State<Option<Hooks>>,
    agent: String,
    on: bool,
) -> Result<(), String> {
    only_claude(&agent)?;
    let path = claude_settings(&app)?;
    let settings = read(&path)?;
    let next = if on {
        let hooks = hooks
            .as_ref()
            .ok_or("AIView could not open its local listener")?;
        with_ours(settings, &hook_url(hooks, &agent), &hooks.token)?
    } else {
        without_ours(settings)
    };
    write(&path, &next)
}

#[cfg(test)]
mod tests {
    use super::*;

    const URL: &str = "http://127.0.0.1:47615/aiview/hook/claude-code";

    fn theirs() -> Value {
        json!({
            "model": "opus",
            "hooks": {
                "PreToolUse": [{ "matcher": "Bash", "hooks": [{ "type": "command", "command": "./check.sh" }] }],
                "Stop": [{ "hooks": [{ "type": "command", "command": "say done" }] }]
            },
            "permissions": { "allow": ["Bash(npm test)"] }
        })
    }

    #[test]
    fn connecting_adds_only_our_entry_and_disconnecting_restores_the_file() {
        let connected_settings = with_ours(theirs(), URL, "secret").unwrap();
        assert!(connected(&connected_settings, URL));
        // The person's own hook is still there, first.
        assert_eq!(
            connected_settings["hooks"]["PreToolUse"][0]["hooks"][0]["command"],
            "./check.sh"
        );
        assert_eq!(
            connected_settings["hooks"]["PreToolUse"][1]["hooks"][0]["headers"]["Authorization"],
            "Bearer secret"
        );
        assert_eq!(
            connected_settings["hooks"]["PermissionRequest"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(without_ours(connected_settings), theirs());
    }

    #[test]
    fn connecting_twice_or_on_a_new_port_leaves_one_entry() {
        let once = with_ours(json!({}), URL, "secret").unwrap();
        let moved = with_ours(
            once,
            "http://127.0.0.1:47616/aiview/hook/claude-code",
            "secret",
        )
        .unwrap();
        assert_eq!(moved["hooks"]["PreToolUse"].as_array().unwrap().len(), 1);
        assert!(!connected(&moved, URL));
        assert_eq!(without_ours(moved), json!({}));
    }

    #[test]
    fn settings_of_an_unexpected_shape_are_refused_not_overwritten() {
        assert!(with_ours(json!([]), URL, "secret").is_err());
        assert!(with_ours(json!({ "hooks": "none" }), URL, "secret").is_err());
        assert!(with_ours(json!({ "hooks": { "PreToolUse": {} } }), URL, "secret").is_err());
    }

    #[test]
    fn key_order_in_the_file_is_kept() {
        let text = serde_json::to_string(&with_ours(theirs(), URL, "s").unwrap()).unwrap();
        assert!(text.find("\"model\"").unwrap() < text.find("\"hooks\"").unwrap());
        assert!(text.find("\"hooks\"").unwrap() < text.find("\"permissions\"").unwrap());
    }
}
