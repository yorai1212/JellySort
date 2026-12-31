use crate::config::undo_log_path;
use crate::sanitize::{file_extension_lower, is_subtitle_ext, is_video_ext};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalMediaFile {
    pub path: String,
    pub name: String,
    pub ext: String,
    pub kind: String, // "video" | "subtitle"
    pub parsed_season: Option<i32>,
    pub parsed_episode: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExistingFoldersScan {
    pub show_folder_exists: bool,
    pub show_folder_path: String,
    pub existing_seasons: Vec<i32>,
    pub specials_exists: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RenameOperation {
    pub source: String,
    pub destination: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExecuteRenameResult {
    pub moved_count: usize,
    pub created_dirs_count: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalLibraryItem {
    pub folder_name: String,
    pub folder_path: String,
    pub title: String,
    pub year: String,
    pub db_id: Option<i64>,
    pub file_count: usize,
    pub season_count: usize,
    pub video_count: usize,
    pub subtitle_count: usize,
    pub modified_secs: u64,
}

fn dir_modified_secs(path: &Path) -> u64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn count_media_recursive(dir: &Path) -> (usize, usize) {
    let mut videos = 0usize;
    let mut subs = 0usize;
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let (v, s) = count_media_recursive(&p);
                videos += v;
                subs += s;
            } else if p.is_file() {
                let ext = file_extension_lower(&p.to_string_lossy());
                if is_video_ext(&ext) {
                    videos += 1;
                } else if is_subtitle_ext(&ext) {
                    subs += 1;
                }
            }
        }
    }
    (videos, subs)
}

fn parse_library_folder_name(name: &str, id_prefix: &str) -> (String, String, Option<i64>) {
    let id_re = Regex::new(&format!(r"(?i)\[{id_prefix}-(\d+)\]")).unwrap();
    let db_id = id_re
        .captures(name)
        .and_then(|c| c.get(1))
        .and_then(|m| m.as_str().parse::<i64>().ok());

    let without_id = id_re.replace(name, "").trim().to_string();
    let year_re = Regex::new(r"\((\d{4})\)\s*$").unwrap();
    let year = year_re
        .captures(&without_id)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())
        .unwrap_or_default();

    let title = year_re.replace(&without_id, "").trim().to_string();
    (if title.is_empty() { name.to_string() } else { title }, year, db_id)
}

pub fn list_library_movies(movies_root: &str) -> Vec<LocalLibraryItem> {
    let root = Path::new(movies_root.trim());
    if movies_root.trim().is_empty() || !root.exists() {
        return vec![];
    }

    let mut items = Vec::new();
    if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            let folder_name = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            if folder_name.is_empty() {
                continue;
            }
            let (title, year, db_id) = parse_library_folder_name(&folder_name, "tmdbid");
            let _file_count = fs::read_dir(&p)
                .map(|rd| {
                    rd.flatten()
                        .filter(|e| {
                            let ep = e.path();
                            if !ep.is_file() {
                                return false;
                            }
                            let ext = file_extension_lower(&ep.to_string_lossy());
                            is_video_ext(&ext) || is_subtitle_ext(&ext)
                        })
                        .count()
                })
                .unwrap_or(0);

            let (video_count, subtitle_count) = count_media_recursive(&p);
            items.push(LocalLibraryItem {
                folder_name,
                folder_path: p.to_string_lossy().to_string(),
                title,
                year,
                db_id,
                file_count: video_count + subtitle_count,
                season_count: 0,
                video_count,
                subtitle_count,
                modified_secs: dir_modified_secs(&p),
            });
        }
    }
    items.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    items
}

