//! Control over agents that offer hooks: Claude Code, Codex and Gemini CLI.
//!
//! Two small jobs. First, a listener on this computer only, which the agent's
//! hooks call before it acts; each call is passed to the window, which decides,
//! and the answer travels back. Second, adding and removing AIView's own entry
//! in the agent's settings file, only when the person asks, leaving everything
//! else in that file exactly as it was.
//!
//! Claude Code can call the listener itself. Codex and Gemini CLI can only run
//! a command, so their entry runs this same program with `--aiview-hook`: it
//! passes the call on to the listener and prints the answer, nothing more.
//!
//! If AIView is closed the hooks cannot connect, and the agent treats that as
//! "no opinion": it behaves as if AIView had never been installed.

use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use crate::plugin;
use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter, Manager, State};

/// Claude Code gives a hook ten minutes. Answer just before, so a call is never cut off.
const HOLD: Duration = Duration::from_secs(595);
const FIRST_PORT: u16 = 47_615;
const PORTS_TRIED: u16 = 20;
const MAX_BODY: u64 = 2 * 1024 * 1024;
/// How AIView recognises its own entry among the person's hooks.
const MARK: &str = "/aiview/hook/";
/// The same, for an entry that runs this program instead of calling the listener.
const HELPER: &str = "--aiview-hook";

/// One agent AIView can add itself to: where its hooks are kept and how an entry is written there.
pub struct Agent {
    id: &'static str,
    /// The settings file, under the person's home folder.
    file: &'static [&'static str],
    events: &'static [&'static str],
    /// The agent can call a web address itself. Otherwise it runs a command.
    http: bool,
    /// The longest the agent lets a hook take, in the unit that agent counts in.
    timeout: u64,
    /// Extra fields this agent wants on the group or on the handler.
    matcher: Option<&'static str>,
    name: Option<&'static str>,
    /// The file is `{ "<a name>": { "<event>": [...] } }` instead of
    /// `{ "hooks": { "<event>": [...] } }`, and only these events take a matcher.
    named: Option<&'static [&'static str]>,
}

pub const CLAUDE: Agent = Agent {
    id: "claude-code",
    file: &[".claude", "settings.json"],
    events: &["PreToolUse", "PermissionRequest"],
    http: true,
    timeout: 600,
    matcher: None,
    name: None,
    named: None,
};
pub const CODEX: Agent = Agent {
    id: "codex",
    file: &[".codex", "hooks.json"],
    events: &["PreToolUse", "PermissionRequest"],
    http: false,
    timeout: 600,
    matcher: None,
    name: None,
    named: None,
};
/// Gemini CLI has one moment, before every tool, and counts in milliseconds.
pub const GEMINI: Agent = Agent {
    id: "gemini",
    file: &[".gemini", "settings.json"],
    events: &["BeforeTool"],
    http: false,
    timeout: 600_000,
    matcher: Some(".*"),
    name: Some("aiview"),
    named: None,
};
/// Antigravity (the app, the IDE and the `agy` CLI) keeps one entry per hook
/// name, counts in seconds, and is also where AIView learns what it is doing:
/// it keeps no record AIView can read.
pub const ANTIGRAVITY: Agent = Agent {
    id: "antigravity",
    file: &[".gemini", "config", "hooks.json"],
    events: &["PreInvocation", "PreToolUse", "PostToolUse", "Stop"],
    http: false,
    timeout: 600,
    matcher: Some(""),
    name: None,
    named: Some(&["PreToolUse", "PostToolUse"]),
};
/// The name of AIView's entry in a file that keeps one entry per name.
const ENTRY: &str = "aiview";

fn agent_named(id: &str) -> Result<&'static Agent, String> {
    [&CLAUDE, &CODEX, &GEMINI, &ANTIGRAVITY]
        .into_iter()
        .find(|agent| agent.id == id)
        .ok_or_else(|| format!("no control for: {id}"))
}

pub struct Hooks {
    port: u16,
    token: String,
    next: AtomicU64,
    waiting: Mutex<HashMap<u64, Sender<Option<String>>>>,
}

#[derive(Clone, Serialize)]
struct Call {
    id: u64,
    agent: String,
    body: String,
}

