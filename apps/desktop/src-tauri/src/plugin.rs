//! Control for agents that take a plugin file instead of an entry in a settings
//! file. AIView writes one file of its own into the agent's plugin folder and
//! removes that same file again; it never touches anything else there.

use std::fs;
use std::path::{Path, PathBuf};

/// One agent AIView adds a plugin file to.
pub struct Plugin {
    pub id: &'static str,
    /// An environment variable that moves the agent's folder, if it has one.
    env: Option<&'static str>,
    /// The agent's folder under the person's home, when the variable is not set.
    home: &'static [&'static str],
    /// Where the plugin goes inside that folder.
    file: &'static [&'static str],
    source: &'static str,
}

/// Where the plugin finds AIView's listener: replaced by the app's data folder.
const PLACE: &str = "__AIVIEW_DIR__";
/// How AIView recognises a file as its own before replacing or removing it.
const MARK: &str = "/aiview/hook/";

pub const PI: Plugin = Plugin {
    id: "pi",
    env: Some("PI_CODING_AGENT_DIR"),
    home: &[".pi", "agent"],
    file: &["extensions", "aiview.ts"],
    source: include_str!("../plugins/pi.ts"),
};

pub fn named(id: &str) -> Option<&'static Plugin> {
    [&PI].into_iter().find(|plugin| plugin.id == id)
}

impl Plugin {
    pub fn path(&self, home: &Path) -> PathBuf {
        let folder = self
            .env
            .and_then(std::env::var_os)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                self.home
                    .iter()
                    .fold(home.to_path_buf(), |p, part| p.join(part))
            });
        self.file.iter().fold(folder, |path, part| path.join(part))
    }

    /// The file as it should be, pointing at this app's data folder.
    pub fn text(&self, data: &Path) -> String {
        let place = serde_json::to_string(&data.to_string_lossy()).expect("a string");
        self.source.replace(PLACE, &place)
    }
}

fn is_ours(path: &Path) -> bool {
    fs::read_to_string(path).is_ok_and(|text| text.contains(MARK))
}

/// Whether the plugin is in place. An older copy of AIView's own file is brought up to date.
pub fn connected(path: &Path, text: &str) -> bool {
    match fs::read_to_string(path) {
        Ok(now) if now == text => true,
        Ok(now) if now.contains(MARK) => fs::write(path, text).is_ok(),
        _ => false,
    }
}

pub fn connect(path: &Path, text: &str, on: bool) -> Result<(), String> {
    if path.exists() && !is_ours(path) {
        // Someone else's file with our name: not ours to replace or remove.
        return Err(format!("{} is not AIView's file", path.display()));
    }
    if on {
        let dir = path.parent().ok_or("no folder")?;
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        fs::write(path, text).map_err(|e| e.to_string())
    } else if path.exists() {
        fs::remove_file(path).map_err(|e| e.to_string())
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_plugin_points_at_this_apps_folder_even_on_windows() {
        let text = PI.text(Path::new("C:\\Users\\Ana Lima\\AppData\\Roaming\\aiview"));
        assert!(text.contains(
            "const AIVIEW = \"C:\\\\Users\\\\Ana Lima\\\\AppData\\\\Roaming\\\\aiview\";"
        ));
        assert!(!text.contains(PLACE));
        assert!(text.contains("/aiview/hook/pi"));
    }

    #[test]
    fn only_aiviews_own_file_is_written_replaced_or_removed() {
        let home = std::env::temp_dir().join(format!("aiview-plugin-{}", std::process::id()));
        let _ = fs::remove_dir_all(&home);
        let path = home
            .join(".pi")
            .join("agent")
            .join("extensions")
            .join("aiview.ts");
        let text = PI.text(Path::new("/data"));

        assert!(!connected(&path, &text));
        connect(&path, &text, true).unwrap();
        assert!(connected(&path, &text));

        // AIView moved: the file follows.
        let moved = PI.text(Path::new("/elsewhere"));
        assert!(connected(&path, &moved));
        assert_eq!(fs::read_to_string(&path).unwrap(), moved);

        connect(&path, &moved, false).unwrap();
        assert!(!path.exists());
        connect(&path, &moved, false).unwrap();

        fs::write(&path, "export default function () {}\n").unwrap();
        assert!(!connected(&path, &text));
        assert!(connect(&path, &text, true).is_err());
        assert!(connect(&path, &text, false).is_err());
        assert!(path.exists());
        fs::remove_dir_all(&home).unwrap();
    }
}
