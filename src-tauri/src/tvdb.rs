//! TVDb API v4 client — STRICTLY for TV Shows ONLY.
//! Never used for Movies.

use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;

#[derive(Default)]
struct CachedToken {
    api_key: String,
    token: String,
}

static TVDB_TOKEN: Lazy<Mutex<CachedToken>> = Lazy::new(|| Mutex::new(CachedToken::default()));

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShowSearchResult {
    pub id: i64,
    pub name: String,
    pub year: String,
    pub poster_url: Option<String>,
    pub overview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TvdbEpisode {
    pub id: i64,
    pub season_number: i32,
    pub number: i32,
    pub name: String,
    pub aired: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TvdbSeasonInfo {
    pub season_number: i32,
    pub episode_count: usize,
    pub is_special: bool,
    pub episodes: Vec<TvdbEpisode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShowDetails {
    pub id: i64,
    pub name: String,
    pub year: String,
    pub poster_url: Option<String>,
    pub seasons: Vec<TvdbSeasonInfo>,
}

#[derive(Deserialize)]
struct TvdbLoginResponse {
    data: TvdbLoginData,
}

#[derive(Deserialize)]
struct TvdbLoginData {
    token: String,
}

#[derive(Deserialize)]
struct TvdbSearchResponse {
    data: Option<Vec<TvdbSearchItem>>,
}

#[derive(Deserialize)]
struct TvdbSearchItem {
    tvdb_id: Option<String>,
    id: Option<String>,
    name: Option<String>,
    year: Option<String>,
    first_air_time: Option<String>,
    image_url: Option<String>,
    overview: Option<String>,
}

#[derive(Deserialize)]
struct TvdbExtendedResponse {
    data: TvdbExtendedData,
}

#[derive(Deserialize)]
struct TvdbExtendedData {
    id: i64,
    name: Option<String>,
    year: Option<String>,
    first_aired: Option<String>,
    image: Option<String>,
    episodes: Option<Vec<TvdbEpisodeRaw>>,
}

#[derive(Deserialize)]
struct TvdbEpisodeRaw {
    id: i64,
    #[serde(rename = "seasonNumber")]
    season_number: Option<i32>,
    number: Option<i32>,
    name: Option<String>,
    aired: Option<String>,
}

async fn get_token(api_key: &str) -> Result<String, String> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err("TVDb API key is missing. Add it in Settings.".to_string());
    }

    {
        let cached = TVDB_TOKEN.lock().unwrap();
        if cached.api_key == key && !cached.token.is_empty() {
            return Ok(cached.token.clone());
        }
    }

    let client = reqwest::Client::new();
    let resp = client
        .post("https://api4.thetvdb.com/v4/login")
        .json(&serde_json::json!({ "apikey": key }))
        .send()
        .await
        .map_err(|e| format!("Network error logging into TVDb: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "TVDb login failed ({}). Check your TVDb API key in Settings.",
            resp.status()
        ));
    }

    let parsed: TvdbLoginResponse = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse TVDb login response: {e}"))?;

    let token = parsed.data.token;
    {
        let mut cached = TVDB_TOKEN.lock().unwrap();
        cached.api_key = key.to_string();
        cached.token = token.clone();
    }
    Ok(token)
}

fn clear_token() {
    let mut cached = TVDB_TOKEN.lock().unwrap();
    cached.token.clear();
}

pub async fn test_tvdb_key(api_key: &str) -> Result<bool, String> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err("Enter a TVDb v4 API key first.".to_string());
    }
    let client = reqwest::Client::new();
    let resp = client
        .post("https://api4.thetvdb.com/v4/login")
        .json(&serde_json::json!({ "apikey": key }))
        .send()
        .await
        .map_err(|e| format!("Network error contacting TVDb: {e}"))?;
    if resp.status().is_success() {
        Ok(true)
    } else {
        Err(format!("Invalid TVDb key (HTTP {}).", resp.status().as_u16()))
    }
}