fn random_token() -> Result<String, String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// The secret the hooks present, kept across restarts so the settings entry stays valid.
fn stored_token(dir: &Path) -> Result<String, String> {
    let file = dir.join("hook-token");
    if let Ok(token) = fs::read_to_string(&file) {
        if token.trim().len() >= 32 {
            return Ok(token.trim().to_string());
        }
    }
    let token = random_token()?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    fs::write(&file, &token).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&file, fs::Permissions::from_mode(0o600));
    }
    Ok(token)
}

/// Starts the listener. Returns nothing when no port could be opened: the app then only watches.
pub fn start(app: &AppHandle) -> Option<Hooks> {
    let dir = app.path().app_data_dir().ok()?;
    let token = stored_token(&dir).ok()?;
    let (server, port) = (FIRST_PORT..FIRST_PORT + PORTS_TRIED).find_map(|port| {
        tiny_http::Server::http(("127.0.0.1", port))
            .ok()
            .map(|s| (s, port))
    })?;

    // The helper that Codex and Gemini CLI run finds the listener through this.
    let _ = fs::write(dir.join("hook-port"), port.to_string());
    let app = app.clone();
    thread::Builder::new()
        .name("hooks".into())
        .spawn(move || {
            for request in server.incoming_requests() {
                let app = app.clone();
                // One thread per call: a call may wait minutes for the person.
                let _ = thread::Builder::new()
                    .name("hook-call".into())
                    .spawn(move || answer(&app, request));
            }
        })
        .ok()?;

    Some(Hooks {
        port,
        token,
        next: AtomicU64::new(1),
        waiting: Mutex::new(HashMap::new()),
    })
}

fn header<'a>(request: &'a tiny_http::Request, name: &str) -> Option<&'a str> {
    request
        .headers()
        .iter()
        .find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name))
        .map(|h| h.value.as_str())
}

fn respond(request: tiny_http::Request, status: u16, body: String) {
    let json = tiny_http::Header::from_bytes("Content-Type", "application/json").expect("header");
    let _ = request.respond(
        tiny_http::Response::from_string(body)
            .with_status_code(status)
            .with_header(json),
    );
}

fn answer(app: &AppHandle, mut request: tiny_http::Request) {
    let hooks = app.state::<Option<Hooks>>();
    let Some(hooks) = hooks.as_ref() else {
        return respond(request, 503, String::new());
    };

    let agent = request.url().strip_prefix(MARK).map(str::to_string);
    let authorized =
        header(&request, "authorization") == Some(format!("Bearer {}", hooks.token).as_str());
    // A web page open in a browser could reach this port. Browsers always say where a POST comes from.
    let from_page = header(&request, "origin").is_some();
    let (Some(agent), true, false, true) = (
        agent,
        authorized,
        from_page,
        *request.method() == tiny_http::Method::Post,
    ) else {
        return respond(request, 403, String::new());
    };

    let mut body = String::new();
    if request
        .as_reader()
        .take(MAX_BODY)
        .read_to_string(&mut body)
        .is_err()
    {
        return respond(request, 400, String::new());
    }

    let id = hooks.next.fetch_add(1, Ordering::Relaxed);
    let (decided, decision) = channel();
    hooks
        .waiting
        .lock()
        .expect("hooks lock")
        .insert(id, decided);
    // Nobody listening means nobody can decide: no opinion, straight away.
    let reply = match app.emit("aiview://hook", Call { id, agent, body }) {
        Ok(()) => decision.recv_timeout(HOLD).ok().flatten(),
        Err(_) => None,
    };
    hooks.waiting.lock().expect("hooks lock").remove(&id);
    // An empty 200 is how a hook says "carry on as if I were not here".
    respond(request, 200, reply.unwrap_or_default());
}

/// The window's answer to one call. No body means no opinion.
#[tauri::command]
pub fn hook_reply(hooks: State<Option<Hooks>>, id: u64, body: Option<String>) {
    if let Some(hooks) = hooks.as_ref() {
        if let Some(decided) = hooks.waiting.lock().expect("hooks lock").remove(&id) {
            let _ = decided.send(body);
        }
    }
}

fn settings_file(app: &AppHandle, agent: &Agent) -> Result<PathBuf, String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    Ok(agent.file.iter().fold(home, |path, part| path.join(part)))
}

fn handler_is_ours(hook: &Value) -> bool {
    hook["url"].as_str().is_some_and(|url| url.contains(MARK))
        || hook["command"]
            .as_str()
            .is_some_and(|command| command.contains(HELPER))
}