pub fn list_library_shows(shows_root: &str) -> Vec<LocalLibraryItem> {
    let root = Path::new(shows_root.trim());
    if shows_root.trim().is_empty() || !root.exists() {
        return vec![];
    }

    let season_re = Regex::new(r"(?i)^(season\s+\d{1,2}|specials)$").unwrap();
    let mut items = Vec::new();
    if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            let folder_name = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            if folder_name.is_empty() {
                continue;
            }
            let (title, year, db_id) = parse_library_folder_name(&folder_name, "tvdbid");
            let season_count = fs::read_dir(&p)
                .map(|rd| {
                    rd.flatten()
                        .filter(|e| {
                            let ep = e.path();
                            ep.is_dir()
                                && ep
                                    .file_name()
                                    .and_then(|s| s.to_str())
                                    .map(|n| season_re.is_match(n.trim()))
                                    .unwrap_or(false)
                        })
                        .count()
                })
                .unwrap_or(0);

            let (video_count, subtitle_count) = count_media_recursive(&p);
            items.push(LocalLibraryItem {
                folder_name,
                folder_path: p.to_string_lossy().to_string(),
                title,
                year,
                db_id,
                file_count: video_count + subtitle_count,
                season_count,
                video_count,
                subtitle_count,
                modified_secs: dir_modified_secs(&p),
            });
        }
    }
    items.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    items
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UndoLog {
    pub timestamp: u64,
    pub moves: Vec<RenameOperation>,
    pub created_dirs: Vec<String>,
}

/// Scans the Movies root strictly in read-only mode to detect an existing movie folder
/// (exact name or any folder containing `[tmdbid-{id}]`).
pub fn scan_existing_movie_folder(
    movies_root: &str,
    expected_folder_name: &str,
    tmdb_id: i64,
) -> (bool, String) {
    let root = Path::new(movies_root.trim());
    let mut movie_folder = root.join(expected_folder_name);

    if movies_root.trim().is_empty() || !root.exists() {
        return (false, movie_folder.to_string_lossy().to_string());
    }

    let tag = format!("[tmdbid-{tmdb_id}]").to_lowercase();
    if !movie_folder.exists() {
        if let Ok(entries) = fs::read_dir(root) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    let n = p
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_lowercase();
                    if n.contains(&tag) {
                        movie_folder = p;
                        break;
                    }
                }
            }
        }
    }

    let exists = movie_folder.exists();
    (exists, movie_folder.to_string_lossy().to_string())
}

pub fn get_undo_preview() -> Option<UndoLog> {
    let path = undo_log_path();
    if !path.exists() {
        return None;
    }
    let contents = fs::read_to_string(&path).ok()?;
    serde_json::from_str(&contents).ok()
}

fn parse_episode_hint(filename: &str) -> (Option<i32>, Option<i32>) {
    let patterns = [
        Regex::new(r"(?i)S(\d{1,2})[\s._-]*E(\d{1,3})").ok(),
        Regex::new(r"(?i)(\d{1,2})x(\d{1,3})").ok(),
        Regex::new(r"(?i)Season\s*(\d{1,2})[\s._-]*Episode\s*(\d{1,3})").ok(),
    ];
    for re_opt in patterns.iter().flatten() {
        if let Some(caps) = re_opt.captures(filename) {
            let s = caps.get(1).and_then(|m| m.as_str().parse::<i32>().ok());
            let e = caps.get(2).and_then(|m| m.as_str().parse::<i32>().ok());
            return (s, e);
        }
    }
    (None, None)
}

pub fn collect_media_files_from_paths(paths: Vec<String>) -> Vec<LocalMediaFile> {
    let mut results = Vec::new();
    for p in paths {
        let path = PathBuf::from(&p);
        if path.is_dir() {
            if let Ok(entries) = fs::read_dir(&path) {
                for entry in entries.flatten() {
                    let ep = entry.path();
                    if ep.is_file() {
                        if let Some(item) = to_media_file(&ep) {
                            results.push(item);
                        }
                    }
                }
            }
        } else if path.is_file() {
            if let Some(item) = to_media_file(&path) {
                results.push(item);
            }
        }
    }
    results.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    results
}

fn to_media_file(path: &Path) -> Option<LocalMediaFile> {
    let full = path.to_string_lossy().to_string();
    let name = path.file_name()?.to_string_lossy().to_string();
    let ext = file_extension_lower(&full);
    let kind = if is_video_ext(&ext) {
        "video"
    } else if is_subtitle_ext(&ext) {
        "subtitle"
    } else {
        return None;
    };
    let (parsed_season, parsed_episode) = parse_episode_hint(&name);
    Some(LocalMediaFile {
        path: full,
        name,
        ext,
        kind: kind.to_string(),
        parsed_season,
        parsed_episode,
    })
}

