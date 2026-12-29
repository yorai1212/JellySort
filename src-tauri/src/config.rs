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
        }
    }
}

/// Strictly keeps all JellySort configuration & logs inside a single portable `data/` folder
/// next to the executable (or inside the project directory during development).
/// Never writes anything into the user's Movies or TV Shows library folders.
pub fn data_dir() -> PathBuf {
    let base = if cfg!(debug_assertions) {
        std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
    } else {
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()))
            .unwrap_or_else(|| PathBuf::from("."))
    };
    let dir = base.join("data");
    let _ = fs::create_dir_all(&dir);
    dir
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
