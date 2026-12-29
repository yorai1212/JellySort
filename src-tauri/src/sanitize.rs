use std::path::Path;

/// Replaces Windows-forbidden filename characters with clean safe alternatives.
/// Forbidden on Windows: \ / : * ? " < > |
pub fn sanitize_windows_name(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let chars: Vec<char> = input.chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        match c {
            ':' => {
                // Convert "Title: Subtitle" -> "Title - Subtitle"
                let next_is_space = chars.get(i + 1).map(|n| *n == ' ').unwrap_or(false);
                if next_is_space {
                    out.push_str(" -");
                } else {
                    out.push_str(" - ");
                }
            }
            '\\' | '/' | '|' => out.push('-'),
            '*' | '?' | '"' | '<' | '>' => {}
            c if c.is_control() => {}
            _ => out.push(c),
        }
    }

    // Collapse repeated spaces and trim trailing dots/spaces (disallowed on Windows)
    let mut cleaned = String::with_capacity(out.len());
    let mut prev_space = false;
    for ch in out.chars() {
        if ch == ' ' {
            if !prev_space {
                cleaned.push(' ');
            }
            prev_space = true;
        } else {
            cleaned.push(ch);
            prev_space = false;
        }
    }

    cleaned.trim().trim_end_matches('.').trim().to_string()
}

pub fn file_extension_lower(path: &str) -> String {
    Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default()
}

pub fn is_video_ext(ext: &str) -> bool {
    matches!(
        ext,
        "mkv" | "mp4" | "avi" | "mov" | "wmv" | "m4v" | "ts" | "webm" | "flv"
    )
}

pub fn is_subtitle_ext(ext: &str) -> bool {
    ext == "srt"
}