/// Scans the TV Shows root strictly in read-only mode to detect existing show/season/Specials folders.
pub fn scan_existing_show_folders(
    shows_root: &str,
    expected_folder_name: &str,
    tvdb_id: i64,
) -> ExistingFoldersScan {
    let root = Path::new(shows_root.trim());
    let mut show_folder = root.join(expected_folder_name);

    if shows_root.trim().is_empty() || !root.exists() {
        return ExistingFoldersScan {
            show_folder_exists: false,
            show_folder_path: show_folder.to_string_lossy().to_string(),
            existing_seasons: vec![],
            specials_exists: false,
        };
    }

    // Also match an existing folder containing `[tvdbid-{id}]` if it already exists
    let tag = format!("[tvdbid-{tvdb_id}]").to_lowercase();
    if !show_folder.exists() {
        if let Ok(entries) = fs::read_dir(root) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    let n = p
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_lowercase();
                    if n.contains(&tag) {
                        show_folder = p;
                        break;
                    }
                }
            }
        }
    }

    if !show_folder.exists() {
        return ExistingFoldersScan {
            show_folder_exists: false,
            show_folder_path: show_folder.to_string_lossy().to_string(),
            existing_seasons: vec![],
            specials_exists: false,
        };
    }

    let season_re = Regex::new(r"(?i)^season\s+(\d{1,2})$").unwrap();
    let mut existing_seasons = Vec::new();
    let mut specials_exists = false;

    if let Ok(entries) = fs::read_dir(&show_folder) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            let name = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .trim();
            if name.eq_ignore_ascii_case("specials") {
                specials_exists = true;
            } else if let Some(caps) = season_re.captures(name) {
                if let Some(num) = caps.get(1).and_then(|m| m.as_str().parse::<i32>().ok()) {
                    if num == 0 {
                        specials_exists = true;
                    } else {
                        existing_seasons.push(num);
                    }
                }
            }
        }
    }

    existing_seasons.sort();
    existing_seasons.dedup();

    ExistingFoldersScan {
        show_folder_exists: true,
        show_folder_path: show_folder.to_string_lossy().to_string(),
        existing_seasons,
        specials_exists,
    }
}

pub fn check_conflicts(destinations: Vec<String>) -> Vec<String> {
    destinations
        .into_iter()
        .filter(|d| Path::new(d).exists())
        .collect()
}

fn ensure_dir_tracking(dir: &Path, created_dirs: &mut Vec<String>) -> Result<(), String> {
    let mut missing = Vec::new();
    let mut cur = dir;
    while !cur.exists() {
        missing.push(cur.to_path_buf());
        match cur.parent() {
            Some(p) => cur = p,
            None => break,
        }
    }
    missing.reverse();
    for m in missing {
        fs::create_dir(&m).map_err(|e| format!("Failed to create folder '{}': {e}", m.display()))?;
        created_dirs.push(m.to_string_lossy().to_string());
    }
    Ok(())
}

fn friendly_io_error(path: &Path, err: &std::io::Error) -> String {
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    // Windows ERROR_SHARING_VIOLATION (32) / ERROR_LOCK_VIOLATION (33) or Linux EBUSY (16)
    let is_locked = matches!(err.raw_os_error(), Some(32) | Some(33) | Some(16));
    if is_locked {
        format!(
            "Could not rename '{name}' — file is currently open in another app (like VLC or Jellyfin). Close it and try again."
        )
    } else if err.kind() == std::io::ErrorKind::PermissionDenied {
        format!(
            "Permission denied on '{name}' — check if the file is open in another app or read-only."
        )
    } else {
        format!("Failed to rename '{name}': {err}")
    }
}

fn move_file_safe(src: &Path, dst: &Path) -> Result<(), String> {
    match fs::rename(src, dst) {
        Ok(()) => return Ok(()),
        Err(e) => {
            // Never attempt copy+delete fallback on directories or locked/permission-denied files
            if src.is_dir()
                || matches!(e.raw_os_error(), Some(32) | Some(33) | Some(16))
                || e.kind() == std::io::ErrorKind::PermissionDenied
            {
                return Err(friendly_io_error(src, &e));
            }
        }
    }
    // Cross-drive move fallback (e.g., C:\Downloads -> E:\Movies and TV Shows)
    fs::copy(src, dst).map_err(|e| friendly_io_error(src, &e))?;
    fs::remove_file(src).map_err(|e| {
        let _ = fs::remove_file(dst);
        friendly_io_error(src, &e)
    })?;
    Ok(())
}

