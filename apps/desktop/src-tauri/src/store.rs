//! Session logs kept between runs: one file per session in the app's own data
//! folder, one event per line. The window decides what an event is; this side
//! only appends lines, hands them back at start, and forgets old sessions.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde::Serialize;
use tauri::{AppHandle, Manager};

/// Sessions untouched for this long are forgotten.
const KEEP: Duration = Duration::from_secs(30 * 24 * 60 * 60);
/// At start, this many of the most recent sessions come back.
const MAX_SESSIONS: usize = 40;
/// And no more than this much of them, so starting stays quick.
const MAX_BYTES: u64 = 24 * 1024 * 1024;

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("sessions"))
}

/// A file name for a session id. Anything but plain letters, digits, `.`, `-`
/// and `_` is written as `~` and its code, so no id can name a path.
pub fn file_name(session: &str) -> Result<String, String> {
    if session.is_empty() || session.len() > 300 {
        return Err("not a session id".into());
    }
    let mut name = String::with_capacity(session.len() + 6);
    for byte in session.bytes() {
        match byte {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' => name.push(byte as char),
            // A dot is safe anywhere but the start, where it would hide the file.
            b'.' if !name.is_empty() => name.push('.'),
            other => name.push_str(&format!("~{other:02x}")),
        }
    }
    Ok(name + ".jsonl")
}

#[tauri::command]
pub fn store_append(app: AppHandle, session: String, lines: Vec<String>) -> Result<(), String> {
    let dir = dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join(file_name(&session)?))
        .map_err(|e| e.to_string())?;
    let mut text = String::new();
    for line in &lines {
        // One event per line, whatever the event contains.
        if !line.contains('\n') {
            text.push_str(line);
            text.push('\n');
        }
    }
    file.write_all(text.as_bytes()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn store_reset(app: AppHandle, session: String) -> Result<(), String> {
    match fs::remove_file(dir(&app)?.join(file_name(&session)?)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[derive(Serialize)]
pub struct Kept {
    lines: Vec<String>,
}

/// The most recent sessions, newest first, and a clean-out of the ones too old to keep.
pub fn load(dir: &Path, now: SystemTime) -> Vec<Kept> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files: Vec<(SystemTime, u64, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().is_none_or(|ext| ext != "jsonl") {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let modified = meta.modified().unwrap_or(now);
        if now.duration_since(modified).is_ok_and(|age| age > KEEP) {
            let _ = fs::remove_file(&path);
            continue;
        }
        files.push((modified, meta.len(), path));
    }
    files.sort_by_key(|file| std::cmp::Reverse(file.0));

    let mut kept = Vec::new();
    let mut bytes = 0;
    for (_, size, path) in files.into_iter().take(MAX_SESSIONS) {
        bytes += size;
        if bytes > MAX_BYTES && !kept.is_empty() {
            break;
        }
        if let Ok(text) = fs::read_to_string(&path) {
            let lines: Vec<String> = text
                .lines()
                .filter(|l| !l.trim().is_empty())
                .map(str::to_owned)
                .collect();
            if !lines.is_empty() {
                kept.push(Kept { lines });
            }
        }
    }
    kept
}

#[tauri::command]
pub fn store_load(app: AppHandle) -> Result<Vec<Kept>, String> {
    Ok(load(&dir(&app)?, SystemTime::now()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_session_id_can_name_a_path() {
        assert_eq!(
            file_name("claude-code:8f3c-a1").unwrap(),
            "claude-code~3a8f3c-a1.jsonl"
        );
        assert_eq!(
            file_name("../../etc/passwd").unwrap(),
            "~2e.~2f..~2fetc~2fpasswd.jsonl"
        );
        assert!(!file_name("..\\..\\x").unwrap().contains(['/', '\\']));
        assert!(!file_name(".hidden").unwrap().starts_with('.'));
        assert!(file_name("").is_err());
        assert!(file_name(&"x".repeat(301)).is_err());
    }

    #[test]
    fn recent_sessions_come_back_newest_first_and_old_ones_are_forgotten() {
        let dir = std::env::temp_dir().join(format!("aiview-store-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("a.jsonl"), "{\"n\":1}\n\n{\"n\":2}\n").unwrap();
        fs::write(dir.join("b.jsonl"), "{\"n\":3}\n").unwrap();
        fs::write(dir.join("notes.txt"), "not a session").unwrap();

        let now = SystemTime::now();
        let kept = load(&dir, now);
        assert_eq!(kept.len(), 2);
        assert_eq!(kept.iter().map(|k| k.lines.len()).sum::<usize>(), 3);

        // Seen from far enough in the future, both are too old to keep.
        assert!(load(&dir, now + KEEP + Duration::from_secs(60)).is_empty());
        assert!(!dir.join("a.jsonl").exists());
        assert!(dir.join("notes.txt").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
