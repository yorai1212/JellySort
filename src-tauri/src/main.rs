#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod fs_ops;
mod sanitize;
mod tmdb;
mod tvdb;

use config::{load_config, save_config, AppConfig};
use fs_ops::{
    check_conflicts, collect_media_files_from_paths, execute_renames, get_undo_preview,
    has_undo_available, list_library_movies, list_library_shows, rename_folder_in_place,
    scan_existing_movie_extras, scan_existing_movie_folder, scan_existing_show_folders,
    undo_last_rename, undo_selected, ExecuteRenameResult, ExistingFoldersScan, LocalLibraryItem,
    LocalMediaFile, RenameOperation, UndoLog,
};
use sanitize::sanitize_windows_name;
use serde::{Deserialize, Serialize};
use tmdb::{get_movie_poster, get_movie_posters, search_movies, test_tmdb_key, MovieSearchResult};
use tvdb::{get_show_details, get_show_posters, search_shows, test_tvdb_key, ShowDetails, ShowSearchResult};
use tauri::{LogicalSize, Manager, WindowEvent};

#[derive(Debug, Clone, Serialize, Deserialize)]
struct UpdateInfo {
    version: String,
    url: String,
}

fn parse_semver_tuple(v: &str) -> (u32, u32, u32) {
    let clean = v.trim().trim_start_matches('v').trim_start_matches('V');
    let mut parts = clean.split('.').map(|s| {
        s.chars()
            .take_while(|c| c.is_ascii_digit())
            .collect::<String>()
            .parse::<u32>()
            .unwrap_or(0)
    });
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

#[tauri::command]
fn cmd_load_config() -> AppConfig {
    load_config()
}

#[tauri::command]
fn cmd_save_config(cfg: AppConfig) -> Result<(), String> {
    save_config(&cfg)
}

#[tauri::command]
fn cmd_get_data_dir() -> String {
    config::data_dir().to_string_lossy().to_string()
}

#[tauri::command]
fn cmd_sanitize_name(name: String) -> String {
    sanitize_windows_name(&name)
}

#[tauri::command]
async fn cmd_fetch_movie_poster(movie_id: i64) -> Result<Option<String>, String> {
    let cfg = load_config();
    get_movie_poster(&cfg.tmdb_api_key, movie_id).await
}

#[tauri::command]
async fn cmd_search_movies(query: String) -> Result<Vec<MovieSearchResult>, String> {
    let cfg = load_config();
    search_movies(&cfg.tmdb_api_key, &query).await
}

#[tauri::command]
async fn cmd_test_tmdb_key(api_key: String) -> Result<bool, String> {
    test_tmdb_key(&api_key).await
}

#[tauri::command]
async fn cmd_test_tvdb_key(api_key: String) -> Result<bool, String> {
    test_tvdb_key(&api_key).await
}

#[tauri::command]
async fn cmd_get_movie_posters(movie_id: i64) -> Result<Vec<String>, String> {
    let cfg = load_config();
    get_movie_posters(&cfg.tmdb_api_key, movie_id).await
}

#[tauri::command]
async fn cmd_get_show_posters(show_id: i64) -> Result<Vec<String>, String> {
    let cfg = load_config();
    get_show_posters(&cfg.tvdb_api_key, show_id).await
}

#[tauri::command]
async fn cmd_check_github_update() -> Option<UpdateInfo> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(6))
        .build()
        .ok()?;
    let resp = client
        .get("https://api.github.com/repos/yorai1212/JellySort/releases/latest")
        .header("User-Agent", format!("JellySort/{}", env!("CARGO_PKG_VERSION")))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    #[derive(Deserialize)]
    struct GhRelease {
        tag_name: String,
        html_url: String,
    }
    let rel: GhRelease = resp.json().await.ok()?;
    let current = parse_semver_tuple(env!("CARGO_PKG_VERSION"));
    let latest = parse_semver_tuple(&rel.tag_name);
    if latest > current {
        Some(UpdateInfo {
            version: rel.tag_name,
            url: rel.html_url,
        })
    } else {
        None
    }
}