pub async fn get_show_posters(api_key: &str, show_id: i64) -> Result<Vec<String>, String> {
    let mut token = get_token(api_key).await?;
    let client = reqwest::Client::new();
    let url = format!("https://api4.thetvdb.com/v4/series/{show_id}/artworks");
    // type=2 is official Series Posters in TVDb v4
    let mut resp = client
        .get(&url)
        .bearer_auth(&token)
        .query(&[("type", "2")])
        .send()
        .await
        .map_err(|e| format!("Network error fetching TVDb posters: {e}"))?;

    if resp.status().as_u16() == 401 {
        clear_token();
        token = get_token(api_key).await?;
        resp = client
            .get(&url)
            .bearer_auth(&token)
            .query(&[("type", "2")])
            .send()
            .await
            .map_err(|e| format!("Network error fetching TVDb posters: {e}"))?;
    }

    if !resp.status().is_success() {
        return Err(format!("TVDb artworks error ({}).", resp.status()));
    }

    #[derive(Deserialize)]
    struct ArtResp {
        data: Option<ArtData>,
    }
    #[derive(Deserialize)]
    struct ArtData {
        artworks: Option<Vec<ArtItem>>,
    }
    #[derive(Deserialize)]
    struct ArtItem {
        image: Option<String>,
        thumbnail: Option<String>,
        language: Option<String>,
        score: Option<f64>,
    }

    let parsed: ArtResp = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse TVDb artworks: {e}"))?;

    let mut items = parsed
        .data
        .and_then(|d| d.artworks)
        .unwrap_or_default();

    // Prefer English & textless high-scored posters first
    items.sort_by(|a, b| {
        let rank = |lang: Option<&str>| match lang {
            Some("eng") => 0,
            None | Some("") => 1,
            _ => 2,
        };
        rank(a.language.as_deref())
            .cmp(&rank(b.language.as_deref()))
            .then_with(|| {
                b.score
                    .unwrap_or(0.0)
                    .partial_cmp(&a.score.unwrap_or(0.0))
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    });

    let mut urls = Vec::new();
    for item in items.into_iter().take(30) {
        if let Some(u) = item.image.or(item.thumbnail) {
            if !u.is_empty() && !urls.contains(&u) {
                urls.push(u);
            }
        }
    }
    Ok(urls)
}

fn parse_tvdb_id(query: &str) -> Option<i64> {
    let trimmed = query.trim().trim_matches(|c| c == '[' || c == ']');
    let lower = trimmed.to_ascii_lowercase();
    let num_part = lower
        .strip_prefix("tvdbid-")
        .or_else(|| lower.strip_prefix("tvdb-"))
        .unwrap_or(trimmed);
    if !num_part.is_empty() && num_part.chars().all(|c| c.is_ascii_digit()) {
        num_part.parse::<i64>().ok()
    } else {
        None
    }
}

pub async fn search_shows(api_key: &str, query: &str) -> Result<Vec<ShowSearchResult>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(vec![]);
    }

    let mut token = get_token(api_key).await?;
    let client = reqwest::Client::new();
    let mut results = Vec::new();

    // If the user typed a TVDb ID (e.g. "402910" or "tvdbid-402910"), look up that exact series first!
    if let Some(show_id) = parse_tvdb_id(q) {
        let id_url = format!("https://api4.thetvdb.com/v4/series/{show_id}");
        if let Ok(resp) = client.get(&id_url).bearer_auth(&token).send().await {
            if resp.status().is_success() {
                if let Ok(parsed) = resp.json::<TvdbExtendedResponse>().await {
                    let d = parsed.data;
                    let year = d
                        .year
                        .filter(|y| !y.is_empty())
                        .or_else(|| {
                            d.first_aired
                                .as_deref()
                                .and_then(|s| s.split('-').next().map(|y| y.to_string()))
                        })
                        .unwrap_or_default();
                    results.push(ShowSearchResult {
                        id: d.id,
                        name: d.name.unwrap_or_else(|| "Untitled".to_string()),
                        year,
                        poster_url: d.image,
                        overview: String::new(),
                    });
                }
            }
        }
    }

    let mut resp = client
        .get("https://api4.thetvdb.com/v4/search")
        .bearer_auth(&token)
        .query(&[("query", q), ("type", "series")])
        .send()
        .await
        .map_err(|e| format!("Network error searching TVDb: {e}"))?;

    if resp.status().as_u16() == 401 {
        clear_token();
        token = get_token(api_key).await?;
        resp = client
            .get("https://api4.thetvdb.com/v4/search")
            .bearer_auth(&token)
            .query(&[("query", q), ("type", "series")])
            .send()
            .await
            .map_err(|e| format!("Network error searching TVDb: {e}"))?;
    }

    if !resp.status().is_success() {
        if !results.is_empty() {
            return Ok(results);
        }
        return Err(format!("TVDb search failed ({}).", resp.status()));
    }

    let parsed: TvdbSearchResponse = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse TVDb search results: {e}"))?;

    for item in parsed.data.unwrap_or_default().into_iter().take(15) {
        let id_str = item
            .tvdb_id
            .or_else(|| {
                item.id
                    .map(|s| s.trim_start_matches("series-").to_string())
            })
            .unwrap_or_default();
        let Ok(id) = id_str.parse::<i64>() else {
            continue;
        };
        if results.iter().any(|existing| existing.id == id) {
            continue;
        }
        let year = item
            .year
            .filter(|y| !y.is_empty())
            .or_else(|| {
                item.first_air_time
                    .as_deref()
                    .and_then(|d| d.split('-').next().map(|s| s.to_string()))
            })
            .unwrap_or_default();
        results.push(ShowSearchResult {
            id,
            name: item.name.unwrap_or_else(|| "Untitled".to_string()),
            year,
            poster_url: item.image_url,
            overview: item.overview.unwrap_or_default(),
        });
    }

    Ok(results)
}

