//! The native side of AIView is deliberately small: it follows the files
//! agents already write and passes new lines to the window. Everything that
//! gives those lines meaning lives in TypeScript, shared with the IDE extension.
//!
//! The one other thing it does is hold the keys to the person's AI providers,
//! so that they never exist inside the window.

mod providers;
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
            providers::key_set,
            providers::key_has,
            providers::key_forget,
            providers::provider_send
        ])
        .run(tauri::generate_context!())
        .expect("AIView failed to start");
}
