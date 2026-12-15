use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::tail::{
    claude_code_transcripts, codex_rollouts, gemini_sessions, grok_updates, pi_sessions, Rereader,
    Tailer,
};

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

#[derive(Clone, Serialize)]
struct Whole {
    connector: String,
    file: String,
    text: String,
}

/// Where one kind of agent keeps its records, and how it writes them.
enum Records {
    /// Files that only grow, one JSON value per line.
    Lines(fn(&Path) -> Vec<PathBuf>),
    /// Files rewritten in full each time something happens.
    Whole(fn(&Path) -> Vec<PathBuf>),
}

/// Starts following the records of one kind of agent. Safe to call again:
/// each connector is watched once for the life of the app.
#[tauri::command]
pub fn watch(app: AppHandle, watchers: State<Watchers>, connector: String) -> Result<(), String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let (root, records) = match connector.as_str() {
        "claude-code" => (
            claude_code_root(&app)?,
            Records::Lines(claude_code_transcripts),
        ),
        "codex" => (
            dir_from_env("CODEX_HOME", home.join(".codex")).join("sessions"),
            Records::Lines(codex_rollouts),
        ),
        "grok" => (
            dir_from_env("GROK_HOME", home.join(".grok")).join("sessions"),
            Records::Lines(grok_updates),
        ),
        "pi" => (
            dir_from_env("PI_CODING_AGENT_DIR", home.join(".pi").join("agent")).join("sessions"),
            Records::Lines(pi_sessions),
        ),
        "gemini" => (
            home.join(".gemini").join("tmp"),
            Records::Whole(gemini_sessions),
        ),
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
        .spawn(move || match records {
            Records::Lines(find) => {
                let mut tailer = Tailer::new(RECENT);
                loop {
                    for batch in tailer.poll(&find(&root)) {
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
            }
            Records::Whole(find) => {
                let mut rereader = Rereader::new(RECENT);
                loop {
                    for (file, text) in rereader.poll(&find(&root)) {
                        let payload = Whole {
                            connector: connector.clone(),
                            file: file.to_string_lossy().into_owned(),
                            text,
                        };
                        let _ = app.emit("aiview://files", payload);
                    }
                    thread::sleep(POLL);
                }
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn dir_from_env(name: &str, fallback: PathBuf) -> PathBuf {
    match std::env::var_os(name) {
        Some(dir) if !dir.is_empty() => PathBuf::from(dir),
        _ => fallback,
    }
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