/// Scans an existing movie folder (read-only) and returns which official Jellyfin extras subfolders exist.
pub fn scan_existing_movie_extras(movie_folder_path: &str) -> Vec<String> {
    let dir = Path::new(movie_folder_path.trim());
    if movie_folder_path.trim().is_empty() || !dir.is_dir() {
        return vec![];
    }
    const EXTRAS: [&str; 8] = [
        "extras",
        "trailers",
        "behind the scenes",
        "deleted scenes",
        "featurettes",
        "interviews",
        "scenes",
        "shorts",
    ];
    let mut found = Vec::new();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            if let Some(name) = p.file_name().and_then(|s| s.to_str()) {
                let lower = name.trim().to_ascii_lowercase();
                if let Some(&canonical) = EXTRAS.iter().find(|&&e| e == lower) {
                    if !found.iter().any(|x| x == canonical) {
                        found.push(canonical.to_string());
                    }
                }
            }
        }
    }
    found
}

/// Safely renames an existing local library folder in-place (with Undo support and case-only support).
pub fn rename_folder_in_place(source_path: &str, new_folder_name: &str) -> Result<String, String> {
    let src = Path::new(source_path.trim());
    let clean_name = new_folder_name.trim();
    if clean_name.is_empty() || clean_name.contains('/') || clean_name.contains('\\') {
        return Err("Invalid destination folder name.".to_string());
    }
    if !src.exists() || !src.is_dir() {
        return Err("Source folder no longer exists on disk.".to_string());
    }
    let parent = src
        .parent()
        .ok_or_else(|| "Could not determine parent directory.".to_string())?;
    let dst = parent.join(clean_name);
    let src_str = src.to_string_lossy().to_string();
    let dst_str = dst.to_string_lossy().to_string();

    if src_str == dst_str {
        return Ok(dst_str);
    }

    let is_case_only = src_str.eq_ignore_ascii_case(&dst_str);
    if dst.exists() && !is_case_only {
        return Err(format!(
            "A folder named '{clean_name}' already exists in this library."
        ));
    }

    if is_case_only {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let tmp = parent.join(format!(".jellysort_dir_tmp_{stamp}"));
        fs::rename(src, &tmp).map_err(|e| friendly_io_error(src, &e))?;
        if let Err(e) = fs::rename(&tmp, &dst) {
            let _ = fs::rename(&tmp, src);
            return Err(friendly_io_error(src, &e));
        }
    } else {
        fs::rename(src, &dst).map_err(|e| friendly_io_error(src, &e))?;
    }

    // Record in Undo log so Undo Last can restore the original folder name cleanly
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let log = UndoLog {
        timestamp,
        moves: vec![RenameOperation {
            source: src_str,
            destination: dst_str.clone(),
        }],
        created_dirs: vec![],
    };
    if let Ok(json) = serde_json::to_string_pretty(&log) {
        let _ = fs::write(undo_log_path(), json);
    }

    Ok(dst_str)
}

