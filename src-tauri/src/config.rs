use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    #[serde(default)]
    pub tmdb_api_key: String,
    #[serde(default)]
    pub tvdb_api_key: String,
    #[serde(default)]
    pub movies_root: String,
    #[serde(default)]
    pub shows_root: String,
    #[serde(default = "default_lang")]
    pub subtitle_lang: String,
    #[serde(default = "default_pinned")]
    pub pinned_langs: Vec<String>,
    #[serde(default = "default_true")]
    pub include_default_tag: bool,
    #[serde(default = "default_true")]
    pub show_lang_menu: bool,
    #[serde(default = "default_true")]
    pub move_to_library: bool,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_width")]
    pub window_width: u32,
    #[serde(default = "default_height")]
    pub window_height: u32,
    #[serde(default)]
    pub show_episode_titles: std::collections::HashMap<String, bool>,
    #[serde(default)]
    pub has_seen_welcome: bool,
    #[serde(default = "default_true")]
    pub sidebar_collapsed: bool,
    #[serde(default)]
    pub mouse_back_enabled: bool,
}

fn default_lang() -> String {
    "en".to_string()
}
fn default_pinned() -> Vec<String> {
    vec!["en".to_string()]
}
fn default_true() -> bool {
    true
}
fn default_theme() -> String {
    "dark".to_string()
}
fn default_width() -> u32 {
    1220
}
fn default_height() -> u32 {
    780
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            tmdb_api_key: String::new(),
            tvdb_api_key: String::new(),
            movies_root: String::new(),
            shows_root: String::new(),
            subtitle_lang: default_lang(),
            pinned_langs: default_pinned(),
            include_default_tag: true,
            show_lang_menu: true,
            move_to_library: true,
            theme: default_theme(),
            window_width: default_width(),
            window_height: default_height(),
            show_episode_titles: std::collections::HashMap::new(),
            has_seen_welcome: false,
            sidebar_collapsed: true,
            mouse_back_enabled: false,
        }
    }
}

static RESOLVED_DATA_DIR: Lazy<PathBuf> = Lazy::new(|| {
    if cfg!(debug_assertions) {
        let dir = std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join("data");
        let _ = fs::create_dir_all(&dir);
        return dir;
    }

    // 1. Linux AppImage: place `data/` right next to the user's `.AppImage` file
    if let Ok(appimage_path) = std::env::var("APPIMAGE") {
        if let Some(parent) = PathBuf::from(&appimage_path).parent() {
            let dir = parent.join("data");
            if fs::create_dir_all(&dir).is_ok() {
                return dir;
            }
        }
    }

    // 2. Portable executable directory (Windows .exe or extracted Linux binary)
    if let Some(parent) = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
    {
        let dir = parent.join("data");
        if fs::create_dir_all(&dir).is_ok() {
            let probe = dir.join(format!(".write_test_{}", std::process::id()));
            if fs::write(&probe, b"").is_ok() {
                let _ = fs::remove_file(&probe);
                return dir;
            }
        }
    }

    // 3. Fallback for system-installed packages (e.g. Linux .deb in read-only /usr/bin, or Windows Program Files)
    let fallback = std::env::var("XDG_CONFIG_HOME")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var("APPDATA").ok().filter(|s| !s.trim().is_empty()).map(PathBuf::from))
        .or_else(|| std::env::var("HOME").ok().map(|h| PathBuf::from(h).join(".config")))
        .unwrap_or_else(|| PathBuf::from("."))
        .join("jellysort");
    let _ = fs::create_dir_all(&fallback);
    fallback
});

/// Strictly keeps all JellySort configuration & logs inside a portable `data/` folder:
/// - Windows portable `.exe` -> `<exe_dir>/data/`
/// - Linux `.AppImage` -> `<appimage_dir>/data/` (portable next to the AppImage!)
/// - Linux `.deb` system install (read-only `/usr/bin`) -> `~/.config/jellysort/`
/// Never writes anything into the user's Movies or TV Shows library folders.
pub fn data_dir() -> PathBuf {
    RESOLVED_DATA_DIR.clone()
}

pub fn config_path() -> PathBuf {
    data_dir().join("config.json")
}

pub fn undo_log_path() -> PathBuf {
    data_dir().join("undo_log.json")
}

pub fn posters_dir() -> PathBuf {
    let dir = data_dir().join("posters");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn load_config() -> AppConfig {
    let path = config_path();
    if !path.exists() {
        let cfg = AppConfig::default();
        let _ = save_config(&cfg);
        return cfg;
    }
    match fs::read_to_string(&path) {
        Ok(contents) => serde_json::from_str(&contents).unwrap_or_default(),
        Err(_) => AppConfig::default(),
    }
}

pub fn save_config(cfg: &AppConfig) -> Result<(), String> {
    let path = config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create data directory: {e}"))?;
    }
    let json = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("Failed to serialize config: {e}"))?;
    fs::write(&path, json).map_err(|e| format!("Failed to write config.json: {e}"))
}