fn is_ours(group: &Value) -> bool {
    group["hooks"]
        .as_array()
        .is_some_and(|hooks| hooks.iter().any(handler_is_ours))
}

/// A path as it goes on a command line: quoted only when it has to be.
fn quoted(path: &str) -> String {
    if path.contains(' ') {
        format!("\"{path}\"")
    } else {
        path.to_string()
    }
}

/// The command an agent runs for a hook: this program, as a go-between to the listener.
pub fn helper_command(program: &str, agent: &Agent, dir: &str) -> String {
    format!("{} {HELPER} {} {}", quoted(program), agent.id, quoted(dir))
}

/// AIView's entry for one agent: a call to the listener, or the command that makes one.
pub fn our_group(agent: &Agent, url: &str, token: &str, command: &str) -> Value {
    let mut handler = if agent.http {
        json!({
            "type": "http",
            "url": url,
            "timeout": agent.timeout,
            "headers": { "Authorization": format!("Bearer {token}") }
        })
    } else {
        json!({ "type": "command", "command": command, "timeout": agent.timeout })
    };
    if let Some(name) = agent.name {
        handler["name"] = json!(name);
    }
    let mut group = json!({ "hooks": [handler.clone()] });
    if let Some(matcher) = agent.matcher {
        group["matcher"] = json!(matcher);
    }
    let Some(matched) = agent.named else {
        return group;
    };
    // The whole entry: tool events take groups with a matcher, the others plain handlers.
    let mut entry = Map::new();
    for event in agent.events {
        let handlers = if matched.contains(event) {
            group.clone()
        } else {
            handler.clone()
        };
        entry.insert((*event).to_string(), json!([handlers]));
    }
    Value::Object(entry)
}

/// Whether the settings carry exactly this entry, on every event it belongs to.
pub fn connected(settings: &Value, agent: &Agent, ours: &Value) -> bool {
    if agent.named.is_some() {
        return &settings[ENTRY] == ours;
    }
    agent.events.iter().all(|event| {
        settings["hooks"][event]
            .as_array()
            .is_some_and(|groups| groups.iter().any(|group| group == ours))
    })
}

/// Takes AIView's entry out. Everything the person or other tools put there stays.
pub fn without_ours(mut settings: Value, agent: &Agent) -> Value {
    if agent.named.is_some() {
        // Only an entry that runs AIView is AIView's, whatever it is called.
        if settings[ENTRY].to_string().contains(HELPER) {
            settings.as_object_mut().expect("object").remove(ENTRY);
        }
        return settings;
    }
    if let Some(hooks) = settings.get_mut("hooks").and_then(Value::as_object_mut) {
        for event in agent.events {
            let emptied = hooks
                .get_mut(*event)
                .and_then(Value::as_array_mut)
                .is_some_and(|groups| {
                    groups.retain(|group| !is_ours(group));
                    groups.is_empty()
                });
            if emptied {
                hooks.remove(*event);
            }
        }
        if hooks.is_empty() {
            settings.as_object_mut().expect("object").remove("hooks");
        }
    }
    settings
}

/// Puts AIView's entry in, replacing an older one of its own.
pub fn with_ours(settings: Value, agent: &Agent, ours: &Value) -> Result<Value, String> {
    let mut settings = without_ours(settings, agent);
    let root = settings
        .as_object_mut()
        .ok_or("the settings file is not an object")?;
    if agent.named.is_some() {
        if root.contains_key(ENTRY) {
            return Err(format!("another hook is already called \"{ENTRY}\""));
        }
        root.insert(ENTRY.to_string(), ours.clone());
        return Ok(settings);
    }
    let hooks = root
        .entry("hooks")
        .or_insert_with(|| Value::Object(Map::new()))
        .as_object_mut()
        .ok_or("\"hooks\" in the settings file is not an object")?;
    for event in agent.events {
        hooks
            .entry(*event)
            .or_insert_with(|| Value::Array(vec![]))
            .as_array_mut()
            .ok_or_else(|| format!("\"hooks.{event}\" in the settings file is not a list"))?
            .push(ours.clone());
    }
    Ok(settings)
}

