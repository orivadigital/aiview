//! Explanations through the agent apps a person already uses.
//!
//! Someone who runs Claude Code, Codex, Gemini or Antigravity is already
//! signed in to it. Rather than ask them for an API key, AIView can ask that
//! app one question and read its answer: the app uses its own login, and
//! AIView never sees a credential.
//!
//! The window chooses only which of the four known apps to ask, a model name
//! and the words of the question. The program that runs and every switch it
//! gets are fixed here, the question travels on standard input wherever the
//! app accepts that, and no shell is involved.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::Manager;

/// An answer that takes longer than this is not worth waiting for.
const PATIENCE: Duration = Duration::from_secs(120);
/// More than any explanation needs; keeps a misbehaving app from filling memory.
const MOST_OUTPUT: u64 = 1 << 20;
const MOST_QUESTION: usize = 200_000;

/// The apps AIView knows how to ask, as the window names them.
const APPS: [&str; 4] = ["claude-code", "codex", "gemini-cli", "antigravity"];

/// The program each app installs.
fn program(app: &str) -> Option<&'static str> {
    Some(match app {
        "claude-code" => "claude",
        "codex" => "codex",
        "gemini-cli" => "gemini",
        "antigravity" => "agy",
        _ => return None,
    })
}

#[cfg(windows)]
const ENDINGS: [&str; 3] = [".exe", ".cmd", ".bat"];
#[cfg(not(windows))]
const ENDINGS: [&str; 1] = [""];

fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}

/// Where these apps get installed. An app opened from the dock or the Start
/// menu does not inherit the folders a terminal knows, so the usual ones are
/// added by hand.
fn folders() -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).collect())
        .unwrap_or_default();
    if let Some(home) = home() {
        for place in [
            ".local/bin",
            ".claude/local",
            "bin",
            ".npm-global/bin",
            ".bun/bin",
            ".volta/bin",
            ".cargo/bin",
        ] {
            found.push(home.join(place));
        }
        // Node installed through nvm keeps each version's programs in its own folder.
        if let Ok(versions) = std::fs::read_dir(home.join(".nvm/versions/node")) {
            found.extend(versions.flatten().map(|version| version.path().join("bin")));
        }
    }
    if cfg!(windows) {
        if let Some(roaming) = std::env::var_os("APPDATA") {
            found.push(PathBuf::from(roaming).join("npm"));
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            found.push(PathBuf::from(local).join("Microsoft/WinGet/Links"));
        }
    } else {
        found.extend(["/usr/local/bin", "/opt/homebrew/bin"].map(PathBuf::from));
    }
    found
}

fn find_in(name: &str, folders: &[PathBuf]) -> Option<PathBuf> {
    folders.iter().find_map(|folder| {
        ENDINGS
            .iter()
            .map(|ending| folder.join(format!("{name}{ending}")))
            .find(|candidate| candidate.is_file())
    })
}

/// A model name is passed to the app as it is, so it may only look like one.
fn model_name(model: &str) -> bool {
    !model.is_empty()
        && model.len() <= 80
        && !model.starts_with('-')
        && model
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | ':' | '-' | '/'))
}

/// What one run needs: the switches, and what goes in on standard input.
struct Plan {
    args: Vec<String>,
    input: String,
}

/// The switches for each app, read from its own documentation (December 2026).
/// Every one of them asks a single question, with no tools and no saved session
/// where the app has a switch for that.
fn plan(app: &str, model: Option<&str>, system: &str, prompt: &str, system_file: &Path) -> Plan {
    let own = |words: &[&str]| words.iter().map(|w| w.to_string()).collect::<Vec<_>>();
    let both = format!("{system}\n\n{prompt}");
    let mut plan = match app {
        "claude-code" => Plan {
            args: own(&[
                "-p",
                "--output-format",
                "json",
                "--no-session-persistence",
                "--tools",
                "",
                "--strict-mcp-config",
                "--disable-slash-commands",
                "--max-turns",
                "1",
                "--system-prompt-file",
                &system_file.to_string_lossy(),
            ]),
            input: prompt.to_string(),
        },
        "codex" => Plan {
            args: own(&[
                "exec",
                "--ephemeral",
                "--skip-git-repo-check",
                "--sandbox",
                "read-only",
            ]),
            input: both,
        },
        "gemini-cli" => Plan {
            args: own(&["--output-format", "json"]),
            input: both,
        },
        // Antigravity takes its question as an argument, not on standard input.
        _ => Plan {
            args: own(&["-p", &both, "--output-format", "json"]),
            input: String::new(),
        },
    };
    if let Some(model) = model {
        plan.args.push("--model".into());
        plan.args.push(model.into());
    }
    // Codex reads the question from standard input when told so with a dash, which comes last.
    if app == "codex" {
        plan.args.push("-".into());
    }
    plan
}

#[derive(Serialize)]
pub struct Ran {
    code: i32,
    stdout: String,
    stderr: String,
}

fn drain(mut pipe: impl Read + Send + 'static) -> std::thread::JoinHandle<String> {
    std::thread::spawn(move || {
        let mut kept = Vec::new();
        let _ = pipe.by_ref().take(MOST_OUTPUT).read_to_end(&mut kept);
        // Keep reading so the app is never stuck writing to a full pipe.
        let _ = std::io::copy(&mut pipe, &mut std::io::sink());
        String::from_utf8_lossy(&kept).into_owned()
    })
}