#[tauri::command]
async fn cmd_search_shows(query: String) -> Result<Vec<ShowSearchResult>, String> {
    let cfg = load_config();
    search_shows(&cfg.tvdb_api_key, &query).await
}

#[tauri::command]
async fn cmd_get_show_details(show_id: i64) -> Result<ShowDetails, String> {
    let cfg = load_config();
    get_show_details(&cfg.tvdb_api_key, show_id).await
}

#[tauri::command]
fn cmd_list_media_files(paths: Vec<String>) -> Vec<LocalMediaFile> {
    collect_media_files_from_paths(paths)
}

#[tauri::command]
fn cmd_open_external_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Invalid URL.".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed to open browser: {e}"))?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("Failed to open browser: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn cmd_open_in_explorer(path: String) -> Result<(), String> {
    let p = std::path::Path::new(&path);
    if !p.exists() {
        return Err("Folder does not exist yet.".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to open File Explorer: {e}"))?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn cmd_reveal_in_folder(path: String) -> Result<(), String> {
    let p = std::path::Path::new(&path);
    if !p.exists() {
        return Err("File no longer exists on disk.".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let clean = path.replace('"', "");
        std::process::Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{clean}\""))
            .spawn()
            .map_err(|e| format!("Failed to open File Explorer: {e}"))?;
    }
    #[cfg(target_os = "linux")]
    {
        let target_dir = if p.is_file() {
            p.parent().unwrap_or(p)
        } else {
            p
        };
        std::process::Command::new("xdg-open")
            .arg(target_dir)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn cmd_trash_file(path: String) -> Result<(), String> {
    let p = std::path::Path::new(&path);
    if !p.exists() {
        return Err("File no longer exists on disk.".to_string());
    }
    if !p.is_file() {
        return Err("Only individual files can be moved to Trash.".to_string());
    }
    let name = p
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    trash::delete(p).map_err(|e| {
        format!(
            "Could not move '{name}' to Trash (it may be open in another app like VLC or Jellyfin, or the drive's Trash is unavailable): {e}"
        )
    })
}

#[tauri::command]
async fn cmd_download_image_to(url: String, dest_path: String) -> Result<(), String> {
    let trimmed_url = url.trim();
    if !trimmed_url.starts_with("https://") && !trimmed_url.starts_with("http://") {
        return Err("Invalid image URL.".to_string());
    }
    let trimmed_dest = dest_path.trim();
    if trimmed_dest.is_empty() {
        return Err("No destination file path selected.".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;
    let resp = client
        .get(trimmed_url)
        .header("User-Agent", format!("JellySort/{}", env!("CARGO_PKG_VERSION")))
        .send()
        .await
        .map_err(|e| format!("Failed to download poster image: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Image server returned HTTP {}.", resp.status().as_u16()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed to read image data: {e}"))?;
    if let Some(parent) = std::path::Path::new(trimmed_dest).parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create destination folder: {e}"))?;
        }
    }
    std::fs::write(trimmed_dest, &bytes)
        .map_err(|e| format!("Failed to save image file: {e}"))?;
    Ok(())
}

#[tauri::command]
fn cmd_list_cached_posters() -> std::collections::HashMap<String, String> {
    let mut map = std::collections::HashMap::new();
    let dir = config::posters_dir();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                if let Some(stem) = p.file_stem().and_then(|s| s.to_str()) {
                    if let Ok(url) = std::fs::read_to_string(&p) {
                        if url.starts_with("http://") || url.starts_with("https://") {
                            map.insert(stem.to_string(), url.trim().to_string());
                        }
                    }
                }
            }
        }
    }
    map
}

#[tauri::command]
fn cmd_save_cached_poster(key: String, url: String) -> Result<(), String> {
    let safe_key: String = key
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if safe_key.is_empty() || (!url.starts_with("http://") && !url.starts_with("https://")) {
        return Ok(());
    }
    let path = config::posters_dir().join(format!("{safe_key}.url"));
    std::fs::write(path, url.trim()).map_err(|e| format!("Failed to cache poster URL: {e}"))
}

#[tauri::command]
fn cmd_list_library_movies(movies_root: String) -> Vec<LocalLibraryItem> {
    list_library_movies(&movies_root)
}

#[tauri::command]
fn cmd_list_library_shows(shows_root: String) -> Vec<LocalLibraryItem> {
    list_library_shows(&shows_root)
}

#[tauri::command]
fn cmd_scan_movie_folder(
    movies_root: String,
    folder_name: String,
    tmdb_id: i64,
) -> (bool, String) {
    scan_existing_movie_folder(&movies_root, &folder_name, tmdb_id)
}

#[tauri::command]
fn cmd_scan_movie_extras(movie_folder_path: String) -> Vec<String> {
    scan_existing_movie_extras(&movie_folder_path)
}

#[tauri::command]
fn cmd_rename_folder(source_path: String, new_folder_name: String) -> Result<String, String> {
    rename_folder_in_place(&source_path, &new_folder_name)
}

#[tauri::command]
fn cmd_get_undo_preview() -> Option<UndoLog> {
    get_undo_preview()
}

#[tauri::command]
fn cmd_scan_show_folders(
    shows_root: String,
    folder_name: String,
    tvdb_id: i64,
) -> ExistingFoldersScan {
    scan_existing_show_folders(&shows_root, &folder_name, tvdb_id)
}

#[tauri::command]
fn cmd_check_conflicts(destinations: Vec<String>) -> Vec<String> {
    check_conflicts(destinations)
}

#[tauri::command]
fn cmd_execute_renames(
    operations: Vec<RenameOperation>,
    create_dirs: Vec<String>,
) -> Result<ExecuteRenameResult, String> {
    execute_renames(operations, create_dirs)
}

#[tauri::command]
fn cmd_has_undo() -> bool {
    has_undo_available()
}

#[tauri::command]
fn cmd_undo_selected(
    selected_move_indices: Vec<usize>,
    selected_dir_indices: Vec<usize>,
) -> Result<ExecuteRenameResult, String> {
    undo_selected(selected_move_indices, selected_dir_indices)
}

#[tauri::command]
fn cmd_undo_last_rename() -> Result<ExecuteRenameResult, String> {
    undo_last_rename()
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Forget any Undo actions from previous sessions on startup
            let _ = std::fs::remove_file(config::undo_log_path());
            let cfg = load_config();
            if let Some(win) = app.get_webview_window("main") {
                let w = cfg.window_width.max(960) as f64;
                let h = cfg.window_height.max(640) as f64;
                let _ = win.set_size(LogicalSize::new(w, h));
                let _ = win.maximize();
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Remember ONLY window size (never last tab/mode) & forget Undo log on close
            if let WindowEvent::CloseRequested { .. } = event {
                let _ = std::fs::remove_file(config::undo_log_path());
                if let Ok(size) = window.inner_size() {
                    if let Ok(scale) = window.scale_factor() {
                        let w = (size.width as f64 / scale).round() as u32;
                        let h = (size.height as f64 / scale).round() as u32;
                        if w >= 800 && h >= 500 {
                            let mut cfg = load_config();
                            cfg.window_width = w;
                            cfg.window_height = h;
                            let _ = save_config(&cfg);
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            cmd_load_config,
            cmd_save_config,
            cmd_get_data_dir,
            cmd_sanitize_name,
            cmd_fetch_movie_poster,
            cmd_search_movies,
            cmd_test_tmdb_key,
            cmd_test_tvdb_key,
            cmd_get_movie_posters,
            cmd_get_show_posters,
            cmd_check_github_update,
            cmd_search_shows,
            cmd_get_show_details,
            cmd_list_media_files,
            cmd_open_external_url,
            cmd_open_in_explorer,
            cmd_reveal_in_folder,
            cmd_trash_file,
            cmd_download_image_to,
            cmd_list_cached_posters,
            cmd_save_cached_poster,
            cmd_list_library_movies,
            cmd_list_library_shows,
            cmd_scan_movie_folder,
            cmd_scan_movie_extras,
            cmd_rename_folder,
            cmd_scan_show_folders,
            cmd_check_conflicts,
            cmd_execute_renames,
            cmd_has_undo,
            cmd_get_undo_preview,
            cmd_undo_selected,
            cmd_undo_last_rename,
        ])
        .run(tauri::generate_context!())
        .expect("error while running JellySort");
}
