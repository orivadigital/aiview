//! The native side of AIView is deliberately small: it follows the files
//! agents already write and passes new lines to the window. Everything that
//! gives those lines meaning lives in TypeScript, shared with the IDE extension.
//!
//! It also does the two things a window should not: hold the keys to the
//! person's AI providers, and listen for the hooks that let the person pause
//! an agent or answer its permission questions from here.

use tauri::Manager;

mod hooks;
mod providers;
mod store;
mod tail;
mod watch;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(watch::Watchers::default())
        // A redirect could carry the person's key to another host, so none is followed.
        .manage(
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .expect("HTTP client"),
        )
        .invoke_handler(tauri::generate_handler![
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
            providers::provider_send
        ])
        .setup(|app| {
            let hooks = hooks::start(app.handle());
            app.manage(hooks);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("AIView failed to start");
}