fn run(program: &Path, plan: Plan, folder: &Path, path: std::ffi::OsString) -> Result<Ran, String> {
    let mut command = Command::new(program);
    command
        .args(&plan.args)
        .current_dir(folder)
        .env("PATH", path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // No console window flashing up behind the app.
        command.creation_flags(0x0800_0000);
    }
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    let stdin = child.stdin.take();
    let input = plan.input;
    std::thread::spawn(move || {
        if let Some(mut stdin) = stdin {
            let _ = stdin.write_all(input.as_bytes());
        }
    });
    let stdout = child.stdout.take().map(drain);
    let stderr = child.stderr.take().map(drain);

    let started = Instant::now();
    let status = loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) => break status,
            None if started.elapsed() > PATIENCE => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("the app took too long to answer".into());
            }
            None => std::thread::sleep(Duration::from_millis(40)),
        }
    };
    let read = |pipe: Option<std::thread::JoinHandle<String>>| {
        pipe.and_then(|reader| reader.join().ok())
            .unwrap_or_default()
    };
    Ok(Ran {
        code: status.code().unwrap_or(-1),
        stdout: read(stdout),
        stderr: read(stderr),
    })
}

/// Which of the known apps are installed on this computer.
#[tauri::command]
pub async fn cli_found() -> Vec<&'static str> {
    tauri::async_runtime::spawn_blocking(|| {
        let folders = folders();
        APPS.into_iter()
            .filter(|app| program(app).is_some_and(|name| find_in(name, &folders).is_some()))
            .collect()
    })
    .await
    .unwrap_or_default()
}

/// Asks one of the known apps one question and returns what it printed.
/// Fails with `missing` when the app is not installed.
#[tauri::command]
pub async fn cli_run(
    app: tauri::AppHandle,
    tool: String,
    model: Option<String>,
    system: String,
    prompt: String,
) -> Result<Ran, String> {
    let name = program(&tool).ok_or_else(|| format!("unknown app: {tool}"))?;
    if let Some(model) = &model {
        if !model_name(model) {
            return Err("that does not look like a model name".into());
        }
    }
    if system.len() + prompt.len() > MOST_QUESTION {
        return Err("the question is too long".into());
    }
    // An empty folder of its own: the app finds no project there to read or change.
    let folder = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("explain");
    tauri::async_runtime::spawn_blocking(move || {
        let folders = folders();
        let found = find_in(name, &folders).ok_or("missing")?;
        std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        let system_file = folder.join("system.txt");
        if tool == "claude-code" {
            std::fs::write(&system_file, &system).map_err(|e| e.to_string())?;
        }
        // The app may itself start `node` or a helper that lives next to it.
        let path = std::env::join_paths(&folders).map_err(|e| e.to_string())?;
        let plan = plan(&tool, model.as_deref(), &system, &prompt, &system_file);
        run(&found, plan, &folder, path)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_apps_have_a_program() {
        for app in APPS {
            assert!(program(app).is_some(), "{app}");
        }
        for other in ["", "bash", "claude", "../claude", "cmd.exe"] {
            assert!(program(other).is_none(), "{other}");
        }
    }

    #[test]
    fn a_model_name_cannot_pass_for_a_switch() {
        for good in [
            "haiku",
            "claude-haiku-5-5",
            "gemini-4-hydrogen-medium",
            "o/x:1.0",
        ] {
            assert!(model_name(good), "{good}");
        }
        for bad in [
            "",
            "--dangerously-skip-permissions",
            "-m",
            "a b",
            "a;b",
            "a\"b",
            "a&b",
        ] {
            assert!(!model_name(bad), "{bad}");
        }
    }

    #[test]
    fn claude_is_asked_without_tools_or_a_saved_session() {
        let made = plan(
            "claude-code",
            Some("haiku"),
            "SYS",
            "ASK",
            Path::new("/x/system.txt"),
        );
        let has = |switch: &str| made.args.iter().any(|arg| arg == switch);
        assert!(has("-p") && has("--no-session-persistence") && has("--strict-mcp-config"));
        let tools = made.args.iter().position(|arg| arg == "--tools").unwrap();
        assert_eq!(made.args[tools + 1], "");
        assert_eq!(made.args[made.args.len() - 2..], ["--model", "haiku"]);
        // The question is never an argument.
        assert_eq!(made.input, "ASK");
        assert!(!made.args.iter().any(|arg| arg.contains("ASK")));
    }

    #[test]
    fn codex_reads_the_question_from_standard_input() {
        let made = plan("codex", None, "SYS", "ASK", Path::new("unused"));
        assert_eq!(made.args.first().map(String::as_str), Some("exec"));
        assert_eq!(made.args.last().map(String::as_str), Some("-"));
        assert!(made.args.iter().any(|arg| arg == "--ephemeral"));
        assert!(!made.args.iter().any(|arg| arg == "--model"));
        assert_eq!(made.input, "SYS\n\nASK");
    }

    #[test]
    fn an_app_is_found_only_where_it_is() {
        let folder = std::env::temp_dir().join(format!("aiview-cli-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let name = format!("claude{}", ENDINGS[0]);
        std::fs::write(folder.join(&name), "").unwrap();
        let folders = [PathBuf::from("/nowhere"), folder.clone()];
        assert_eq!(find_in("claude", &folders), Some(folder.join(&name)));
        assert_eq!(find_in("codex", &folders), None);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_run_returns_what_the_app_printed() {
        let made = Plan {
            args: vec!["-c".into(), "cat; echo oops >&2; exit 3".into()],
            input: "hello".into(),
        };
        let path = std::env::var_os("PATH").unwrap_or_default();
        let ran = run(Path::new("/bin/sh"), made, &std::env::temp_dir(), path).unwrap();
        assert_eq!(
            (ran.code, ran.stdout.as_str(), ran.stderr.trim()),
            (3, "hello", "oops")
        );
    }
}
