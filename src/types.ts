export interface AppConfig {
  tmdb_api_key: string;
  tvdb_api_key: string;
  movies_root: string;
  shows_root: string;
  subtitle_lang: string;
  pinned_langs: string[];
  include_default_tag: boolean;
  show_lang_menu: boolean;
  move_to_library: boolean;
  theme: "dark" | "light";
  window_width: number;
  window_height: number;
  show_episode_titles?: Record<string, boolean>;
  has_seen_welcome?: boolean;
  sidebar_collapsed?: boolean;
  mouse_back_enabled?: boolean;
}

export interface UpdateInfo {
  version: string;
  url: string;
}

export interface MovieSearchResult {
  id: number;
  title: string;
  year: string;
  poster_url: string | null;
  overview: string;
}

export interface ShowSearchResult {
  id: number;
  name: string;
  year: string;
  poster_url: string | null;
  overview: string;
}

export interface TvdbEpisode {
  id: number;
  season_number: number;
  number: number;
  name: string;
  aired: string | null;
}

export interface TvdbSeasonInfo {
  season_number: number;
  episode_count: number;
  is_special: boolean;
  episodes: TvdbEpisode[];
}

export interface ShowDetails {
  id: number;
  name: string;
  year: string;
  poster_url: string | null;
  seasons: TvdbSeasonInfo[];
}

export interface LocalMediaFile {
  path: string;
  name: string;
  ext: string;
  kind: "video" | "subtitle";
  parsed_season: number | null;
  parsed_episode: number | null;
}

export interface ExistingFoldersScan {
  show_folder_exists: boolean;
  show_folder_path: string;
  existing_seasons: number[];
  specials_exists: boolean;
}

export interface RenameOperation {
  source: string;
  destination: string;
}

export interface ExecuteRenameResult {
  moved_count: number;
  created_dirs_count: number;
  errors: string[];
}

export interface UndoLog {
  timestamp: number;
  moves: RenameOperation[];
  created_dirs: string[];
}

export interface LocalLibraryItem {
  folder_name: string;
  folder_path: string;
  title: string;
  year: string;
  db_id: number | null;
  file_count: number;
  season_count: number;
  video_count: number;
  subtitle_count: number;
  modified_secs: number;
}

export function sanitizeWindowsName(input: string): string {
  return input
    .replace(/:\s+/g, " - ")
    .replace(/:/g, " - ")
    .replace(/[\\/|]/g, "-")
    .replace(/[*?"<>]/g, "")
    .replace(/[\x00-\x1f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.+$/, "")
    .trim();
}

export function pad2(n: number): string {
  return String(Math.max(0, n)).padStart(2, "0");
}

export function joinPath(base: string, ...parts: string[]): string {
  const isPosix =
    base.startsWith("/") ||
    (!base.includes("\\") &&
      typeof navigator !== "undefined" &&
      navigator.userAgent.toLowerCase().includes("linux"));
  const sep = isPosix ? "/" : "\\";
  const cleanBase = base === "/" ? "/" : base.replace(/[\\/]+$/, "");
  const cleanParts = parts
    .map((p) => p.replace(/^[\\/]+|[\\/]+$/g, ""))
    .filter(Boolean);
  if (cleanBase === "/") {
    return "/" + cleanParts.join("/");
  }
  return [cleanBase, ...cleanParts].filter(Boolean).join(sep);
}

export function dirname(fullPath: string): string {
  const idx = Math.max(fullPath.lastIndexOf("\\"), fullPath.lastIndexOf("/"));
  return idx >= 0 ? fullPath.slice(0, idx) : fullPath;
}

/** Movie folder: `Minority Report (2002) [tmdbid-180]` */
export function formatMovieFolder(title: string, year: string, tmdbId: number): string {
  const clean = sanitizeWindowsName(title);
  const yearPart = year ? ` (${year})` : "";
  return `${clean}${yearPart} [tmdbid-${tmdbId}]`;
}

/** Movie video: `Se7en (1995).mkv` */
export function formatMovieVideo(title: string, year: string, ext: string): string {
  const clean = sanitizeWindowsName(title);
  const yearPart = year ? ` (${year})` : "";
  return `${clean}${yearPart}.${ext}`;
}

/** Movie SRT: `Se7en (1995).he.default.srt` (or without `.default` when toggled off) */
export function formatMovieSubtitle(
  title: string,
  year: string,
  lang: string,
  includeDefault: boolean,
  ext = "srt"
): string {
  const clean = sanitizeWindowsName(title);
  const yearPart = year ? ` (${year})` : "";
  const def = includeDefault ? ".default" : "";
  return `${clean}${yearPart}.${lang}${def}.${ext}`;
}

/** Show folder: `Abbott Elementary (2021) [tvdbid-402910]` */
export function formatShowFolder(name: string, year: string, tvdbId: number): string {
  const clean = sanitizeWindowsName(name);
  const yearPart = year ? ` (${year})` : "";
  return `${clean}${yearPart} [tvdbid-${tvdbId}]`;
}

/** Season folder: `Season 01`, `Season 02`, ... or `Specials` */
export function formatSeasonFolder(seasonNumber: number): string {
  if (seasonNumber === 0) return "Specials";
  return `Season ${pad2(seasonNumber)}`;
}

/** Episode video: `The Expanse S04E01.mkv` or multi-episode `The Expanse S04E01-E02.mkv` */
export function formatEpisodeVideo(
  showName: string,
  season: number,
  episode: number,
  ext: string,
  isTwoPart = false
): string {
  const clean = sanitizeWindowsName(showName);
  const epPart = isTwoPart
    ? `S${pad2(season)}E${pad2(episode)}-E${pad2(episode + 1)}`
    : `S${pad2(season)}E${pad2(episode)}`;
  return `${clean} ${epPart}.${ext}`;
}

/** Episode SRT: `The Expanse S04E01.he.default.srt` or `The Expanse S04E01-E02.he.default.srt` */
export function formatEpisodeSubtitle(
  showName: string,
  season: number,
  episode: number,
  lang: string,
  includeDefault: boolean,
  ext = "srt",
  isTwoPart = false
): string {
  const clean = sanitizeWindowsName(showName);
  const def = includeDefault ? ".default" : "";
  const epPart = isTwoPart
    ? `S${pad2(season)}E${pad2(episode)}-E${pad2(episode + 1)}`
    : `S${pad2(season)}E${pad2(episode)}`;
  return `${clean} ${epPart}.${lang}${def}.${ext}`;
}