pub async fn get_show_details(api_key: &str, show_id: i64) -> Result<ShowDetails, String> {
    let mut token = get_token(api_key).await?;
    let client = reqwest::Client::new();
    let url = format!("https://api4.thetvdb.com/v4/series/{show_id}/extended");

    let mut resp = client
        .get(&url)
        .bearer_auth(&token)
        .query(&[("meta", "episodes"), ("short", "false")])
        .send()
        .await
        .map_err(|e| format!("Network error fetching TVDb show details: {e}"))?;

    if resp.status().as_u16() == 401 {
        clear_token();
        token = get_token(api_key).await?;
        resp = client
            .get(&url)
            .bearer_auth(&token)
            .query(&[("meta", "episodes"), ("short", "false")])
            .send()
            .await
            .map_err(|e| format!("Network error fetching TVDb show details: {e}"))?;
    }

    if !resp.status().is_success() {
        return Err(format!("TVDb details request failed ({}).", resp.status()));
    }

    let parsed: TvdbExtendedResponse = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse TVDb show details: {e}"))?;

    let d = parsed.data;
    let year = d
        .year
        .filter(|y| !y.is_empty())
        .or_else(|| {
            d.first_aired
                .as_deref()
                .and_then(|s| s.split('-').next().map(|y| y.to_string()))
        })
        .unwrap_or_default();

    use std::collections::BTreeMap;
    let mut season_map: BTreeMap<i32, Vec<TvdbEpisode>> = BTreeMap::new();

    for ep in d.episodes.unwrap_or_default() {
        let sn = ep.season_number.unwrap_or(0);
        let num = ep.number.unwrap_or(0);
        season_map.entry(sn).or_default().push(TvdbEpisode {
            id: ep.id,
            season_number: sn,
            number: num,
            name: ep.name.unwrap_or_else(|| format!("Episode {num:02}")),
            aired: ep.aired,
        });
    }

    let mut seasons: Vec<TvdbSeasonInfo> = season_map
        .into_iter()
        .map(|(sn, mut eps)| {
            eps.sort_by_key(|e| e.number);
            TvdbSeasonInfo {
                season_number: sn,
                episode_count: eps.len(),
                is_special: sn == 0,
                episodes: eps,
            }
        })
        .collect();

    // Put regular seasons (1, 2, 3...) first, Specials (0) cleanly separated in UI
    seasons.sort_by_key(|s| (if s.is_special { 1 } else { 0 }, s.season_number));

    Ok(ShowDetails {
        id: d.id,
        name: d.name.unwrap_or_else(|| "Untitled".to_string()),
        year,
        poster_url: d.image,
        seasons,
    })
}
