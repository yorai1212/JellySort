//! TMDb API client — STRICTLY for Movies ONLY.
//! Never used for TV Shows.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MovieSearchResult {
    pub id: i64,
    pub title: String,
    pub year: String,
    pub poster_url: Option<String>,
    pub overview: String,
}

#[derive(Deserialize)]
struct TmdbSearchResponse {
    results: Vec<TmdbMovieItem>,
}

#[derive(Deserialize)]
struct TmdbMovieItem {
    id: i64,
    title: Option<String>,
    release_date: Option<String>,
    poster_path: Option<String>,
    overview: Option<String>,
}

fn is_bearer_token(key: &str) -> bool {
    key.len() > 45 && key.contains('.')
}

pub async fn test_tmdb_key(api_key: &str) -> Result<bool, String> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err("Enter a TMDb API key first.".to_string());
    }
    let client = reqwest::Client::new();
    let url = "https://api.themoviedb.org/3/configuration";
    let req = if is_bearer_token(key) {
        client.get(url).bearer_auth(key)
    } else {
        client.get(url).query(&[("api_key", key)])
    };
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Network error contacting TMDb: {e}"))?;
    if resp.status().is_success() {
        Ok(true)
    } else {
        Err(format!("Invalid TMDb key (HTTP {}).", resp.status().as_u16()))
    }
}

pub async fn get_movie_posters(api_key: &str, movie_id: i64) -> Result<Vec<String>, String> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err("TMDb API key is missing. Add it in Settings.".to_string());
    }
    let client = reqwest::Client::new();
    let url = format!("https://api.themoviedb.org/3/movie/{movie_id}/images");
    let req = if is_bearer_token(key) {
        client.get(&url).bearer_auth(key)
    } else {
        client.get(&url).query(&[("api_key", key)])
    };
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Network error fetching posters: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("TMDb images error ({}).", resp.status()));
    }
    #[derive(Deserialize)]
    struct ImagesResp {
        posters: Option<Vec<PosterItem>>,
    }
    #[derive(Deserialize)]
    struct PosterItem {
        file_path: String,
        iso_639_1: Option<String>,
    }
    let parsed: ImagesResp = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse TMDb images: {e}"))?;
    let mut list = parsed.posters.unwrap_or_default();
    // Prefer English & textless posters first
    list.sort_by_key(|p| match p.iso_639_1.as_deref() {
        Some("en") => 0,
        None => 1,
        _ => 2,
    });
    Ok(list
        .into_iter()
        .take(30)
        .map(|p| format!("https://image.tmdb.org/t/p/w342{}", p.file_path))
        .collect())
}

pub async fn get_movie_poster(api_key: &str, movie_id: i64) -> Result<Option<String>, String> {
    let key = api_key.trim();
    if key.is_empty() {
        return Ok(None);
    }
    let client = reqwest::Client::new();
    let url = format!("https://api.themoviedb.org/3/movie/{movie_id}");
    let is_bearer = key.len() > 45 && key.contains('.');
    let req = if is_bearer {
        client.get(&url).bearer_auth(key)
    } else {
        client.get(&url).query(&[("api_key", key)])
    };
    let resp = req.send().await.map_err(|e| format!("Network error contacting TMDb: {e}"))?;
    if !resp.status().is_success() {
        return Ok(None);
    }
    #[derive(Deserialize)]
    struct MovieDetail {
        poster_path: Option<String>,
    }
    let d: MovieDetail = resp.json().await.map_err(|e| format!("Failed to parse TMDb movie: {e}"))?;
    Ok(d.poster_path.map(|p| format!("https://image.tmdb.org/t/p/w185{p}")))
}

fn parse_tmdb_id(query: &str) -> Option<i64> {
    let trimmed = query.trim().trim_matches(|c| c == '[' || c == ']');
    let lower = trimmed.to_ascii_lowercase();
    let num_part = lower
        .strip_prefix("tmdbid-")
        .or_else(|| lower.strip_prefix("tmdb-"))
        .unwrap_or(trimmed);
    if !num_part.is_empty() && num_part.chars().all(|c| c.is_ascii_digit()) {
        num_part.parse::<i64>().ok()
    } else {
        None
    }
}

pub async fn search_movies(api_key: &str, query: &str) -> Result<Vec<MovieSearchResult>, String> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err("TMDb API key is missing. Add it in Settings.".to_string());
    }
    let q = query.trim();
    if q.is_empty() {
        return Ok(vec![]);
    }

    let client = reqwest::Client::new();
    let is_bearer = is_bearer_token(key);
    let mut results: Vec<MovieSearchResult> = Vec::new();

    // If the user typed a TMDb ID (e.g. "180" or "tmdbid-180"), look up that exact movie first!
    if let Some(movie_id) = parse_tmdb_id(q) {
        let id_url = format!("https://api.themoviedb.org/3/movie/{movie_id}");
        let id_req = if is_bearer {
            client.get(&id_url).bearer_auth(key).query(&[("language", "en-US")])
        } else {
            client
                .get(&id_url)
                .query(&[("api_key", key), ("language", "en-US")])
        };
        if let Ok(resp) = id_req.send().await {
            if resp.status().is_success() {
                if let Ok(m) = resp.json::<TmdbMovieItem>().await {
                    let year = m
                        .release_date
                        .as_deref()
                        .and_then(|d| d.split('-').next())
                        .unwrap_or("")
                        .to_string();
                    let poster_url = m
                        .poster_path
                        .map(|p| format!("https://image.tmdb.org/t/p/w185{p}"));
                    results.push(MovieSearchResult {
                        id: m.id,
                        title: m.title.unwrap_or_else(|| "Untitled".to_string()),
                        year,
                        poster_url,
                        overview: m.overview.unwrap_or_default(),
                    });
                }
            }
        }
    }

    let req = if is_bearer {
        client
            .get("https://api.themoviedb.org/3/search/movie")
            .bearer_auth(key)
            .query(&[("query", q), ("include_adult", "false"), ("language", "en-US")])
    } else {
        client
            .get("https://api.themoviedb.org/3/search/movie")
            .query(&[
                ("api_key", key),
                ("query", q),
                ("include_adult", "false"),
                ("language", "en-US"),
            ])
    };

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Network error contacting TMDb: {e}"))?;

    if !resp.status().is_success() {
        if !results.is_empty() {
            return Ok(results);
        }
        return Err(format!(
            "TMDb API returned error {}. Check your TMDb API key in Settings.",
            resp.status()
        ));
    }

    let parsed: TmdbSearchResponse = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse TMDb response: {e}"))?;

    for m in parsed.results.into_iter().take(15) {
        if results.iter().any(|existing| existing.id == m.id) {
            continue;
        }
        let year = m
            .release_date
            .as_deref()
            .and_then(|d| d.split('-').next())
            .unwrap_or("")
            .to_string();
        let poster_url = m
            .poster_path
            .map(|p| format!("https://image.tmdb.org/t/p/w185{p}"));
        results.push(MovieSearchResult {
            id: m.id,
            title: m.title.unwrap_or_else(|| "Untitled".to_string()),
            year,
            poster_url,
            overview: m.overview.unwrap_or_default(),
        });
    }

    Ok(results)
}
