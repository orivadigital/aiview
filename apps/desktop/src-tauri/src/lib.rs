//! The native side of AIView is deliberately small: it follows the files
//! agents already write and passes new lines to the window. Everything that
//! gives those lines meaning lives in TypeScript, shared with the IDE extension.

mod tail;
mod watch;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(watch::Watchers::default())
        .invoke_handler(tauri::generate_handler![watch::watch])
        .run(tauri::generate_context!())
        .expect("AIView failed to start");
}
