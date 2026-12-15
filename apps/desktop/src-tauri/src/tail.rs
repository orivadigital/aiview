//! Follows a set of append-only text files and yields the lines added to them.
//!
//! Polling sizes is deliberate. It behaves the same on every OS, on network
//! drives and inside containers, and one `stat` per transcript every few
//! hundred milliseconds is not measurable.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Lines read in one go from a single file are capped, so a huge transcript
/// opened for the first time reaches the window in digestible pieces.
const MAX_LINES_PER_BATCH: usize = 400;

#[derive(Debug, PartialEq)]
pub struct Batch {
    pub file: PathBuf,
    pub lines: Vec<String>,
    /// These lines begin at the first byte of the file: the whole story so far, not a continuation.
    pub start: bool,
}

#[derive(Default)]
struct Tracked {
    offset: u64,
    /// Bytes after the last newline: a line still being written.
    partial: Vec<u8>,
}

pub struct Tailer {
    tracked: HashMap<PathBuf, Tracked>,
    first_scan: bool,
    /// On the first scan, files modified within this window are read from
    /// the start (the session is probably live); older ones wait until they grow.
    recent: Duration,
}

impl Tailer {
    pub fn new(recent: Duration) -> Self {
        Self {
            tracked: HashMap::new(),
            first_scan: true,
            recent,
        }
    }

    /// Checks every file once and returns what was appended since last time.
    pub fn poll(&mut self, files: &[PathBuf]) -> Vec<Batch> {
        let now = SystemTime::now();
        let mut batches = Vec::new();
        for file in files {
            let Ok(meta) = fs::metadata(file) else {
                continue;
            };
            let size = meta.len();
            let first_scan = self.first_scan;
            let recent = self.recent;
            let state = self.tracked.entry(file.clone()).or_insert_with(|| {
                let fresh = !first_scan
                    || meta
                        .modified()
                        .ok()
                        .and_then(|modified| now.duration_since(modified).ok())
                        .is_none_or(|age| age <= recent);
                Tracked {
                    offset: if fresh { 0 } else { size },
                    partial: Vec::new(),
                }
            });
            if size < state.offset {
                // The file was rewritten; start over.
                state.offset = 0;
                state.partial.clear();
            }
            if size == state.offset {
                continue;
            }
            let from_start = state.offset == 0 && state.partial.is_empty();
            let lines = read_new(file, state, size).unwrap_or_default();
            for (index, chunk) in lines.chunks(MAX_LINES_PER_BATCH).enumerate() {
                batches.push(Batch {
                    file: file.clone(),
                    lines: chunk.to_vec(),
                    start: from_start && index == 0,
                });
            }
        }
        self.first_scan = false;
        batches
    }
}

fn read_new(file: &Path, state: &mut Tracked, size: u64) -> std::io::Result<Vec<String>> {
    let mut handle = File::open(file)?;
    handle.seek(SeekFrom::Start(state.offset))?;
    let mut bytes = std::mem::take(&mut state.partial);
    let read = handle.take(size - state.offset).read_to_end(&mut bytes)?;
    state.offset += read as u64;

    // Split on bytes, not characters, so a multi-byte character cut in half
    // by a partial write waits in `partial` until the rest arrives.
    let mut lines = Vec::new();
    let mut start = 0;
    for (index, byte) in bytes.iter().enumerate() {
        if *byte == b'\n' {
            let line = String::from_utf8_lossy(&bytes[start..index]);
            let line = line.trim();
            if !line.is_empty() {
                lines.push(line.to_owned());
            }
            start = index + 1;
        }
    }
    state.partial = bytes[start..].to_vec();
    Ok(lines)
}

/// Claude Code keeps `<root>/<project>/<session>.jsonl`, and subagents under
/// `<root>/<project>/<session>/subagents/agent-*.jsonl`.
pub fn claude_code_transcripts(root: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for project in entries(root) {
        if !project.is_dir() {
            continue;
        }
        for entry in entries(&project) {
            if entry.is_dir() {
                files.extend(
                    entries(&entry.join("subagents"))
                        .into_iter()
                        .filter(|p| is_jsonl(p)),
                );
            } else if is_jsonl(&entry) {
                files.push(entry);
            }
        }
    }
    files
}

fn is_jsonl(path: &Path) -> bool {
    path.extension().is_some_and(|ext| ext == "jsonl")
}

fn entries(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .map(|read| {
            read.filter_map(|entry| entry.ok().map(|e| e.path()))
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("aiview-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn append(path: &Path, bytes: &[u8]) {
        fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
            .unwrap()
            .write_all(bytes)
            .unwrap();
    }

    #[test]
    fn yields_only_complete_lines_and_keeps_split_characters_whole() {
        let dir = temp("split");
        let file = dir.join("s.jsonl");
        let mut tailer = Tailer::new(Duration::from_secs(60));

        append(&file, b"{\"a\":1}\n{\"b\":\"caf");
        let batches = tailer.poll(std::slice::from_ref(&file));
        assert_eq!(
            batches,
            vec![Batch {
                file: file.clone(),
                lines: vec!["{\"a\":1}".into()],
                start: true,
            }]
        );

        // "é" is two bytes; write them in separate appends.
        append(&file, &[0xC3]);
        assert!(tailer.poll(std::slice::from_ref(&file)).is_empty());
        append(&file, &[0xA9, b'"', b'}', b'\n']);
        let batches = tailer.poll(std::slice::from_ref(&file));
        assert_eq!(batches[0].lines, vec!["{\"b\":\"café\"}".to_string()]);

        assert!(tailer.poll(&[file]).is_empty());
    }

    #[test]
    fn old_sessions_stay_quiet_until_they_grow() {
        let dir = temp("old");
        let file = dir.join("old.jsonl");
        append(&file, b"{\"old\":true}\n");
        // A zero window makes every existing file "old".
        let mut tailer = Tailer::new(Duration::ZERO);
        std::thread::sleep(Duration::from_millis(20));
        assert!(tailer.poll(std::slice::from_ref(&file)).is_empty());
        append(&file, b"{\"new\":true}\n");
        assert_eq!(
            tailer.poll(&[file])[0].lines,
            vec!["{\"new\":true}".to_string()]
        );
    }

    #[test]
    fn files_that_appear_later_are_read_from_the_start() {
        let dir = temp("later");
        let mut tailer = Tailer::new(Duration::ZERO);
        assert!(tailer.poll(&[]).is_empty());
        let file = dir.join("new.jsonl");
        append(&file, b"{\"first\":true}\n");
        assert_eq!(tailer.poll(&[file])[0].lines.len(), 1);
    }

    #[test]
    fn finds_sessions_and_subagents() {
        let root = temp("layout");
        let project = root.join("-Users-me-app");
        fs::create_dir_all(project.join("abc").join("subagents")).unwrap();
        append(&project.join("abc.jsonl"), b"{}\n");
        append(
            &project.join("abc").join("subagents").join("agent-1.jsonl"),
            b"{}\n",
        );
        append(&project.join("notes.txt"), b"x");
        let mut found = claude_code_transcripts(&root);
        found.sort();
        assert_eq!(found.len(), 2);
        assert!(found.iter().all(|p| is_jsonl(p)));
    }
}