pub fn execute_renames(
    operations: Vec<RenameOperation>,
    create_dirs: Vec<String>,
) -> Result<ExecuteRenameResult, String> {
    let mut created_dirs = Vec::new();
    let mut performed_moves = Vec::new();
    let mut errors = Vec::new();

    // First create any requested empty directories (e.g., checked Season XX / Specials folders)
    for d in create_dirs {
        let p = Path::new(&d);
        if !p.exists() {
            if let Err(e) = ensure_dir_tracking(p, &mut created_dirs) {
                errors.push(e);
            }
        }
    }

    // Collect lowercased sources in this batch so swaps (E01 <-> E02) and case-only renames work cleanly
    let batch_sources_lower: std::collections::HashSet<String> = operations
        .iter()
        .filter(|op| op.source != op.destination && Path::new(&op.source).exists())
        .map(|op| op.source.to_lowercase())
        .collect();

    // Filter valid operations and verify no REAL external conflict exists
    let mut valid_ops = Vec::new();
    let mut seen_dests_lower = std::collections::HashSet::new();
    for op in operations {
        let src = Path::new(&op.source);
        let dst = Path::new(&op.destination);

        if op.source == op.destination {
            continue;
        }
        if !src.exists() {
            errors.push(format!("Source missing: {}", op.source));
            continue;
        }
        let dst_lower = op.destination.to_lowercase();
        if !seen_dests_lower.insert(dst_lower.clone()) {
            errors.push(format!("Duplicate destination skipped: {}", op.destination));
            continue;
        }
        // Only a real conflict if destination exists AND isn't another source being renamed in this same batch
        if dst.exists() && !batch_sources_lower.contains(&dst_lower) {
            errors.push(format!("Conflict skipped (already exists): {}", op.destination));
            continue;
        }
        if let Some(parent) = dst.parent() {
            if !parent.exists() {
                if let Err(e) = ensure_dir_tracking(parent, &mut created_dirs) {
                    errors.push(e);
                    continue;
                }
            }
        }
        valid_ops.push(op);
    }

    // Phase 1: Move all valid sources to unique temporary sibling paths.
    // If any file is locked/fails to stage, roll back all staged files cleanly so nothing is half-swapped!
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let mut staged: Vec<(RenameOperation, PathBuf)> = Vec::new();
    let mut phase1_failed = false;
    for (idx, op) in valid_ops.into_iter().enumerate() {
        let src = Path::new(&op.source);
        let parent = src.parent().unwrap_or_else(|| Path::new("."));
        let tmp = parent.join(format!(".jellysort_tmp_{stamp}_{idx}"));
        match move_file_safe(src, &tmp) {
            Ok(()) => staged.push((op, tmp)),
            Err(e) => {
                errors.push(e);
                phase1_failed = true;
                break;
            }
        }
    }

    if phase1_failed {
        // Safely restore every staged temp file back to its original path
        for (op, tmp) in staged.into_iter().rev() {
            let _ = move_file_safe(&tmp, Path::new(&op.source));
        }
        return Ok(ExecuteRenameResult {
            moved_count: 0,
            created_dirs_count: created_dirs.len(),
            errors,
        });
    }

    // Phase 2: Move each staged temp file to its final destination
    for (op, tmp) in staged {
        let dst = Path::new(&op.destination);
        match move_file_safe(&tmp, dst) {
            Ok(()) => performed_moves.push(op),
            Err(e) => {
                // Roll back this single file if final move failed
                let _ = move_file_safe(&tmp, Path::new(&op.source));
                errors.push(e);
            }
        }
    }

    if !performed_moves.is_empty() || !created_dirs.is_empty() {
        let timestamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let log = UndoLog {
            timestamp,
            moves: performed_moves.clone(),
            created_dirs: created_dirs.clone(),
        };
        if let Ok(json) = serde_json::to_string_pretty(&log) {
            let _ = fs::write(undo_log_path(), json);
        }
    }

    Ok(ExecuteRenameResult {
        moved_count: performed_moves.len(),
        created_dirs_count: created_dirs.len(),
        errors,
    })
}

pub fn has_undo_available() -> bool {
    undo_log_path().exists()
}

