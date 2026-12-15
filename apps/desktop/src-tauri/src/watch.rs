use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::tail::{claude_code_transcripts, Tailer};

const POLL: Duration = Duration::from_millis(500);
/// Sessions touched in the last half hour are shown from their beginning.
const RECENT: Duration = Duration::from_secs(30 * 60);

#[derive(Default)]
pub struct Watchers(Mutex<HashSet<String>>);

#[derive(Clone, Serialize)]
struct Lines {
    connector: String,
    file: String,
    lines: Vec<String>,
    start: bool,
}

/// Starts following the transcripts of one kind of agent. Safe to call again:
/// each connector is watched once for the life of the app.
#[tauri::command]
pub fn watch(app: AppHandle, watchers: State<Watchers>, connector: String) -> Result<(), String> {
    let root = match connector.as_str() {
        "claude-code" => claude_code_root(&app)?,
        other => return Err(format!("unknown connector: {other}")),
    };
    if !watchers
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .insert(connector.clone())
    {
        return Ok(());
    }

    thread::Builder::new()
        .name(format!("watch-{connector}"))
        .spawn(move || {
            let mut tailer = Tailer::new(RECENT);
            loop {
                for batch in tailer.poll(&claude_code_transcripts(&root)) {
                    let payload = Lines {
                        connector: connector.clone(),
                        file: batch.file.to_string_lossy().into_owned(),
                        lines: batch.lines,
                        start: batch.start,
                    };
                    // The window may be gone during shutdown; nothing to do about it.
                    let _ = app.emit("aiview://lines", payload);
                }
                thread::sleep(POLL);
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn claude_code_root(app: &AppHandle) -> Result<PathBuf, String> {
    let base = match std::env::var_os("CLAUDE_CONFIG_DIR") {
        Some(dir) => PathBuf::from(dir),
        None => app
            .path()
            .home_dir()
            .map_err(|e| e.to_string())?
            .join(".claude"),
    };
    Ok(base.join("projects"))
}
