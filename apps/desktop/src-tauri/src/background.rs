//! AIView keeps watching with its window closed, the way a chat app keeps
//! receiving messages: closing the window hides it, an icon in the system tray
//! brings it back, and the person may have it start with the computer.
//!
//! This matters for control. An agent that asks AIView before it acts must get
//! an answer whether or not the window happens to be open.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State, WindowEvent, Wry};
use tauri_plugin_autostart::ManagerExt;

/// How AIView is started with the computer: running, without showing its window.
pub const QUIET: &str = "--background";

/// The tray is there, so a closed window can be brought back.
pub struct Background {
    tray: AtomicBool,
    items: Mutex<Option<(MenuItem<Wry>, MenuItem<Wry>)>>,
}

impl Default for Background {
    fn default() -> Self {
        Self {
            tray: AtomicBool::new(false),
            items: Mutex::new(None),
        }
    }
}

/// Brings the window back, in front of everything.
pub fn open(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Puts the icon in the tray. Where a system has no tray, AIView simply closes with its window.
pub fn start(app: &AppHandle) {
    let built = (|| -> tauri::Result<(MenuItem<Wry>, MenuItem<Wry>)> {
        let show = MenuItem::with_id(app, "open", "Open AIView", true, None::<&str>)?;
        let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
        let menu = Menu::with_items(app, &[&show, &quit])?;
        let mut tray = TrayIconBuilder::with_id("aiview")
            .tooltip("AIView")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, event| match event.id().as_ref() {
                "open" => open(app),
                "quit" => app.exit(0),
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    open(tray.app_handle());
                }
            });
        if let Some(icon) = app.default_window_icon() {
            tray = tray.icon(icon.clone());
        }
        tray.build(app)?;
        Ok((show, quit))
    })();
    let state = app.state::<Background>();
    if let Ok(items) = built {
        *state.items.lock().expect("tray lock") = Some(items);
        state.tray.store(true, Ordering::Relaxed);
    }

    if let Some(window) = app.get_webview_window("main") {
        // Started with the computer: stay out of the way until asked for.
        if !quiet(std::env::args()) || !state.tray.load(Ordering::Relaxed) {
            let _ = window.show();
        }
        let app = app.clone();
        window.clone().on_window_event(move |event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if app.state::<Background>().tray.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        });
    }
}

pub fn quiet(mut args: impl Iterator<Item = String>) -> bool {
    args.any(|arg| arg == QUIET)
}

#[derive(serde::Serialize)]
pub struct BackgroundStatus {
    /// Closing the window keeps AIView running.
    stays: bool,
    /// AIView starts with the computer.
    autostart: bool,
}

#[tauri::command]
pub fn background_status(app: AppHandle, state: State<Background>) -> BackgroundStatus {
    BackgroundStatus {
        stays: state.tray.load(Ordering::Relaxed),
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
    }
}

/// Only ever called by the person's own click.
#[tauri::command]
pub fn background_autostart(app: AppHandle, on: bool) -> Result<(), String> {
    let launch = app.autolaunch();
    if on {
        launch.enable()
    } else {
        launch.disable()
    }
    .map_err(|e| e.to_string())
}

/// The tray menu in the person's language. The window knows it; this side does not.
#[tauri::command]
pub fn background_labels(state: State<Background>, open: String, quit: String) {
    if let Some((show, leave)) = state.items.lock().expect("tray lock").as_ref() {
        let _ = show.set_text(open);
        let _ = leave.set_text(quit);
    }
}

/// An agent is waiting for the person: a hidden window comes back. A window
/// that is already there is left where it is, so nothing jumps in front of
/// what the person is doing.
#[tauri::command]
pub fn background_needs_you(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if !window.is_visible().unwrap_or(true) {
            let _ = window.show();
            let _ = window.unminimize();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::quiet;

    #[test]
    fn only_the_start_with_the_computer_is_quiet() {
        let args = |list: &[&str]| list.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(quiet(args(&["aiview", "--background"]).into_iter()));
        assert!(!quiet(args(&["aiview"]).into_iter()));
    }
}