pub fn undo_selected(
    selected_move_indices: Vec<usize>,
    selected_dir_indices: Vec<usize>,
) -> Result<ExecuteRenameResult, String> {
    let path = undo_log_path();
    if !path.exists() {
        return Err("Nothing to undo yet.".to_string());
    }
    let contents = fs::read_to_string(&path).map_err(|e| format!("Failed to read undo log: {e}"))?;
    let log: UndoLog = serde_json::from_str(&contents).map_err(|e| format!("Corrupt undo log: {e}"))?;

    let move_set: std::collections::HashSet<usize> = selected_move_indices.into_iter().collect();
    let dir_set: std::collections::HashSet<usize> = selected_dir_indices.into_iter().collect();

    let mut reverted = 0usize;
    let mut removed_dirs = 0usize;
    let mut errors = Vec::new();
    let mut remaining_moves = Vec::new();
    let mut remaining_dirs = Vec::new();

    // Reverse order for moves so chained renames undo safely
    let total_moves = log.moves.len();
    let mut kept_moves_rev = Vec::new();
    for (rev_i, op) in log.moves.into_iter().rev().enumerate() {
        let orig_idx = total_moves - 1 - rev_i;
        if !move_set.contains(&orig_idx) {
            kept_moves_rev.push(op);
            continue;
        }
        let current = Path::new(&op.destination);
        let original = Path::new(&op.source);
        if !current.exists() {
            errors.push(format!("File no longer at destination: {}", op.destination));
            continue;
        }
        if original.exists() {
            errors.push(format!("Cannot restore (original path exists): {}", op.source));
            kept_moves_rev.push(op);
            continue;
        }
        match move_file_safe(current, original) {
            Ok(()) => reverted += 1,
            Err(e) => {
                errors.push(e);
                kept_moves_rev.push(op);
            }
        }
    }
    kept_moves_rev.reverse();
    remaining_moves.extend(kept_moves_rev);

    let total_dirs = log.created_dirs.len();
    let mut kept_dirs_rev = Vec::new();
    for (rev_i, d) in log.created_dirs.into_iter().rev().enumerate() {
        let orig_idx = total_dirs - 1 - rev_i;
        if !dir_set.contains(&orig_idx) {
            kept_dirs_rev.push(d);
            continue;
        }
        let p = Path::new(&d);
        if p.exists() && p.is_dir() {
            if let Ok(mut entries) = fs::read_dir(p) {
                if entries.next().is_none() && fs::remove_dir(p).is_ok() {
                    removed_dirs += 1;
                } else {
                    errors.push(format!("Folder not empty, skipped: {d}"));
                    kept_dirs_rev.push(d);
                }
            }
        }
    }
    kept_dirs_rev.reverse();
    remaining_dirs.extend(kept_dirs_rev);

    if remaining_moves.is_empty() && remaining_dirs.is_empty() {
        let _ = fs::remove_file(&path);
    } else {
        let updated = UndoLog {
            timestamp: log.timestamp,
            moves: remaining_moves,
            created_dirs: remaining_dirs,
        };
        if let Ok(json) = serde_json::to_string_pretty(&updated) {
            let _ = fs::write(&path, json);
        }
    }

    Ok(ExecuteRenameResult {
        moved_count: reverted,
        created_dirs_count: removed_dirs,
        errors,
    })
}

pub fn undo_last_rename() -> Result<ExecuteRenameResult, String> {
    let path = undo_log_path();
    if !path.exists() {
        return Err("Nothing to undo yet.".to_string());
    }
    let contents = fs::read_to_string(&path).map_err(|e| format!("Failed to read undo log: {e}"))?;
    let log: UndoLog = serde_json::from_str(&contents).map_err(|e| format!("Corrupt undo log: {e}"))?;

    let mut reverted = 0usize;
    let mut removed_dirs = 0usize;
    let mut errors = Vec::new();

    for op in log.moves.into_iter().rev() {
        let current = Path::new(&op.destination);
        let original = Path::new(&op.source);
        if !current.exists() {
            errors.push(format!("File no longer at destination: {}", op.destination));
            continue;
        }
        if original.exists() {
            errors.push(format!("Cannot restore (original path exists): {}", op.source));
            continue;
        }
        match move_file_safe(current, original) {
            Ok(()) => reverted += 1,
            Err(e) => errors.push(e),
        }
    }

    // Remove newly created folders ONLY if they are now empty
    for d in log.created_dirs.into_iter().rev() {
        let p = Path::new(&d);
        if p.exists() && p.is_dir() {
            if let Ok(mut entries) = fs::read_dir(p) {
                if entries.next().is_none() && fs::remove_dir(p).is_ok() {
                    removed_dirs += 1;
                }
            }
        }
    }

    if errors.is_empty() {
        let _ = fs::remove_file(&path);
    }

    Ok(ExecuteRenameResult {
        moved_count: reverted,
        created_dirs_count: removed_dirs,
        errors,
    })
}