fn read(path: &Path) -> Result<Value, String> {
    match fs::read_to_string(path) {
        Ok(text) if text.trim().is_empty() => Ok(json!({})),
        // A file AIView cannot read with certainty is a file it does not touch.
        Ok(text) => serde_json::from_str(&text)
            .map_err(|e| format!("could not read {}: {e}", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!({})),
        Err(e) => Err(e.to_string()),
    }
}

fn write(path: &Path, settings: &Value) -> Result<(), String> {
    let dir = path.parent().ok_or("no folder")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    // Keep the file as it was before AIView first changed it.
    let backup = path.with_extension("json.before-aiview");
    if path.exists() && !backup.exists() {
        fs::copy(path, &backup).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())? + "\n";
    // Written beside and moved into place, so a crash never leaves half a file.
    let draft = path.with_extension("json.aiview-draft");
    fs::write(&draft, text).map_err(|e| e.to_string())?;
    fs::rename(&draft, path).map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct ControlStatus {
    /// The listener is up, so control is possible at all.
    available: bool,
    connected: bool,
    /// The file that is changed when the person connects or disconnects.
    settings: String,
}

/// Where this program is, as an agent should run it. An AppImage runs from a
/// folder that changes at every start; the file the person opened does not.
fn program() -> Result<String, String> {
    if let Some(image) = std::env::var_os("APPIMAGE") {
        return Ok(image.to_string_lossy().into_owned());
    }
    std::env::current_exe()
        .map(|path| path.to_string_lossy().into_owned())
        .map_err(|e| e.to_string())
}

fn ours(app: &AppHandle, hooks: &Hooks, agent: &Agent) -> Result<Value, String> {
    let url = format!("http://127.0.0.1:{}{MARK}{}", hooks.port, agent.id);
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let command = helper_command(&program()?, agent, &dir.to_string_lossy());
    Ok(our_group(agent, &url, &hooks.token, &command))
}

#[tauri::command]
pub fn control_status(
    app: AppHandle,
    hooks: State<Option<Hooks>>,
    agent: String,
) -> Result<ControlStatus, String> {
    if let Some(plugin) = plugin::named(&agent) {
        let path = plugin.path(&app.path().home_dir().map_err(|e| e.to_string())?);
        let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
        return Ok(ControlStatus {
            available: hooks.is_some(),
            connected: hooks.is_some() && plugin::connected(&path, &plugin.text(&data)),
            settings: path.display().to_string(),
        });
    }
    let agent = agent_named(&agent)?;
    let path = settings_file(&app, agent)?;
    let connected = match hooks.as_ref() {
        Some(hooks) => {
            let settings = read(&path).unwrap_or_else(|_| json!({}));
            let ours = ours(&app, hooks, agent)?;
            // The port or the place of the app can differ from last time. The entry is AIView's
            // own, so it is kept pointing here.
            if !connected(&settings, agent, &ours)
                && settings != without_ours(settings.clone(), agent)
            {
                write(&path, &with_ours(settings, agent, &ours)?)?;
            }
            connected(&read(&path).unwrap_or_else(|_| json!({})), agent, &ours)
        }
        None => false,
    };
    Ok(ControlStatus {
        available: hooks.is_some(),
        connected,
        settings: path.display().to_string(),
    })
}

/// Adds or removes AIView's entry in the agent's settings. Only ever called by the person's own click.
#[tauri::command]
pub fn control_connect(
    app: AppHandle,
    hooks: State<Option<Hooks>>,
    agent: String,
    on: bool,
) -> Result<(), String> {
    if let Some(plugin) = plugin::named(&agent) {
        if on && hooks.is_none() {
            return Err("AIView could not open its local listener".into());
        }
        let path = plugin.path(&app.path().home_dir().map_err(|e| e.to_string())?);
        let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
        return plugin::connect(&path, &plugin.text(&data), on);
    }
    let agent = agent_named(&agent)?;
    let path = settings_file(&app, agent)?;
    let settings = read(&path)?;
    let next = if on {
        let hooks = hooks
            .as_ref()
            .ok_or("AIView could not open its local listener")?;
        with_ours(settings, agent, &ours(&app, hooks, agent)?)?
    } else {
        without_ours(settings, agent)
    };
    write(&path, &next)
}

/// Run as `aiview --aiview-hook <agent> <folder>` by an agent that can only run a
/// command for its hooks. Passes the call on standard input to the listener and
/// prints its answer. Whatever goes wrong, it prints nothing and ends well, which
/// every agent reads as "no opinion". Returns whether this was such a run.
pub fn helper() -> bool {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) != Some(HELPER) {
        return false;
    }
    if let (Some(agent), Some(dir)) = (args.get(2), args.get(3)) {
        let mut call = Vec::new();
        let read = std::io::stdin().take(MAX_BODY).read_to_end(&mut call);
        if read.is_ok() && agent_named(agent).is_ok() {
            if let Some(answer) = relay(agent, Path::new(dir), &call) {
                let _ = std::io::stdout().write_all(answer.as_bytes());
            }
        }
    }
    true
}

fn relay(agent: &str, dir: &Path, call: &[u8]) -> Option<String> {
    let token = fs::read_to_string(dir.join("hook-token")).ok()?;
    let port: u16 = fs::read_to_string(dir.join("hook-port"))
        .ok()?
        .trim()
        .parse()
        .ok()?;
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(2)).ok()?;
    stream
        .set_read_timeout(Some(HOLD + Duration::from_secs(10)))
        .ok()?;
    write!(
        stream,
        "POST {MARK}{agent} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        token.trim(),
        call.len()
    )
    .ok()?;
    stream.write_all(call).ok()?;
    let mut reply = String::new();
    stream.read_to_string(&mut reply).ok()?;
    let (head, body) = reply.split_once("\r\n\r\n")?;
    let ok = head.lines().next()?.split(' ').nth(1)? == "200";
    (ok && !body.trim().is_empty()).then(|| body.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const URL: &str = "http://127.0.0.1:47615/aiview/hook/claude-code";

    fn claude(url: &str) -> Value {
        our_group(&CLAUDE, url, "secret", "")
    }

    fn theirs() -> Value {
        json!({
            "model": "opus",
            "hooks": {
                "PreToolUse": [{ "matcher": "Bash", "hooks": [{ "type": "command", "command": "./check.sh" }] }],
                "Stop": [{ "hooks": [{ "type": "command", "command": "say done" }] }]
            },
            "permissions": { "allow": ["Bash(npm test)"] }
        })
    }

    #[test]
    fn connecting_adds_only_our_entry_and_disconnecting_restores_the_file() {
        let ours = claude(URL);
        let connected_settings = with_ours(theirs(), &CLAUDE, &ours).unwrap();
        assert!(connected(&connected_settings, &CLAUDE, &ours));
        // The person's own hook is still there, first.
        assert_eq!(
            connected_settings["hooks"]["PreToolUse"][0]["hooks"][0]["command"],
            "./check.sh"
        );
        assert_eq!(
            connected_settings["hooks"]["PreToolUse"][1]["hooks"][0]["headers"]["Authorization"],
            "Bearer secret"
        );
        assert_eq!(
            connected_settings["hooks"]["PermissionRequest"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert_eq!(without_ours(connected_settings, &CLAUDE), theirs());
    }

    #[test]
    fn connecting_twice_or_on_a_new_port_leaves_one_entry() {
        let once = with_ours(json!({}), &CLAUDE, &claude(URL)).unwrap();
        let elsewhere = claude("http://127.0.0.1:47616/aiview/hook/claude-code");
        let moved = with_ours(once, &CLAUDE, &elsewhere).unwrap();
        assert_eq!(moved["hooks"]["PreToolUse"].as_array().unwrap().len(), 1);
        assert!(!connected(&moved, &CLAUDE, &claude(URL)));
        assert_eq!(without_ours(moved, &CLAUDE), json!({}));
    }

    #[test]
    fn settings_of_an_unexpected_shape_are_refused_not_overwritten() {
        let ours = claude(URL);
        assert!(with_ours(json!([]), &CLAUDE, &ours).is_err());
        assert!(with_ours(json!({ "hooks": "none" }), &CLAUDE, &ours).is_err());
        assert!(with_ours(json!({ "hooks": { "PreToolUse": {} } }), &CLAUDE, &ours).is_err());
    }

    #[test]
    fn key_order_in_the_file_is_kept() {
        let text =
            serde_json::to_string(&with_ours(theirs(), &CLAUDE, &claude(URL)).unwrap()).unwrap();
        assert!(text.find("\"model\"").unwrap() < text.find("\"hooks\"").unwrap());
        assert!(text.find("\"hooks\"").unwrap() < text.find("\"permissions\"").unwrap());
    }

    #[test]
    fn codex_and_gemini_get_a_command_in_their_own_shape() {
        let command = helper_command("/opt/AIView/aiview", &CODEX, "/home/me/.local/share/aiview");
        assert_eq!(
            command,
            "/opt/AIView/aiview --aiview-hook codex /home/me/.local/share/aiview"
        );
        let codex = with_ours(json!({}), &CODEX, &our_group(&CODEX, "", "", &command)).unwrap();
        assert_eq!(
            codex["hooks"]["PermissionRequest"][0],
            json!({ "hooks": [{ "type": "command", "command": command, "timeout": 600 }] })
        );

        let spaced = helper_command("C:\\Users\\Ana Lima\\AIView.exe", &GEMINI, "C:\\data");
        assert!(spaced.starts_with("\"C:\\Users\\Ana Lima\\AIView.exe\" --aiview-hook gemini "));
        let ours = our_group(&GEMINI, "", "", &spaced);
        let gemini = with_ours(json!({ "theme": "dark" }), &GEMINI, &ours).unwrap();
        let entry = &gemini["hooks"]["BeforeTool"][0];
        assert_eq!(entry["matcher"], ".*");
        assert_eq!(entry["hooks"][0]["name"], "aiview");
        assert_eq!(entry["hooks"][0]["timeout"], 600_000);
        assert!(connected(&gemini, &GEMINI, &ours));
        assert_eq!(without_ours(gemini, &GEMINI), json!({ "theme": "dark" }));
    }

    #[test]
    fn antigravity_gets_one_entry_of_its_own_beside_the_persons_hooks() {
        let command = helper_command("/opt/AIView/aiview", &ANTIGRAVITY, "/data");
        let ours = our_group(&ANTIGRAVITY, "", "", &command);
        let handler = json!({ "type": "command", "command": command, "timeout": 600 });
        assert_eq!(
            ours,
            json!({
                "PreInvocation": [handler],
                "PreToolUse": [{ "matcher": "", "hooks": [handler] }],
                "PostToolUse": [{ "matcher": "", "hooks": [handler] }],
                "Stop": [handler]
            })
        );
        let theirs =
            json!({ "my-linter": { "PostToolUse": [{ "matcher": "edit_file", "hooks": [] }] } });
        let both = with_ours(theirs.clone(), &ANTIGRAVITY, &ours).unwrap();
        assert!(connected(&both, &ANTIGRAVITY, &ours));
        assert_eq!(both["my-linter"], theirs["my-linter"]);
        // Connecting again replaces AIView's entry instead of failing on it.
        assert_eq!(with_ours(both.clone(), &ANTIGRAVITY, &ours).unwrap(), both);
        assert_eq!(without_ours(both, &ANTIGRAVITY), theirs);

        // A hook of the person's that happens to be called "aiview" is left alone.
        let taken = json!({ "aiview": { "Stop": [{ "type": "command", "command": "say done" }] } });
        assert!(with_ours(taken.clone(), &ANTIGRAVITY, &ours).is_err());
        assert_eq!(without_ours(taken.clone(), &ANTIGRAVITY), taken);
    }

    #[test]
    fn the_helper_passes_a_call_to_the_listener_and_returns_its_answer() {
        let dir = std::env::temp_dir().join(format!("aiview-hook-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
        let port = server.server_addr().to_ip().unwrap().port();
        fs::write(dir.join("hook-token"), "secret\n").unwrap();
        fs::write(dir.join("hook-port"), port.to_string()).unwrap();
        let listener = thread::spawn(move || {
            for reply in ["{\"decision\":\"deny\"}", ""] {
                let mut request = server.recv().unwrap();
                let mut body = String::new();
                request.as_reader().read_to_string(&mut body).unwrap();
                assert_eq!(request.url(), "/aiview/hook/gemini");
                assert_eq!(header(&request, "authorization"), Some("Bearer secret"));
                assert_eq!(body, "{\"tool_name\":\"run_shell_command\"}");
                respond(request, 200, reply.to_string());
            }
        });
        let call = b"{\"tool_name\":\"run_shell_command\"}";
        assert_eq!(
            relay("gemini", &dir, call).as_deref(),
            Some("{\"decision\":\"deny\"}")
        );
        // No opinion from AIView is no output from the helper.
        assert_eq!(relay("gemini", &dir, call), None);
        listener.join().unwrap();
        // With AIView closed nothing answers, and the agent carries on.
        assert_eq!(relay("gemini", &dir, call), None);
        fs::remove_dir_all(&dir).unwrap();
    }
}
