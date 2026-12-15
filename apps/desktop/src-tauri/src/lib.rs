//! The native side of AIView is deliberately small: it follows the files
//! agents already write and passes new lines to the window. Everything that
//! gives those lines meaning lives in TypeScript, shared with the IDE extension.
//!
//! It also does the things a window should not: hold the keys to the person's
//! AI providers, ask an agent app they are signed in to for an explanation,
//! and listen for the hooks that let the person pause
//! an agent or answer its permission questions from here.

use tauri::Manager;

mod background;
mod cli;
mod hooks;
mod plugin;
mod providers;
mod store;
mod tail;
mod watch;

/// Opens a web address the person clicked in their own browser.
///
/// Addresses come out of agent transcripts, so only plain web links pass:
/// nothing that could start a program or open a file on this machine.
#[tauri::command]
fn open_link(url: String) -> Result<(), String> {
    let link = web_link(&url).ok_or("not a web link")?;
    tauri_plugin_opener::open_url(link.as_str(), None::<&str>).map_err(|e| e.to_string())
}

fn web_link(text: &str) -> Option<url::Url> {
    let link = url::Url::parse(text).ok()?;
    let web = matches!(link.scheme(), "http" | "https");
    (web && link.host_str().is_some()).then_some(link)
}

/// See `hooks::helper`.
pub fn hook_helper() -> bool {
    hooks::helper()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Opened a second time, AIView shows the copy that is already running.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            background::open(app)
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![background::QUIET]),
        ))
        .manage(background::Background::default())
        .manage(watch::Watchers::default())
        // A redirect could carry the person's key to another host, so none is followed.
        .manage(
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .expect("HTTP client"),
        )
        .invoke_handler(tauri::generate_handler![
            open_link,
            watch::watch,
            store::store_append,
            store::store_reset,
            store::store_load,
            hooks::hook_reply,
            hooks::control_status,
            hooks::control_connect,
            providers::key_set,
            providers::key_has,
            providers::key_forget,
            providers::provider_send,
            cli::cli_found,
            cli::cli_run,
            background::background_status,
            background::background_autostart,
            background::background_labels,
            background::background_needs_you
        ])
        .setup(|app| {
            let hooks = hooks::start(app.handle());
            app.manage(hooks);
            background::start(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("AIView failed to start")
        .run(|_app, _event| {
            // On a Mac, clicking the icon in the Dock brings a closed window back.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                background::open(_app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::web_link;

    #[test]
    fn only_web_links_are_opened() {
        assert!(web_link("https://example.com/a?b=1").is_some());
        assert!(web_link("http://localhost:3000").is_some());
        for bad in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "ms-settings:privacy",
            "calc.exe",
            "/usr/bin/open",
            "https://",
            "",
        ] {
            assert!(web_link(bad).is_none(), "{bad}");
        }
    }
}
