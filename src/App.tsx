import React, { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Search,
  GripVertical,
  Film,
  Subtitles,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  Loader2,
  Check,
  FolderPlus,
  Eye,
  EyeOff,
  RefreshCw,
  ArrowLeft,
  Tv,
  FolderOpen,
  ImageDown,
  ExternalLink,
  X,
  ArrowUpDown,
} from "lucide-react";
import { Sidebar } from "./components/Sidebar";
import { LanguageDropdown } from "./components/LanguageDropdown";
import { SettingsModal } from "./components/SettingsModal";
import { SpecialsModal } from "./components/SpecialsModal";
import { UndoPreviewModal } from "./components/UndoPreviewModal";
import { ContextMenu } from "./components/ContextMenu";
import { ScrollExpandBar } from "./components/ScrollExpandBar";
import { WelcomeModal } from "./components/WelcomeModal";
import {
  AppConfig,
  ExecuteRenameResult,
  ExistingFoldersScan,
  LocalLibraryItem,
  LocalMediaFile,
  MovieSearchResult,
  RenameOperation,
  ShowDetails,
  ShowSearchResult,
  UndoLog,
  dirname,
  formatEpisodeSubtitle,
  formatEpisodeVideo,
  formatMovieFolder,
  formatMovieSubtitle,
  formatMovieVideo,
  formatSeasonFolder,
  formatShowFolder,
  joinPath,
  pad2,
} from "./types";

const DEFAULT_CONFIG: AppConfig = {
  tmdb_api_key: "",
  tvdb_api_key: "",
  movies_root: "",
  shows_root: "",
  subtitle_lang: "en",
  pinned_langs: ["en"],
  include_default_tag: true,
  show_lang_menu: true,
  move_to_library: false,
  theme: "dark",
  window_width: 1220,
  window_height: 780,
};

interface PreviewRow {
  id: string;
  source: LocalMediaFile;
  destination: string;
  displayNewName: string;
  episodeTitle?: string;
  episodeKey?: string;
  episodeTitleBlurred?: boolean;
  isTwoPart?: boolean;
  alreadyReady?: boolean;
  hasConflict: boolean;
  excluded: boolean;
  multiSrtKey?: string;
}

type LibrarySortMode = "az" | "year" | "recent" | "missing_subs";

interface ToastItem {
  id: number;
  type: "ok" | "err";
  text: string;
  secondsLeft: number;
  fading: boolean;
}

/** Highlights the subtitle language code (e.g. `.he.` or `.en.`) in a distinct color, NOT bold. */
function renderSubtitleWithLangHighlight(filename: string, isSubtitle: boolean, highlightLang?: string) {
  if (!isSubtitle || filename.startsWith("—")) {
    return filename;
  }
  const match = highlightLang
    ? filename.match(new RegExp(`(\\.${highlightLang})(?=\\.|$)`, "i"))
    : filename.match(/(\.[a-z]{2})(?=\.(?:default|srt)\b|\.srt$)/i);
  if (!match || match.index === undefined) {
    return filename;
  }
  const before = filename.slice(0, match.index);
  const langDot = match[0]; // e.g. ".he"
  const after = filename.slice(match.index + langDot.length);
  return (
    <>
      {before}
      <span className="text-amber-300 font-normal">{langDot}</span>
      {after}
    </>
  );
}

export function App() {
  // Always opens cleanly on "movies" tab (never remembers last tab)
  const [mode, setMode] = useState<"movies" | "shows">("movies");
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [dataDir, setDataDir] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [showWelcome, setShowWelcome] = useState(false);
  const [hasUndo, setHasUndo] = useState(false);
  const [undoBusy, setUndoBusy] = useState(false);
  const [undoPreview, setUndoPreview] = useState<UndoLog | null>(null);

  // Separate persistent tab state — switching between Movies & TV Shows preserves everything!
  // --- Movies state ---
  const [movieQuery, setMovieQuery] = useState("");
  const [movieSearching, setMovieSearching] = useState(false);
  const [movieSearchError, setMovieSearchError] = useState<string | null>(null);
  const [movieResults, setMovieResults] = useState<MovieSearchResult[]>([]);
  const [selectedMovie, setSelectedMovie] = useState<MovieSearchResult | null>(null);
  const [movieFolderExists, setMovieFolderExists] = useState(false);
  const [movieFolderPath, setMovieFolderPath] = useState("");
  const [movieVideos, setMovieVideos] = useState<LocalMediaFile[]>([]);
  const [movieSubs, setMovieSubs] = useState<LocalMediaFile[]>([]);
  const [selectedMovieSrt, setSelectedMovieSrt] = useState<string | null>(null);
  const [excludedMoviePaths, setExcludedMoviePaths] = useState<Set<string>>(new Set());

  // --- TV Shows state ---
  const [showQuery, setShowQuery] = useState("");
  const [showSearching, setShowSearching] = useState(false);
  const [showSearchError, setShowSearchError] = useState<string | null>(null);
  const [showResults, setShowResults] = useState<ShowSearchResult[]>([]);
  const [selectedShow, setSelectedShow] = useState<ShowDetails | null>(null);
  const [loadingShowDetails, setLoadingShowDetails] = useState(false);
  const [folderScan, setFolderScan] = useState<ExistingFoldersScan | null>(null);
  const [checkedSeasons, setCheckedSeasons] = useState<Set<number>>(new Set());
  const [includeSpecials, setIncludeSpecials] = useState(false);
  const [activeSeason, setActiveSeason] = useState<number>(1);
  const [showVideos, setShowVideos] = useState<LocalMediaFile[]>([]);
  const [showSubs, setShowSubs] = useState<LocalMediaFile[]>([]);
  const [chosenEpisodeSrt, setChosenEpisodeSrt] = useState<Record<number, string>>({});
  const [excludedShowPaths, setExcludedShowPaths] = useState<Set<string>>(new Set());
  // Episode offset (Start at E [1]) & 2-part multi-episode toggles
  const [videoStartEp, setVideoStartEp] = useState<number>(1);
  const [subStartEp, setSubStartEp] = useState<number>(1);
  const [twoPartPaths, setTwoPartPaths] = useState<Set<string>>(new Set());

  // Internal pointer-based drag-to-reorder state (with visible floating pill!)
  const [pointerDrag, setPointerDrag] = useState<{
    kind: "video" | "subtitle";
    fromIdx: number;
    overIdx: number;
    label: string;
    x: number;
    y: number;
  } | null>(null);
  const [refreshingPosters, setRefreshingPosters] = useState(false);

  // Local library auto-scan lists + poster cache + quick filters + 2-tick scroll progress
  const [libraryMovies, setLibraryMovies] = useState<LocalLibraryItem[]>([]);
  const [libraryShows, setLibraryShows] = useState<LocalLibraryItem[]>([]);
  const [posterCache, setPosterCache] = useState<Record<string, string>>({});
  const [movieLocalFilter, setMovieLocalFilter] = useState("");
  const [showLocalFilter, setShowLocalFilter] = useState("");
  const [movieSort, setMovieSort] = useState<LibrarySortMode>("az");
  const [showSort, setShowSort] = useState<LibrarySortMode>("az");
  const [scrollProg, setScrollProg] = useState<{
    movies: number;
    unmatchedMovies: number;
    shows: number;
    unmatchedShows: number;
  }>({ movies: 0, unmatchedMovies: 0, shows: 0, unmatchedShows: 0 });
  const scrollDecayTimers = useRef<Record<string, number>>({});

  const bumpScrollProgress = (
    key: "movies" | "unmatchedMovies" | "shows" | "unmatchedShows",
    expanded: boolean,
    disabled: boolean,
    deltaY: number,
    onToggle: () => void
  ) => {
    if (disabled) return;
    const wantsOpen = !expanded && deltaY > 0;
    const wantsClose = expanded && deltaY < 0;
    if (!wantsOpen && !wantsClose) return;

    if (scrollDecayTimers.current[key]) {
      window.clearTimeout(scrollDecayTimers.current[key]);
    }
    setScrollProg((prev) => {
      // Single scroll tick triggers expand/collapse cleanly!
      if (prev[key] < 100) {
        onToggle();
        return { ...prev, [key]: 0 };
      }
      return prev;
    });
  };

  const cachePoster = (key: string, url: string | null) => {
    if (!url) return;
    setPosterCache((prev) => (prev[key] === url ? prev : { ...prev, [key]: url }));
    invoke("cmd_save_cached_poster", { key, url }).catch(() => {});
  };

  const openInExplorer = async (path: string) => {
    if (!path) return;
    try {
      await invoke("cmd_open_in_explorer", { path });
    } catch (e) {
      showToast("err", String(e));
    }
  };

  // Conflict check, execution, modals, toast
  const [conflicts, setConflicts] = useState<Set<string>>(new Set());
  const [executing, setExecuting] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [scanningFiles, setScanningFiles] = useState(false);
  const [showSpecialsModal, setShowSpecialsModal] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdCounter = useRef(0);
  // Session-only per-episode unblur state (never persisted to disk!)
  const [revealedEpisodes, setRevealedEpisodes] = useState<Set<string>>(new Set());
  // High-res poster lightbox modal
  const [enlargedPoster, setEnlargedPoster] = useState<{ url: string; alt: string } | null>(null);
  const [expandMovies, setExpandMovies] = useState(false);
  const [expandUnmatchedMovies, setExpandUnmatchedMovies] = useState(false);
  const [expandShows, setExpandShows] = useState(false);
  const [expandUnmatchedShows, setExpandUnmatchedShows] = useState(false);

  const isDark = true;
  const videoFiles = mode === "movies" ? movieVideos : showVideos;
  const subtitleFiles = mode === "movies" ? movieSubs : showSubs;
  const query = mode === "movies" ? movieQuery : showQuery;
  const searching = mode === "movies" ? movieSearching : showSearching;
  const searchError = mode === "movies" ? movieSearchError : showSearchError;

  const openExternalUrl = async (url: string) => {
    try {
      await invoke("cmd_open_external_url", { url });
    } catch (e) {
      showToast("err", String(e));
    }
  };

  const getHighResPosterUrl = (url: string): string => {
    // TMDb returns `/t/p/w185/...` — swap to `/t/p/original/...` for crisp full-res lightbox!
    if (url.includes("image.tmdb.org/t/p/")) {
      return url.replace(/\/t\/p\/[^/]+\//, "/t/p/original/");
    }
    // TVDb thumbnails end in `_t.jpg` — strip it to get the full-size version of the SAME poster
    if (url.includes("thetvdb.com")) {
      return url.replace(/_t(\.[a-z]+)$/i, "$1");
    }
    return url;
  };

  const showToast = (type: "ok" | "err", text: string, seconds = 20) => {
    const id = ++toastIdCounter.current;
    setToasts((prev) => [...prev, { id, type, text, secondsLeft: seconds, fading: false }]);
  };

  const dismissToastImmediate = (id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  // Single 1-second tick updates all stacked toast timers; at 0s a toast starts its 1.5s fade-out
  const hasActiveToasts = toasts.some((t) => !t.fading);
  useEffect(() => {
    if (!hasActiveToasts) return;
    const interval = window.setInterval(() => {
      setToasts((prev) =>
        prev.map((t) => {
          if (t.fading) return t;
          if (t.secondsLeft <= 1) return { ...t, secondsLeft: 0, fading: true };
          return { ...t, secondsLeft: t.secondsLeft - 1 };
        })
      );
    }, 1000);
    return () => window.clearInterval(interval);
  }, [hasActiveToasts]);

  // Remove each fading toast exactly 1.5s after its fade starts
  const scheduledToastRemovals = useRef<Set<number>>(new Set());
  useEffect(() => {
    toasts.forEach((t) => {
      if (t.fading && !scheduledToastRemovals.current.has(t.id)) {
        scheduledToastRemovals.current.add(t.id);
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((x) => x.id !== t.id));
          scheduledToastRemovals.current.delete(t.id);
        }, 1500);
      }
    });
  }, [toasts]);

  // Silently fetch & cache posters for any matched movies/shows (or force-refresh active section only)
  const syncPosters = async (
    cfg: AppConfig,
    movies: LocalLibraryItem[],
    shows: LocalLibraryItem[],
    existingCache: Record<string, string>,
    force = false,
    scope: "all" | "movies" | "shows" = "all"
  ) => {
    const matchedMovies = scope === "shows" ? [] : movies.filter((m) => m.year && m.db_id);
    const matchedShows = scope === "movies" ? [] : shows.filter((s) => s.year && s.db_id);
    let updated = 0;

    if (force) setRefreshingPosters(true);
    try {
      if (cfg.tmdb_api_key.trim()) {
        for (const m of matchedMovies) {
          const key = `movie-${m.db_id}`;
          if (!force && existingCache[key]) continue;
          try {
            const url = await invoke<string | null>("cmd_fetch_movie_poster", {
              movieId: m.db_id,
            });
            if (url) {
              cachePoster(key, url);
              updated++;
            }
          } catch {
            // keep going on individual errors
          }
        }
      }
      if (cfg.tvdb_api_key.trim()) {
        for (const s of matchedShows) {
          const key = `show-${s.db_id}`;
          if (!force && existingCache[key]) continue;
          try {
            const details = await invoke<ShowDetails>("cmd_get_show_details", {
              showId: s.db_id,
            });
            if (details.poster_url) {
              cachePoster(key, details.poster_url);
              updated++;
            }
          } catch {
            // keep going on individual errors
          }
        }
      }
      if (force) {
        const label =
          scope === "movies" ? "movie" : scope === "shows" ? "TV show" : "cached";
        showToast("ok", `Updated ${updated} ${label} poster(s).`, 5);
      }
    } finally {
      if (force) setRefreshingPosters(false);
    }
  };

  const refreshLibraryLists = async (cfg: AppConfig, cacheOverride?: Record<string, string>) => {
    try {
      const [mList, sList] = await Promise.all([
        cfg.movies_root.trim()
          ? invoke<LocalLibraryItem[]>("cmd_list_library_movies", { moviesRoot: cfg.movies_root })
          : Promise.resolve([]),
        cfg.shows_root.trim()
          ? invoke<LocalLibraryItem[]>("cmd_list_library_shows", { showsRoot: cfg.shows_root })
          : Promise.resolve([]),
      ]);
      setLibraryMovies(mList);
      setLibraryShows(sList);
      syncPosters(cfg, mList, sList, cacheOverride ?? posterCache, false);
    } catch {
      // ignore read errors on empty/unmounted roots
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const [cfg, dir, undo, cachedPosters] = await Promise.all([
          invoke<AppConfig>("cmd_load_config"),
          invoke<string>("cmd_get_data_dir"),
          invoke<boolean>("cmd_has_undo"),
          invoke<Record<string, string>>("cmd_list_cached_posters"),
        ]);
        const merged = { ...DEFAULT_CONFIG, ...cfg };
        const cacheMap = cachedPosters || {};
        setConfig(merged);
        setDataDir(dir);
        setHasUndo(undo);
        setPosterCache(cacheMap);
        if (!merged.has_seen_welcome) {
          setShowWelcome(true);
        }
        refreshLibraryLists(merged, cacheMap);
      } catch (e) {
        console.error(e);
      }
    })();
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.style.colorScheme = isDark ? "dark" : "light";
  }, [isDark]);

  const persistConfig = async (next: AppConfig) => {
    setConfig(next);
    try {
      await invoke("cmd_save_config", { cfg: next });
      if (next.movies_root !== config.movies_root || next.shows_root !== config.shows_root) {
        refreshLibraryLists(next);
      }
    } catch (e) {
      showToast("err", `Failed to save settings: ${e}`);
    }
  };

  const movieSearchSeq = useRef(0);
  const showSearchSeq = useRef(0);

  // Strictly separated search: Movies -> TMDb ONLY, TV Shows -> TVDb ONLY
  const runMovieSearch = async (rawQuery: string, force = false) => {
    const seq = ++movieSearchSeq.current;
    const q = rawQuery.trim();
    if (!q || (!force && q.length < 2)) {
      setMovieResults([]);
      setMovieSearchError(null);
      setMovieSearching(false);
      return;
    }
    if (!config.tmdb_api_key.trim()) return;
    setMovieSearching(true);
    setMovieSearchError(null);
    try {
      const res = await invoke<MovieSearchResult[]>("cmd_search_movies", { query: q });
      if (seq === movieSearchSeq.current) {
        setMovieResults(res);
      }
    } catch (err) {
      if (seq === movieSearchSeq.current) {
        setMovieSearchError(String(err));
      }
    } finally {
      if (seq === movieSearchSeq.current) {
        setMovieSearching(false);
      }
    }
  };

  const runShowSearch = async (rawQuery: string, force = false) => {
    const seq = ++showSearchSeq.current;
    const q = rawQuery.trim();
    if (!q || (!force && q.length < 2)) {
      setShowResults([]);
      setShowSearchError(null);
      setShowSearching(false);
      return;
    }
    if (!config.tvdb_api_key.trim()) return;
    setShowSearching(true);
    setShowSearchError(null);
    try {
      const res = await invoke<ShowSearchResult[]>("cmd_search_shows", { query: q });
      if (seq === showSearchSeq.current) {
        setShowResults(res);
      }
    } catch (err) {
      if (seq === showSearchSeq.current) {
        setShowSearchError(String(err));
      }
    } finally {
      if (seq === showSearchSeq.current) {
        setShowSearching(false);
      }
    }
  };

  // Debounced live search-as-you-type for Movies
  useEffect(() => {
    const q = movieQuery.trim();
    if (q.length < 2) {
      movieSearchSeq.current++;
      setMovieResults([]);
      setMovieSearchError(null);
      setMovieSearching(false);
      return;
    }
    if (selectedMovie && q === selectedMovie.title) return;
    const timer = setTimeout(() => runMovieSearch(q), 320);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movieQuery, config.tmdb_api_key]);

  // Debounced live search-as-you-type for TV Shows
  useEffect(() => {
    const q = showQuery.trim();
    if (q.length < 2) {
      showSearchSeq.current++;
      setShowResults([]);
      setShowSearchError(null);
      setShowSearching(false);
      return;
    }
    if (selectedShow && q === selectedShow.name) return;
    const timer = setTimeout(() => runShowSearch(q), 320);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showQuery, config.tvdb_api_key]);

  const handleSearchSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (mode === "movies") runMovieSearch(movieQuery, true);
    else runShowSearch(showQuery, true);
  };

  // Automatically scan a Movie's folder for existing files
  const scanMovieFolderAndFiles = async (
    movie: MovieSearchResult | null,
    root: string,
    preserveExcluded?: Set<string>
  ) => {
    if (!movie || !root.trim()) {
      setMovieFolderExists(false);
      setMovieFolderPath("");
      setMovieVideos([]);
      setMovieSubs([]);
      return;
    }
    setScanningFiles(true);
    try {
      const expected = formatMovieFolder(movie.title, movie.year, movie.id);
      const [exists, path] = await invoke<[boolean, string]>("cmd_scan_movie_folder", {
        moviesRoot: root,
        folderName: expected,
        tmdbId: movie.id,
      });
      setMovieFolderExists(exists);
      setMovieFolderPath(path);
      if (exists) {
        const files = await invoke<LocalMediaFile[]>("cmd_list_media_files", { paths: [path] });
        const vids = files.filter((f) => f.kind === "video");
        const subs = files.filter((f) => f.kind === "subtitle");
        setMovieVideos(vids);
        setMovieSubs(subs);
        setSelectedMovieSrt(subs.length === 1 ? subs[0].path : null);
        if (preserveExcluded) {
          const valid = new Set(files.map((f) => f.path));
          setExcludedMoviePaths(new Set([...preserveExcluded].filter((p) => valid.has(p))));
        } else {
          setExcludedMoviePaths(new Set());
        }
      } else {
        setMovieVideos([]);
        setMovieSubs([]);
        setSelectedMovieSrt(null);
        setExcludedMoviePaths(new Set());
      }
    } catch {
      setMovieFolderExists(false);
      setMovieVideos([]);
      setMovieSubs([]);
    } finally {
      setScanningFiles(false);
    }
  };

  useEffect(() => {
    scanMovieFolderAndFiles(selectedMovie, config.movies_root);
  }, [selectedMovie, config.movies_root]);

  // Automatically scan active TV season / Specials folder for files
  const scanActiveSeasonFiles = async (
    scan: ExistingFoldersScan | null,
    seasonNum: number,
    preserveExcluded?: Set<string>
  ) => {
    if (!scan || !scan.show_folder_exists) {
      setShowVideos([]);
      setShowSubs([]);
      setChosenEpisodeSrt({});
      return;
    }
    const seasonExists =
      seasonNum === 0
        ? scan.specials_exists
        : scan.existing_seasons.includes(seasonNum);
    if (!seasonExists) {
      setShowVideos([]);
      setShowSubs([]);
      setChosenEpisodeSrt({});
      return;
    }
    const targetDir = joinPath(scan.show_folder_path, formatSeasonFolder(seasonNum));
    setScanningFiles(true);
    try {
      const files = await invoke<LocalMediaFile[]>("cmd_list_media_files", {
        paths: [targetDir],
      });
      setShowVideos(files.filter((f) => f.kind === "video"));
      setShowSubs(files.filter((f) => f.kind === "subtitle"));
      setChosenEpisodeSrt({});
      if (preserveExcluded) {
        const valid = new Set(files.map((f) => f.path));
        setExcludedShowPaths(new Set([...preserveExcluded].filter((p) => valid.has(p))));
      } else {
        setExcludedShowPaths(new Set());
      }
    } catch {
      setShowVideos([]);
      setShowSubs([]);
    } finally {
      setScanningFiles(false);
    }
  };

  const handleSelectMovie = (item: MovieSearchResult) => {
    setSelectedMovie(item);
    setMovieResults([]);
    cachePoster(`movie-${item.id}`, item.poster_url);
  };

  // Click an existing matched local Movie folder (has BOTH year & tmdbid) -> NEVER guesses!
  const handleOpenLocalMovie = async (item: LocalLibraryItem) => {
    if (!item.year || !item.db_id) return;
    let movieObj: MovieSearchResult = {
      id: item.db_id,
      title: item.title,
      year: item.year,
      poster_url: posterCache[`movie-${item.db_id}`] ?? null,
      overview: "",
    };
    if (config.tmdb_api_key.trim()) {
      try {
        const res = await invoke<MovieSearchResult[]>("cmd_search_movies", { query: item.title });
        const exact = res.find((r) => r.id === item.db_id);
        if (exact) {
          movieObj = exact;
          cachePoster(`movie-${exact.id}`, exact.poster_url);
        }
      } catch {
        // Use exact local metadata without guessing
      }
    }
    setSelectedMovie(movieObj);
    setMovieResults([]);
  };

  // Click an existing matched local TV Show folder (has BOTH year & tvdbid) -> NEVER guesses!
  const handleOpenLocalShow = async (item: LocalLibraryItem) => {
    if (!item.year || !item.db_id) return;
    if (!config.tvdb_api_key.trim()) {
      showToast("err", "Add your TVDb API key in Settings to load seasons for this show.");
      setShowSettings(true);
      return;
    }
    await handleSelectShow({
      id: item.db_id,
      name: item.title,
      year: item.year,
      poster_url: null,
      overview: "",
    });
  };

  const handleSelectShow = async (item: ShowSearchResult) => {
    setLoadingShowDetails(true);
    setShowSearchError(null);
    setShowResults([]);
    try {
      const details = await invoke<ShowDetails>("cmd_get_show_details", { showId: item.id });
      setSelectedShow(details);
      cachePoster(`show-${details.id}`, details.poster_url ?? item.poster_url);

      const folderName = formatShowFolder(details.name, details.year, details.id);
      const scan = await invoke<ExistingFoldersScan>("cmd_scan_show_folders", {
        showsRoot: config.shows_root,
        folderName,
        tvdbId: details.id,
      });
      setFolderScan(scan);
      setCheckedSeasons(new Set<number>(scan.existing_seasons));
      setIncludeSpecials(scan.specials_exists);

      // Prefer first existing season if available, else first regular season
      const firstExisting = scan.existing_seasons[0];
      const firstRegular = details.seasons.find((s) => !s.is_special)?.season_number ?? 1;
      const targetSeason = firstExisting ?? firstRegular;
      setActiveSeason(targetSeason);
      await scanActiveSeasonFiles(scan, targetSeason);
    } catch (err) {
      setShowSearchError(String(err));
    } finally {
      setLoadingShowDetails(false);
    }
  };

  const handleSelectSeasonTab = async (seasonNum: number) => {
    setActiveSeason(seasonNum);
    await scanActiveSeasonFiles(folderScan, seasonNum);
  };

  const handleCreateMovieFolder = async () => {
    if (!selectedMovie) return;
    if (!config.movies_root.trim()) {
      showToast("err", "Set your Movies folder in Settings first.");
      setShowSettings(true);
      return;
    }
    const folderName = formatMovieFolder(selectedMovie.title, selectedMovie.year, selectedMovie.id);
    const fullPath = joinPath(config.movies_root, folderName);
    setCreatingFolder(true);
    try {
      const res = await invoke<ExecuteRenameResult>("cmd_execute_renames", {
        operations: [],
        createDirs: [fullPath],
      });
      setHasUndo(await invoke<boolean>("cmd_has_undo"));
      if (res.errors.length > 0) {
        showToast("err", res.errors[0]);
      } else {
        showToast(
          "ok",
          res.created_dirs_count > 0
            ? `Created folder: ${folderName}`
            : `Folder already exists: ${folderName}`
        );
        await scanMovieFolderAndFiles(selectedMovie, config.movies_root);
        await refreshLibraryLists(config);
      }
    } catch (e) {
      showToast("err", String(e));
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleCreateShowFolder = async () => {
    if (!selectedShow) return;
    if (!config.shows_root.trim()) {
      showToast("err", "Set your TV Shows folder in Settings first.");
      setShowSettings(true);
      return;
    }
    const showFolder = formatShowFolder(selectedShow.name, selectedShow.year, selectedShow.id);
    const base = joinPath(config.shows_root, showFolder);
    const dirsToCreate: string[] = [base];
    checkedSeasons.forEach((sn) => dirsToCreate.push(joinPath(base, formatSeasonFolder(sn))));
    if (includeSpecials) dirsToCreate.push(joinPath(base, "Specials"));

    setCreatingFolder(true);
    try {
      const res = await invoke<ExecuteRenameResult>("cmd_execute_renames", {
        operations: [],
        createDirs: dirsToCreate,
      });
      setHasUndo(await invoke<boolean>("cmd_has_undo"));
      const scan = await invoke<ExistingFoldersScan>("cmd_scan_show_folders", {
        showsRoot: config.shows_root,
        folderName: showFolder,
        tvdbId: selectedShow.id,
      });
      setFolderScan(scan);
      await scanActiveSeasonFiles(scan, activeSeason);
      await refreshLibraryLists(config);
      if (res.errors.length > 0) {
        showToast("err", res.errors[0]);
      } else {
        showToast(
          "ok",
          res.created_dirs_count > 0
            ? `Created ${res.created_dirs_count} folder(s) for ${selectedShow.name}.`
            : `All selected folders already exist for ${selectedShow.name}.`
        );
      }
    } catch (e) {
      showToast("err", String(e));
    } finally {
      setCreatingFolder(false);
    }
  };

  const toggleFileSelection = (path: string) => {
    const updater = (prev: Set<string>) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    };
    if (mode === "movies") setExcludedMoviePaths(updater);
    else setExcludedShowPaths(updater);
  };

  const moveItem = (kind: "video" | "subtitle", from: number, to: number) => {
    if (from === to || from < 0 || to < 0) return;
    const reorder = (prev: LocalMediaFile[]) => {
      if (to >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    };
    if (mode === "movies") {
      if (kind === "video") setMovieVideos(reorder);
      else setMovieSubs(reorder);
    } else {
      if (kind === "video") setShowVideos(reorder);
      else setShowSubs(reorder);
    }
  };

  // Smart natural sort: sorts by detected season/episode numbers first, then natural numeric filename order
  const smartSortFiles = (kind: "video" | "subtitle") => {
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    const sorter = (prev: LocalMediaFile[]) =>
      [...prev].sort((a, b) => {
        const aHasEp = a.parsed_episode !== null;
        const bHasEp = b.parsed_episode !== null;
        if (aHasEp && bHasEp) {
          const sDiff = (a.parsed_season ?? 0) - (b.parsed_season ?? 0);
          if (sDiff !== 0) return sDiff;
          const eDiff = (a.parsed_episode ?? 0) - (b.parsed_episode ?? 0);
          if (eDiff !== 0) return eDiff;
        }
        return collator.compare(a.name, b.name);
      });
    if (mode === "movies") {
      if (kind === "video") setMovieVideos(sorter);
      else setMovieSubs(sorter);
    } else {
      if (kind === "video") setShowVideos(sorter);
      else setShowSubs(sorter);
    }
    showToast("ok", `Smart-sorted ${kind === "video" ? "video" : "subtitle"} files.`, 5);
  };

  const regularSeasons = useMemo(
    () => selectedShow?.seasons.filter((s) => !s.is_special) ?? [],
    [selectedShow]
  );
  const specialsSeason = useMemo(
    () => selectedShow?.seasons.find((s) => s.is_special) ?? null,
    [selectedShow]
  );

  // Build live preview rows — PURE in-place renaming inside the scanned library folder
  const previewRows = useMemo<PreviewRow[]>(() => {
    const rows: PreviewRow[] = [];

    if (mode === "movies" && selectedMovie) {
      movieVideos.forEach((v, i) => {
        const newName = formatMovieVideo(selectedMovie.title, selectedMovie.year, v.ext);
        const dest = joinPath(dirname(v.path), newName);
        const isExcluded = excludedMoviePaths.has(v.path) || i > 0;
        const alreadyReady = !isExcluded && v.path === dest;
        rows.push({
          id: `v-${v.path}`,
          source: v,
          destination: dest,
          displayNewName: isExcluded ? "— (unchecked)" : newName,
          alreadyReady,
          hasConflict: !isExcluded && v.path !== dest && conflicts.has(dest),
          excluded: isExcluded,
        });
      });

      const activeSrtPath = movieSubs.length === 1 ? movieSubs[0].path : selectedMovieSrt;
      movieSubs.forEach((s) => {
        const isChosen = activeSrtPath === s.path;
        const isExcluded = excludedMoviePaths.has(s.path) || !isChosen;
        const newName = formatMovieSubtitle(
          selectedMovie.title,
          selectedMovie.year,
          config.subtitle_lang,
          config.include_default_tag,
          s.ext
        );
        const dest = joinPath(dirname(s.path), newName);
        const alreadyReady = !isExcluded && s.path === dest;
        rows.push({
          id: `s-${s.path}`,
          source: s,
          destination: dest,
          displayNewName: isExcluded ? "— (untouched)" : newName,
          alreadyReady,
          hasConflict: !isExcluded && s.path !== dest && conflicts.has(dest),
          excluded: isExcluded,
          multiSrtKey: movieSubs.length > 1 ? "movie" : undefined,
        });
      });
    }

    if (mode === "shows" && selectedShow) {
      const multipleSrtsForSingleEp = showVideos.length === 1 && showSubs.length > 1;
      // Episode titles are HIDDEN (blurred) by default unless explicitly shown for this show
      const showTitlesForThisShow =
        (config.show_episode_titles ?? {})[String(selectedShow.id)] === true;
      const activeSeasonEpisodes =
        selectedShow.seasons.find((se) => se.season_number === activeSeason)?.episodes ?? [];

      let nextVidEp = Math.max(1, videoStartEp);
      showVideos.forEach((v) => {
        const epNum = nextVidEp;
        const isTwoPart = twoPartPaths.has(v.path);
        nextVidEp += isTwoPart ? 2 : 1;

        const ep1Title = activeSeasonEpisodes.find((e) => e.number === epNum)?.name;
        const ep2Title = isTwoPart
          ? activeSeasonEpisodes.find((e) => e.number === epNum + 1)?.name
          : undefined;
        const epTitle = ep1Title && ep2Title ? `${ep1Title} / ${ep2Title}` : ep1Title;
        const episodeKey = `${selectedShow.id}-${activeSeason}-${epNum}`;
        // Individually clicked episodes flip their own blur state (session only)
        const flipped = revealedEpisodes.has(episodeKey);
        const episodeTitleBlurred = showTitlesForThisShow ? flipped : !flipped;
        const newName = formatEpisodeVideo(selectedShow.name, activeSeason, epNum, v.ext, isTwoPart);
        const dest = joinPath(dirname(v.path), newName);
        const isExcluded = excludedShowPaths.has(v.path);
        const alreadyReady = !isExcluded && v.path === dest;
        rows.push({
          id: `v-${v.path}`,
          source: v,
          destination: dest,
          displayNewName: isExcluded ? "— (unchecked)" : newName,
          episodeTitle: isExcluded ? undefined : epTitle,
          episodeKey,
          episodeTitleBlurred,
          isTwoPart,
          alreadyReady,
          hasConflict: !isExcluded && v.path !== dest && conflicts.has(dest),
          excluded: isExcluded,
        });
      });

      // Subtitles map independently so they can be sorted & renamed on their own!
      if (multipleSrtsForSingleEp) {
        const picked = chosenEpisodeSrt[0] ?? null;
        const epNum = Math.max(1, subStartEp);
        showSubs.forEach((s) => {
          const isChosen = picked === s.path;
          const isTwoPart = twoPartPaths.has(s.path);
          const isSubExcluded = excludedShowPaths.has(s.path) || !isChosen;
          const subName = formatEpisodeSubtitle(
            selectedShow.name,
            activeSeason,
            epNum,
            config.subtitle_lang,
            config.include_default_tag,
            s.ext,
            isTwoPart
          );
          const subDest = joinPath(dirname(s.path), subName);
          const alreadyReady = !isSubExcluded && s.path === subDest;
          rows.push({
            id: `s-${s.path}`,
            source: s,
            destination: subDest,
            displayNewName: isSubExcluded ? "— (untouched)" : subName,
            isTwoPart,
            alreadyReady,
            hasConflict: !isSubExcluded && s.path !== subDest && conflicts.has(subDest),
            excluded: isSubExcluded,
            multiSrtKey: "ep-0",
          });
        });
      } else {
        let nextSubEp = Math.max(1, subStartEp);
        showSubs.forEach((s) => {
          const epNum = nextSubEp;
          const isTwoPart = twoPartPaths.has(s.path);
          nextSubEp += isTwoPart ? 2 : 1;

          const isSubExcluded = excludedShowPaths.has(s.path);
          const subName = formatEpisodeSubtitle(
            selectedShow.name,
            activeSeason,
            epNum,
            config.subtitle_lang,
            config.include_default_tag,
            s.ext,
            isTwoPart
          );
          const subDest = joinPath(dirname(s.path), subName);
          const alreadyReady = !isSubExcluded && s.path === subDest;
          rows.push({
            id: `s-${s.path}`,
            source: s,
            destination: subDest,
            displayNewName: isSubExcluded ? "— (unchecked)" : subName,
            isTwoPart,
            alreadyReady,
            hasConflict: !isSubExcluded && s.path !== subDest && conflicts.has(subDest),
            excluded: isSubExcluded,
          });
        });
      }
    }

    return rows;
  }, [
    mode,
    selectedMovie,
    selectedShow,
    activeSeason,
    movieVideos,
    movieSubs,
    selectedMovieSrt,
    excludedMoviePaths,
    showVideos,
    showSubs,
    chosenEpisodeSrt,
    excludedShowPaths,
    config.subtitle_lang,
    config.include_default_tag,
    config.show_episode_titles,
    revealedEpisodes,
    videoStartEp,
    subStartEp,
    twoPartPaths,
    conflicts,
  ]);

  // Reset episode offsets & 2-part flags when switching show or season
  useEffect(() => {
    setVideoStartEp(1);
    setSubStartEp(1);
    setTwoPartPaths(new Set());
  }, [selectedShow?.id, activeSeason]);

  const toggleTwoPart = (path: string) => {
    setTwoPartPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const setAllKindSelected = (kind: "video" | "subtitle" | "all", selectAll: boolean) => {
    if (mode === "movies") {
      if (selectAll) {
        setExcludedMoviePaths(new Set());
      } else {
        setExcludedMoviePaths(
          new Set([...movieVideos.map((f) => f.path), ...movieSubs.map((f) => f.path)])
        );
      }
      return;
    }
    const targetPaths =
      kind === "video"
        ? showVideos.map((f) => f.path)
        : kind === "subtitle"
        ? showSubs.map((f) => f.path)
        : [...showVideos.map((f) => f.path), ...showSubs.map((f) => f.path)];
    setExcludedShowPaths((prev) => {
      const next = new Set(prev);
      targetPaths.forEach((p) => {
        if (selectAll) next.delete(p);
        else next.add(p);
      });
      return next;
    });
  };

  // Forget individually revealed/hidden episode titles when switching show, season, or global toggle
  useEffect(() => {
    setRevealedEpisodes(new Set());
  }, [selectedShow?.id, activeSeason, config.show_episode_titles]);

  const toggleEpisodeReveal = (key: string) => {
    setRevealedEpisodes((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  useEffect(() => {
    // Exclude destinations that are also sources in this same batch (swaps & case-only renames!)
    const activeRows = previewRows.filter(
      (r) => !r.excluded && r.source.path !== r.destination
    );
    const activeSourcesLower = new Set(activeRows.map((r) => r.source.path.toLowerCase()));
    const dests = activeRows
      .map((r) => r.destination)
      .filter((d) => !activeSourcesLower.has(d.toLowerCase()));
    if (dests.length === 0) {
      setConflicts(new Set());
      return;
    }
    let cancelled = false;
    invoke<string[]>("cmd_check_conflicts", { destinations: dests })
      .then((list) => {
        if (!cancelled) setConflicts(new Set(list));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [previewRows.map((r) => `${r.source.path}->${r.destination}:${r.excluded}`).join("|")]);

  const handleRenameExecute = async (filterKind?: "video" | "subtitle") => {
    const ops: RenameOperation[] = previewRows
      .filter(
        (r) =>
          (!filterKind || r.source.kind === filterKind) &&
          !r.excluded &&
          !r.hasConflict &&
          r.source.path !== r.destination
      )
      .map((r) => ({ source: r.source.path, destination: r.destination }));

    if (
      mode === "movies" &&
      filterKind !== "video" &&
      movieSubs.length > 1 &&
      !selectedMovieSrt
    ) {
      showToast("err", "Multiple SRT files found. Click \"Pick SRT\" on the one you want to rename.");
      return;
    }

    if (ops.length === 0) {
      showToast(
        "err",
        `No ${filterKind ? `${filterKind} ` : ""}files selected to rename (or names already match).`
      );
      return;
    }

    setExecuting(true);
    try {
      const res = await invoke<ExecuteRenameResult>("cmd_execute_renames", {
        operations: ops,
        createDirs: [],
      });
      setHasUndo(await invoke<boolean>("cmd_has_undo"));
      if (res.errors.length > 0) {
        showToast("err", `Done with ${res.errors.length} issue(s): ${res.errors[0]}`);
      } else {
        showToast("ok", `Renamed ${res.moved_count} file(s).`);
        // Preserve user's checked/unchecked selection across the rescan!
        const currentExcluded =
          mode === "movies" ? new Set(excludedMoviePaths) : new Set(excludedShowPaths);
        if (mode === "movies") {
          await scanMovieFolderAndFiles(selectedMovie, config.movies_root, currentExcluded);
        } else {
          await scanActiveSeasonFiles(folderScan, activeSeason, currentExcluded);
        }
      }
    } catch (e) {
      showToast("err", String(e));
    } finally {
      setExecuting(false);
    }
  };

  // Open Undo Preview modal BEFORE undoing
  const handleOpenUndoPreview = async () => {
    try {
      const log = await invoke<UndoLog | null>("cmd_get_undo_preview");
      if (!log) {
        setHasUndo(false);
        showToast("err", "Nothing to undo yet.");
        return;
      }
      setUndoPreview(log);
    } catch (e) {
      showToast("err", String(e));
    }
  };

  const handleConfirmUndo = async (
    selectedMoveIndices: number[],
    selectedDirIndices: number[]
  ) => {
    setUndoBusy(true);
    try {
      const res = await invoke<ExecuteRenameResult>("cmd_undo_selected", {
        selectedMoveIndices,
        selectedDirIndices,
      });
      setHasUndo(await invoke<boolean>("cmd_has_undo"));
      setUndoPreview(null);
      if (res.errors.length > 0) {
        showToast("err", `Undo had ${res.errors.length} issue(s): ${res.errors[0]}`);
      } else {
        showToast(
          "ok",
          `Restored ${res.moved_count} file(s) and removed ${res.created_dirs_count} empty folder(s).`
        );
        if (selectedMovie) await scanMovieFolderAndFiles(selectedMovie, config.movies_root);
        if (selectedShow) {
          const folderName = formatShowFolder(selectedShow.name, selectedShow.year, selectedShow.id);
          const scan = await invoke<ExistingFoldersScan>("cmd_scan_show_folders", {
            showsRoot: config.shows_root,
            folderName,
            tvdbId: selectedShow.id,
          });
          setFolderScan(scan);
          await scanActiveSeasonFiles(scan, activeSeason);
        }
      }
    } catch (e) {
      showToast("err", String(e));
    } finally {
      setUndoBusy(false);
    }
  };

  const handleBackToMainMovie = () => {
    setSelectedMovie(null);
    setMovieQuery("");
    setMovieResults([]);
    setMovieFolderExists(false);
    setMovieFolderPath("");
    setMovieVideos([]);
    setMovieSubs([]);
    setSelectedMovieSrt(null);
    setExcludedMoviePaths(new Set());
    setMovieSearchError(null);
  };

  const handleBackToMainShow = () => {
    setSelectedShow(null);
    setShowQuery("");
    setShowResults([]);
    setFolderScan(null);
    setCheckedSeasons(new Set());
    setIncludeSpecials(false);
    setShowVideos([]);
    setShowSubs([]);
    setChosenEpisodeSrt({});
    setExcludedShowPaths(new Set());
    setShowSearchError(null);
  };

  const handleSidebarModeClick = (nextMode: "movies" | "shows") => {
    if (nextMode === mode) {
      // Clicking the already-active tab resets ONLY this tab cleanly
      if (nextMode === "movies") handleBackToMainMovie();
      else handleBackToMainShow();
      return;
    }
    // Switching to the OTHER tab preserves BOTH tabs' states completely
    setMode(nextMode);
  };

  const toggleSeasonCheck = (sn: number) => {
    setCheckedSeasons((prev) => {
      const next = new Set(prev);
      if (next.has(sn)) next.delete(sn);
      else next.add(sn);
      return next;
    });
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast("ok", `Copied ${label}: ${text}`);
    } catch {
      showToast("err", "Could not copy to clipboard.");
    }
  };

  const handleCloseWelcome = () => {
    setShowWelcome(false);
    if (!config.has_seen_welcome) {
      persistConfig({ ...config, has_seen_welcome: true });
    }
  };

  const togglePinLanguage = (code: string) => {
    const exists = config.pinned_langs.includes(code);
    if (!exists && config.pinned_langs.length >= 5) {
      showToast("err", "You can pin a maximum of 5 languages. Unpin one first.");
      return;
    }
    const nextPinned = exists
      ? config.pinned_langs.filter((c) => c !== code)
      : [...config.pinned_langs, code];
    persistConfig({ ...config, pinned_langs: nextPinned });
  };

  // Global pointer-move updates floating drag pill; live reordering already moved the item on hover!
  useEffect(() => {
    if (!pointerDrag) return;
    const onMove = (e: PointerEvent) => {
      setPointerDrag((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null));
    };
    const onUp = () => {
      setPointerDrag(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [Boolean(pointerDrag)]);

  // Keyboard shortcuts: Esc closes modal or goes back; Ctrl+Z opens Undo preview
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

      if (e.key === "Escape") {
        if (showWelcome) handleCloseWelcome();
        else if (undoPreview) setUndoPreview(null);
        else if (showSpecialsModal) setShowSpecialsModal(false);
        else if (enlargedPoster) setEnlargedPoster(null);
        else if (showSettings) setShowSettings(false);
        else if (mode === "movies" && selectedMovie) handleBackToMainMovie();
        else if (mode === "shows" && selectedShow) handleBackToMainShow();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !inInput) {
        if (hasUndo && !undoBusy && !undoPreview) {
          e.preventDefault();
          handleOpenUndoPreview();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const sortLibraryItems = (items: LocalLibraryItem[], sortBy: LibrarySortMode) => {
    const arr = [...items];
    if (sortBy === "year") {
      arr.sort((a, b) => (b.year || "0").localeCompare(a.year || "0") || a.title.localeCompare(b.title));
    } else if (sortBy === "recent") {
      arr.sort((a, b) => b.modified_secs - a.modified_secs || a.title.localeCompare(b.title));
    } else if (sortBy === "missing_subs") {
      arr.sort((a, b) => {
        const aMiss = a.subtitle_count === 0 ? 0 : 1;
        const bMiss = b.subtitle_count === 0 ? 0 : 1;
        if (aMiss !== bMiss) return aMiss - bMiss;
        return a.title.localeCompare(b.title);
      });
    } else {
      arr.sort((a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()));
    }
    return arr;
  };

  const matchedLibraryMovies = useMemo(() => {
    const q = movieLocalFilter.trim().toLowerCase();
    const filtered = libraryMovies.filter(
      (m) => Boolean(m.year && m.db_id) && (!q || m.title.toLowerCase().includes(q) || m.year.includes(q))
    );
    return sortLibraryItems(filtered, movieSort);
  }, [libraryMovies, movieLocalFilter, movieSort]);
  const unmatchedLibraryMovies = useMemo(
    () => libraryMovies.filter((m) => !m.year || !m.db_id),
    [libraryMovies]
  );
  const matchedLibraryShows = useMemo(() => {
    const q = showLocalFilter.trim().toLowerCase();
    const filtered = libraryShows.filter(
      (s) => Boolean(s.year && s.db_id) && (!q || s.title.toLowerCase().includes(q) || s.year.includes(q))
    );
    return sortLibraryItems(filtered, showSort);
  }, [libraryShows, showLocalFilter, showSort]);
  const unmatchedLibraryShows = useMemo(
    () => libraryShows.filter((s) => !s.year || !s.db_id),
    [libraryShows]
  );

  const visibleMatchedMovies = expandMovies ? matchedLibraryMovies : matchedLibraryMovies.slice(0, 20);
  const visibleUnmatchedMovies = expandUnmatchedMovies ? unmatchedLibraryMovies : unmatchedLibraryMovies.slice(0, 20);
  const visibleMatchedShows = expandShows ? matchedLibraryShows : matchedLibraryShows.slice(0, 20);
  const visibleUnmatchedShows = expandUnmatchedShows ? unmatchedLibraryShows : unmatchedLibraryShows.slice(0, 20);

  const glassCard = isDark ? "fin-glass-dark" : "fin-glass-light";
  const conflictCount = previewRows.filter((r) => !r.excluded && r.hasConflict).length;

  return (
    <div
      className={`h-screen w-screen flex overflow-hidden font-sans ${
        isDark ? "fin-bg-dark text-slate-100" : "fin-bg-light text-slate-900"
      }`}
    >
      {/* Left Sidebar (Concept A layout, Dark Mode only) */}
      <Sidebar
        mode={mode}
        onModeChange={handleSidebarModeClick}
        onOpenSettings={() => setShowSettings(true)}
        hasUndo={hasUndo}
        onUndo={handleOpenUndoPreview}
        undoBusy={undoBusy}
      />

      {/* Main Workspace */}
      <main className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Clean Search-Only Top Bar (Select Files / Select Folder removed) */}
        <header className="px-6 pt-5 pb-3 flex items-center gap-3 shrink-0">
          <form onSubmit={handleSearchSubmit} className="flex-1 relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-600" />
            <input
              type="text"
              value={query}
              onChange={(e) =>
                mode === "movies" ? setMovieQuery(e.target.value) : setShowQuery(e.target.value)
              }
              placeholder={
                mode === "movies"
                  ? "Search movie by name or TMDb ID..."
                  : "Search TV show by name or TVDb ID..."
              }
              className="w-full pl-10 pr-32 py-2.5 rounded-xl text-sm outline-none transition-all border bg-[#ffffff] border-white/80 text-[#000000] placeholder-slate-500 focus:border-[#7276FF]"
            />
            <button
              type="submit"
              disabled={searching || !query.trim()}
              title="Force search (works for short titles like IT, Up, X, or exact IDs)"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 disabled:opacity-50 transition-all"
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Force Search"}
            </button>
          </form>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto fin-scroll px-6 pb-4 space-y-3.5 min-h-0">
          {/* API missing hint */}
          {((mode === "movies" && !config.tmdb_api_key.trim()) ||
            (mode === "shows" && !config.tvdb_api_key.trim())) && (
            <div
              className={`rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs border ${
                isDark
                  ? "bg-amber-500/10 border-amber-400/25 text-amber-200"
                  : "bg-amber-50 border-amber-400/50 text-amber-900"
              }`}
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                <span>
                  Add your <strong>{mode === "movies" ? "TMDb" : "TVDb"}</strong> API key in Settings to enable{" "}
                  {mode === "movies" ? "movie" : "TV show"} search.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="underline font-semibold shrink-0"
              >
                Open Settings
              </button>
            </div>
          )}

          {searchError && (
            <div className="rounded-xl px-4 py-2.5 text-xs bg-rose-500/12 border border-rose-400/30 text-rose-300">
              {searchError}
            </div>
          )}

          {/* Your Local Movies Grid (matched ONLY — 10 items + card-level 2-tick scroll expand) */}
          {mode === "movies" && !selectedMovie && movieResults.length === 0 && (
            <>
              <div
                onWheel={(e) =>
                  bumpScrollProgress(
                    "movies",
                    expandMovies,
                    matchedLibraryMovies.length <= 20,
                    e.deltaY,
                    () => setExpandMovies((v) => !v)
                  )
                }
                className={`${glassCard} rounded-2xl p-4`}
              >
                <div className="flex items-center justify-between gap-3 mb-3 px-1 flex-wrap">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#D3C9FF]">
                    Your Movies ({matchedLibraryMovies.length})
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <select
                      value={movieSort}
                      onChange={(e) => setMovieSort(e.target.value as LibrarySortMode)}
                      title="Sort your movies"
                      className="px-2 py-1 rounded-lg text-[11px] bg-[#241d46] border border-white/15 text-slate-100 outline-none focus:border-[#92A0FF]/70 cursor-pointer"
                    >
                      <option value="az">Sort: A–Z</option>
                      <option value="year">Sort: Year</option>
                      <option value="recent">Sort: Recently added</option>
                      <option value="missing_subs">Sort: Missing subs</option>
                    </select>
                    <input
                      type="text"
                      value={movieLocalFilter}
                      onChange={(e) => setMovieLocalFilter(e.target.value)}
                      placeholder="Filter your movies..."
                      className="px-2.5 py-1 rounded-lg text-[11px] bg-[#ffffff] border border-white/80 text-[#000000] placeholder-slate-500 outline-none focus:border-[#7276FF] w-40"
                    />
                    {config.movies_root.trim() && (
                      <>
                        <button
                          type="button"
                          onClick={() => syncPosters(config, libraryMovies, libraryShows, posterCache, true, "movies")}
                          disabled={refreshingPosters}
                          title="Force refresh all cached movie posters"
                          className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-[#FFE1FD]/12 text-[#FFE1FD] border border-[#FFE1FD]/28 hover:bg-[#FFE1FD]/20 transition-colors disabled:opacity-60"
                        >
                          <ImageDown className={`w-3 h-3 ${refreshingPosters ? "animate-pulse" : ""}`} />
                          {refreshingPosters ? "Updating..." : "Refresh posters"}
                        </button>
                        <button
                          type="button"
                          onClick={() => refreshLibraryLists(config)}
                          title="Rescan Movies library"
                          className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-[#7276FF]/24 text-[#D3C9FF] border border-[#92A0FF]/35 hover:bg-[#7276FF]/34 transition-colors"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Rescan folders &amp; files
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {matchedLibraryMovies.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-300/80">
                    {config.movies_root.trim()
                      ? movieLocalFilter.trim()
                        ? "No matching movies found."
                        : "No matched movie folders (with year & tmdbid) found yet."
                      : "Set your Movies folder in Settings to see all movies on your PC here."}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    {visibleMatchedMovies.map((m) => {
                      const cachedPoster = m.db_id ? posterCache[`movie-${m.db_id}`] : undefined;
                      return (
                        <button
                          key={m.folder_path}
                          type="button"
                          onClick={() => handleOpenLocalMovie(m)}
                          className="flex items-start gap-2.5 p-2.5 rounded-xl text-left border bg-white/5 border-[#D3C9FF]/22 hover:border-[#FFE1FD]/65 hover:bg-[#7276FF]/24 transition-all"
                        >
                          {cachedPoster ? (
                            <img
                              src={cachedPoster}
                              alt={m.title}
                              className="w-11 h-16 object-cover rounded-lg shrink-0 shadow-md bg-slate-800"
                            />
                          ) : (
                            <div className="w-11 h-16 rounded-lg shrink-0 bg-[#7276FF]/20 border border-[#92A0FF]/25 flex items-center justify-center">
                              <Film className="w-4 h-4 text-[#92A0FF]" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium leading-snug line-clamp-2 w-full">
                              {m.title}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-300/80">
                              <span>{m.year}</span>
                              <span className="font-mono text-[#FFE1FD]">#{m.db_id}</span>
                            </div>
                            <div className="text-[10px] text-slate-300/75 mt-1">
                              {m.video_count} {m.video_count === 1 ? "video" : "videos"} • {m.subtitle_count} {m.subtitle_count === 1 ? "sub" : "subs"}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
                <ScrollExpandBar
                  expanded={expandMovies}
                  disabled={matchedLibraryMovies.length <= 20}
                  totalCount={matchedLibraryMovies.length}
                  progress={scrollProg.movies}
                  onToggle={() => setExpandMovies((v) => !v)}
                />
              </div>

              {unmatchedLibraryMovies.length > 0 && (
                <div
                  onWheel={(e) =>
                    bumpScrollProgress(
                      "unmatchedMovies",
                      expandUnmatchedMovies,
                      unmatchedLibraryMovies.length <= 20,
                      e.deltaY,
                      () => setExpandUnmatchedMovies((v) => !v)
                    )
                  }
                  className={`${glassCard} rounded-2xl p-4`}
                >
                  <div className="flex items-center justify-between mb-3 px-1">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#FFE1FD]/90">
                      Can&apos;t identify movie ({unmatchedLibraryMovies.length})
                    </div>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    {visibleUnmatchedMovies.map((m) => (
                      <div
                        key={m.folder_path}
                        className="flex flex-col items-start p-3 rounded-xl border bg-white/4 border-[#FFE1FD]/22 opacity-85"
                        title="Missing release year or TMDb ID — not auto-searched"
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <AlertTriangle className="w-4 h-4 text-[#FFE1FD]/85" />
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-slate-300">
                            {m.video_count}v • {m.subtitle_count}s
                          </span>
                        </div>
                        <div className="text-sm font-medium leading-snug line-clamp-2 w-full">
                          {m.folder_name}
                        </div>
                        <div className="text-[10px] mt-1 text-[#FFE1FD]/75">
                          No year / TMDb ID
                        </div>
                      </div>
                    ))}
                  </div>
                  <ScrollExpandBar
                    expanded={expandUnmatchedMovies}
                    disabled={unmatchedLibraryMovies.length <= 20}
                    totalCount={unmatchedLibraryMovies.length}
                    progress={scrollProg.unmatchedMovies}
                    variant="blush"
                    onToggle={() => setExpandUnmatchedMovies((v) => !v)}
                  />
                </div>
              )}
            </>
          )}

          {/* Your Local TV Shows Grid (matched ONLY — 15 items + card-level scroll expand) */}
          {mode === "shows" && !selectedShow && showResults.length === 0 && !loadingShowDetails && (
            <>
              <div
                onWheel={(e) =>
                  bumpScrollProgress(
                    "shows",
                    expandShows,
                    matchedLibraryShows.length <= 20,
                    e.deltaY,
                    () => setExpandShows((v) => !v)
                  )
                }
                className={`${glassCard} rounded-2xl p-4`}
              >
                <div className="flex items-center justify-between gap-3 mb-3 px-1 flex-wrap">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#D3C9FF]">
                    Your TV Shows ({matchedLibraryShows.length})
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <select
                      value={showSort}
                      onChange={(e) => setShowSort(e.target.value as LibrarySortMode)}
                      title="Sort your TV shows"
                      className="px-2 py-1 rounded-lg text-[11px] bg-[#241d46] border border-white/15 text-slate-100 outline-none focus:border-[#92A0FF]/70 cursor-pointer"
                    >
                      <option value="az">Sort: A–Z</option>
                      <option value="year">Sort: Year</option>
                      <option value="recent">Sort: Recently added</option>
                      <option value="missing_subs">Sort: Missing subs</option>
                    </select>
                    <input
                      type="text"
                      value={showLocalFilter}
                      onChange={(e) => setShowLocalFilter(e.target.value)}
                      placeholder="Filter your shows..."
                      className="px-2.5 py-1 rounded-lg text-[11px] bg-[#ffffff] border border-white/80 text-[#000000] placeholder-slate-500 outline-none focus:border-[#7276FF] w-40"
                    />
                    {config.shows_root.trim() && (
                      <>
                        <button
                          type="button"
                          onClick={() => syncPosters(config, libraryMovies, libraryShows, posterCache, true, "shows")}
                          disabled={refreshingPosters}
                          title="Force refresh all cached TV show posters"
                          className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-[#FFE1FD]/12 text-[#FFE1FD] border border-[#FFE1FD]/28 hover:bg-[#FFE1FD]/20 transition-colors disabled:opacity-60"
                        >
                          <ImageDown className={`w-3 h-3 ${refreshingPosters ? "animate-pulse" : ""}`} />
                          {refreshingPosters ? "Updating..." : "Refresh posters"}
                        </button>
                        <button
                          type="button"
                          onClick={() => refreshLibraryLists(config)}
                          title="Rescan TV Shows library"
                          className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-[#7276FF]/24 text-[#D3C9FF] border border-[#92A0FF]/35 hover:bg-[#7276FF]/34 transition-colors"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Rescan folders &amp; files
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {matchedLibraryShows.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-300/80">
                    {config.shows_root.trim()
                      ? showLocalFilter.trim()
                        ? "No matching shows found."
                        : "No matched TV show folders (with year & tvdbid) found yet."
                      : "Set your TV Shows folder in Settings to see all shows on your PC here."}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    {visibleMatchedShows.map((s) => {
                      const cachedPoster = s.db_id ? posterCache[`show-${s.db_id}`] : undefined;
                      return (
                        <button
                          key={s.folder_path}
                          type="button"
                          onClick={() => handleOpenLocalShow(s)}
                          className="flex items-start gap-2.5 p-2.5 rounded-xl text-left border bg-white/5 border-[#D3C9FF]/22 hover:border-[#FFE1FD]/65 hover:bg-[#7276FF]/24 transition-all"
                        >
                          {cachedPoster ? (
                            <img
                              src={cachedPoster}
                              alt={s.title}
                              className="w-11 h-16 object-cover rounded-lg shrink-0 shadow-md bg-slate-800"
                            />
                          ) : (
                            <div className="w-11 h-16 rounded-lg shrink-0 bg-[#7276FF]/20 border border-[#92A0FF]/25 flex items-center justify-center">
                              <Tv className="w-4 h-4 text-[#92A0FF]" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium leading-snug line-clamp-2 w-full">
                              {s.title}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-300/80">
                              <span>{s.year}</span>
                              <span className="font-mono text-[#FFE1FD]">#{s.db_id}</span>
                            </div>
                            <div className="text-[10px] text-slate-300/80 mt-1.5 leading-snug">
                              <span className="text-[#D3C9FF]">
                                {s.season_count} {s.season_count === 1 ? "folder" : "folders"}:
                              </span>{" "}
                              {s.video_count} {s.video_count === 1 ? "video" : "videos"} • {s.subtitle_count} {s.subtitle_count === 1 ? "sub" : "subs"}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
                <ScrollExpandBar
                  expanded={expandShows}
                  disabled={matchedLibraryShows.length <= 20}
                  totalCount={matchedLibraryShows.length}
                  progress={scrollProg.shows}
                  onToggle={() => setExpandShows((v) => !v)}
                />
              </div>

              {unmatchedLibraryShows.length > 0 && (
                <div
                  onWheel={(e) =>
                    bumpScrollProgress(
                      "unmatchedShows",
                      expandUnmatchedShows,
                      unmatchedLibraryShows.length <= 20,
                      e.deltaY,
                      () => setExpandUnmatchedShows((v) => !v)
                    )
                  }
                  className={`${glassCard} rounded-2xl p-4`}
                >
                  <div className="flex items-center justify-between mb-3 px-1">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#FFE1FD]/90">
                      Can&apos;t identify show ({unmatchedLibraryShows.length})
                    </div>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    {visibleUnmatchedShows.map((s) => (
                      <div
                        key={s.folder_path}
                        className="flex flex-col items-start p-3 rounded-xl border bg-white/4 border-[#FFE1FD]/22 opacity-85"
                        title="Missing release year or TVDb ID — not auto-searched"
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <AlertTriangle className="w-4 h-4 text-[#FFE1FD]/85" />
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-slate-300">
                            {s.season_count} {s.season_count === 1 ? "folder" : "folders"}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-300/75 mb-1">
                          {s.video_count} {s.video_count === 1 ? "video" : "videos"} • {s.subtitle_count} {s.subtitle_count === 1 ? "sub" : "subs"}
                        </div>
                        <div className="text-sm font-medium leading-snug line-clamp-2 w-full">
                          {s.folder_name}
                        </div>
                        <div className="text-[10px] mt-1 text-[#FFE1FD]/75">
                          No year / TVDb ID
                        </div>
                      </div>
                    ))}
                  </div>
                  <ScrollExpandBar
                    expanded={expandUnmatchedShows}
                    disabled={unmatchedLibraryShows.length <= 20}
                    totalCount={unmatchedLibraryShows.length}
                    progress={scrollProg.unmatchedShows}
                    variant="blush"
                    onToggle={() => setExpandUnmatchedShows((v) => !v)}
                  />
                </div>
              )}
            </>
          )}

          {/* Live Search Results Grid (BIGGER poster thumbnails!) */}
          {mode === "movies" && movieResults.length > 0 && (
            <div className={`${glassCard} rounded-2xl p-3.5`}>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-400 mb-2.5 px-1">
                TMDb Movie Results — Select one
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {movieResults.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectMovie(m)}
                    className={`flex items-center gap-3 p-2.5 rounded-xl text-left border transition-all ${
                      isDark
                        ? "bg-white/4 border-white/8 hover:border-sky-400/45 hover:bg-white/8"
                        : "bg-white/70 border-slate-900/8 hover:border-blue-400/60 hover:bg-white"
                    }`}
                  >
                    {m.poster_url ? (
                      <img
                        src={m.poster_url}
                        alt={m.title}
                        className="w-16 h-24 object-cover rounded-lg shrink-0 bg-slate-800 shadow-md"
                      />
                    ) : (
                      <div className="w-16 h-24 rounded-lg bg-slate-700/40 flex items-center justify-center shrink-0">
                        <Film className="w-6 h-6 opacity-50" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold line-clamp-2 leading-snug">{m.title}</div>
                      <div className={`text-xs mt-0.5 ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                        {m.year || "Unknown year"}
                      </div>
                      <div className="text-[11px] font-mono text-sky-400 mt-1">
                        tmdbid-{m.id}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === "shows" && showResults.length > 0 && (
            <div className={`${glassCard} rounded-2xl p-3.5`}>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-400 mb-2.5 px-1">
                TVDb Show Results — Select one
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {showResults.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleSelectShow(s)}
                    className={`flex items-center gap-3 p-2.5 rounded-xl text-left border transition-all ${
                      isDark
                        ? "bg-white/4 border-white/8 hover:border-sky-400/45 hover:bg-white/8"
                        : "bg-white/70 border-slate-900/8 hover:border-blue-400/60 hover:bg-white"
                    }`}
                  >
                    {s.poster_url ? (
                      <img
                        src={s.poster_url}
                        alt={s.name}
                        className="w-16 h-24 object-cover rounded-lg shrink-0 bg-slate-800 shadow-md"
                      />
                    ) : (
                      <div className="w-16 h-24 rounded-lg bg-slate-700/40 flex items-center justify-center shrink-0">
                        <Film className="w-6 h-6 opacity-50" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold line-clamp-2 leading-snug">{s.name}</div>
                      <div className={`text-xs mt-0.5 ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                        {s.year || "Unknown year"}
                      </div>
                      <div className="text-[11px] font-mono text-sky-400 mt-1">
                        tvdbid-{s.id}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === "shows" && loadingShowDetails && (
            <div className={`${glassCard} rounded-2xl p-4 flex items-center gap-2.5 text-sm`}>
              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
              Fetching seasons and scanning your TV Shows folder...
            </div>
          )}

          {/* Selected Movie Card with BIGGER poster + Create Folder + Rescan */}
          {mode === "movies" && selectedMovie && (
            <div className={`${glassCard} rounded-2xl p-4 flex items-center gap-5`}>
              {selectedMovie.poster_url ? (
                <button
                  type="button"
                  onClick={() =>
                    setEnlargedPoster({
                      url: getHighResPosterUrl(selectedMovie.poster_url!),
                      alt: selectedMovie.title,
                    })
                  }
                  title="Click to enlarge poster"
                  className="shrink-0 rounded-xl overflow-hidden shadow-lg hover:ring-2 hover:ring-[#FFE1FD]/70 transition-all cursor-zoom-in"
                >
                  <img
                    src={selectedMovie.poster_url}
                    alt={selectedMovie.title}
                    className="w-[72px] h-[108px] object-cover"
                  />
                </button>
              ) : (
                <div className="w-[72px] h-[108px] rounded-xl bg-slate-700/40 flex items-center justify-center shrink-0">
                  <Film className="w-7 h-7 opacity-50" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <div className="text-xl font-semibold tracking-tight truncate">
                    {selectedMovie.title}{" "}
                    <span className={`font-normal ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                      ({selectedMovie.year})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openExternalUrl(`https://www.themoviedb.org/movie/${selectedMovie.id}`)}
                    title="Open this movie on TMDb in your browser"
                    className="flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium border bg-sky-500/15 border-sky-400/30 text-sky-300 hover:bg-sky-500/25 hover:text-white transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" />
                    TMDb
                  </button>
                </div>
                <div className="flex items-center gap-2.5 mt-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => copyToClipboard(String(selectedMovie.id), "TMDb ID")}
                    title={`Click to copy ID: ${selectedMovie.id}`}
                    className="text-xs font-mono px-2.5 py-0.5 rounded-md bg-sky-500/15 text-sky-300 border border-sky-400/30 hover:bg-sky-500/28 hover:border-white/50 transition-colors cursor-pointer"
                  >
                    tmdbid-{selectedMovie.id}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        formatMovieFolder(selectedMovie.title, selectedMovie.year, selectedMovie.id),
                        "folder name"
                      )
                    }
                    title="Click to copy full folder name"
                    className="text-xs font-mono truncate text-slate-300 hover:text-white hover:underline transition-colors cursor-pointer"
                  >
                    {formatMovieFolder(selectedMovie.title, selectedMovie.year, selectedMovie.id)}
                  </button>
                  {movieFolderExists ? (
                    <button
                      type="button"
                      onClick={() => openInExplorer(movieFolderPath)}
                      title="Open movie folder in File Explorer"
                      className="flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300 hover:underline cursor-pointer"
                    >
                      <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      Folder exists
                    </button>
                  ) : (
                    <span className="flex items-center gap-1.5 text-xs font-medium text-amber-300/90">
                      <span className="w-2 h-2 rounded-full bg-amber-400/80" />
                      Folder doesn&apos;t exist
                    </span>
                  )}
                </div>
                {movieFolderExists && (
                  <div className="text-[11px] mt-1.5 text-slate-400">
                    Scanned folder: {movieVideos.length} video(s), {movieSubs.length} subtitle(s) found
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleBackToMainMovie}
                  title="Go back to main screen"
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border bg-white/6 border-white/12 text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
                {movieFolderExists && (
                  <>
                    <button
                      type="button"
                      onClick={() => openInExplorer(movieFolderPath)}
                      title="Open movie folder in File Explorer"
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border bg-white/6 border-white/15 text-slate-200 hover:bg-white/12 transition-colors"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Open folder
                    </button>
                    <button
                      type="button"
                      onClick={() => scanMovieFolderAndFiles(selectedMovie, config.movies_root)}
                      disabled={scanningFiles}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border bg-white/6 border-white/12 text-slate-200 hover:bg-white/10 transition-colors"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${scanningFiles ? "animate-spin" : ""}`} />
                      Rescan folders &amp; files
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleCreateMovieFolder}
                  disabled={creatingFolder}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
                    movieFolderExists
                      ? isDark
                        ? "bg-emerald-500/12 border-emerald-400/30 text-emerald-300 hover:bg-emerald-500/20"
                        : "bg-emerald-50 border-emerald-500/35 text-emerald-700 hover:bg-emerald-100"
                      : "bg-gradient-to-r from-sky-500 to-indigo-500 border-transparent text-white hover:from-sky-400 hover:to-indigo-400 shadow-md shadow-indigo-500/20"
                  }`}
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  {creatingFolder
                    ? "Creating..."
                    : movieFolderExists
                    ? "Folder Exists"
                    : "Create Folder"}
                </button>
              </div>
            </div>
          )}

          {/* Selected TV Show Card with BIGGER poster + Create Folder(s) + Rescan */}
          {mode === "shows" && selectedShow && (
            <>
              <div className={`${glassCard} rounded-2xl p-4 flex items-center gap-5`}>
                {selectedShow.poster_url ? (
                  <button
                    type="button"
                    onClick={() =>
                      setEnlargedPoster({
                        url: getHighResPosterUrl(selectedShow.poster_url!),
                        alt: selectedShow.name,
                      })
                    }
                    title="Click to enlarge poster"
                    className="shrink-0 rounded-xl overflow-hidden shadow-lg hover:ring-2 hover:ring-[#FFE1FD]/70 transition-all cursor-zoom-in"
                  >
                    <img
                      src={selectedShow.poster_url}
                      alt={selectedShow.name}
                      className="w-[72px] h-[108px] object-cover"
                    />
                  </button>
                ) : (
                  <div className="w-[72px] h-[108px] rounded-xl bg-slate-700/40 flex items-center justify-center shrink-0">
                    <Film className="w-7 h-7 opacity-50" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <div className="text-xl font-semibold tracking-tight truncate">
                      {selectedShow.name}{" "}
                      <span className={`font-normal ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                        ({selectedShow.year})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openExternalUrl(`https://thetvdb.com/dereferrer/series/${selectedShow.id}`)}
                      title="Open this show on TVDb in your browser"
                      className="flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium border bg-[#6367FF]/22 border-[#8494FF]/40 text-[#D3C9FF] hover:bg-[#6367FF]/38 hover:text-white transition-colors"
                    >
                      <ExternalLink className="w-3 h-3" />
                      TVDb
                    </button>
                  </div>
                  <div className="flex items-center gap-2.5 mt-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => copyToClipboard(String(selectedShow.id), "TVDb ID")}
                      title={`Click to copy ID: ${selectedShow.id}`}
                      className="text-xs font-mono px-2.5 py-0.5 rounded-md bg-[#6367FF]/22 text-[#C9BEFF] border border-[#8494FF]/40 hover:bg-[#6367FF]/38 hover:border-white/60 transition-colors cursor-pointer"
                    >
                      tvdbid-{selectedShow.id}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        copyToClipboard(
                          formatShowFolder(selectedShow.name, selectedShow.year, selectedShow.id),
                          "folder name"
                        )
                      }
                      title="Click to copy full folder name"
                      className="text-xs font-mono truncate text-slate-300 hover:text-white hover:underline transition-colors cursor-pointer"
                    >
                      {formatShowFolder(selectedShow.name, selectedShow.year, selectedShow.id)}
                    </button>
                    {folderScan?.show_folder_exists ? (
                      <button
                        type="button"
                        onClick={() => openInExplorer(folderScan.show_folder_path)}
                        title="Open show folder in File Explorer"
                        className="flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300 hover:underline cursor-pointer"
                      >
                        <span className="w-2 h-2 rounded-full bg-emerald-400" />
                        Folder exists
                      </button>
                    ) : (
                      <span className="flex items-center gap-1.5 text-xs font-medium text-amber-300/90">
                        <span className="w-2 h-2 rounded-full bg-amber-400/80" />
                        Folder doesn&apos;t exist
                      </span>
                    )}
                  </div>
                  {folderScan?.show_folder_exists && (
                    <div className="text-[11px] mt-1.5 text-slate-300/80">
                      Currently viewing {activeSeason === 0 ? "Specials" : `Season ${activeSeason}`}: {showVideos.length} video(s), {showSubs.length} subtitle(s) found
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                  <button
                    type="button"
                    onClick={handleBackToMainShow}
                    title="Go back to main screen"
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border bg-white/6 border-white/12 text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back
                  </button>

                  {(() => {
                    const showKey = String(selectedShow.id);
                    const titlesVisible = (config.show_episode_titles ?? {})[showKey] === true;
                    return (
                      <button
                        type="button"
                        onClick={() =>
                          persistConfig({
                            ...config,
                            show_episode_titles: {
                              ...(config.show_episode_titles ?? {}),
                              [showKey]: !titlesVisible,
                            },
                          })
                        }
                        title="Show or hide TVDb episode names for this show (remembered per show)"
                        className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
                          titlesVisible
                            ? "bg-white/6 border-white/12 text-slate-200 hover:bg-white/10"
                            : "bg-[#FFE1FD]/14 border-[#FFE1FD]/35 text-[#FFE1FD] hover:bg-[#FFE1FD]/22"
                        }`}
                      >
                        {titlesVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        {titlesVisible ? "Hide titles" : "Show titles"}
                      </button>
                    );
                  })()}
                  {folderScan?.show_folder_exists && (
                    <>
                      <button
                        type="button"
                        onClick={() => openInExplorer(folderScan.show_folder_path)}
                        title="Open show folder in File Explorer"
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border bg-white/6 border-white/15 text-slate-200 hover:bg-white/12 transition-colors"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        Open folder
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const folderName = formatShowFolder(selectedShow.name, selectedShow.year, selectedShow.id);
                          const scan = await invoke<ExistingFoldersScan>("cmd_scan_show_folders", {
                            showsRoot: config.shows_root,
                            folderName,
                            tvdbId: selectedShow.id,
                          });
                          setFolderScan(scan);
                          await scanActiveSeasonFiles(scan, activeSeason);
                        }}
                        disabled={scanningFiles}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border bg-white/6 border-white/12 text-slate-200 hover:bg-white/10 transition-colors"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${scanningFiles ? "animate-spin" : ""}`} />
                        Rescan folders &amp; files
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={handleCreateShowFolder}
                    disabled={creatingFolder}
                    className="shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 shadow-md shadow-indigo-500/20 transition-all disabled:opacity-60"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    {creatingFolder ? "Creating..." : "Create Folder(s)"}
                  </button>
                </div>
              </div>

              {/* Seasons Checkboxes + Select All/None + Always-visible Specials & Extras Section */}
              <div className={`${glassCard} rounded-2xl px-4 py-3 flex items-center justify-between gap-4 flex-wrap`}>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className={`text-xs font-semibold mr-1 ${isDark ? "text-slate-300" : "text-slate-600"}`}>
                    Folders:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const allRegularSelected =
                        regularSeasons.length > 0 &&
                        regularSeasons.every((s) => checkedSeasons.has(s.season_number));
                      if (allRegularSelected && includeSpecials) {
                        setCheckedSeasons(new Set());
                        setIncludeSpecials(false);
                      } else {
                        setCheckedSeasons(new Set(regularSeasons.map((s) => s.season_number)));
                        setIncludeSpecials(true);
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-xl text-[11px] font-medium border bg-[#92A0FF]/16 border-[#92A0FF]/35 text-[#FFE1FD] hover:bg-[#92A0FF]/28 transition-colors"
                  >
                    {regularSeasons.length > 0 &&
                    regularSeasons.every((s) => checkedSeasons.has(s.season_number)) &&
                    includeSpecials
                      ? "Deselect all"
                      : "Select all"}
                  </button>
                  {regularSeasons.map((s) => {
                    const checked = checkedSeasons.has(s.season_number);
                    const exists = folderScan?.existing_seasons.includes(s.season_number) ?? false;
                    const isActive = activeSeason === s.season_number;
                    return (
                      <div
                        key={s.season_number}
                        onClick={() => handleSelectSeasonTab(s.season_number)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") handleSelectSeasonTab(s.season_number);
                        }}
                        title="Click to scan & view files in this season folder"
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer transition-all ${
                          isActive
                            ? "bg-[#6367FF]/32 border-white text-white shadow-sm"
                            : "bg-white/5 border-[#8494FF]/40 text-slate-200 hover:bg-white/10"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSeasonCheck(s.season_number);
                          }}
                          className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                            checked
                              ? "bg-[#6367FF] border-[#8494FF] text-white"
                              : "border-slate-500 bg-transparent"
                          }`}
                          title="Include folder when clicking Create Folder(s)"
                        >
                          {checked && <Check className="w-3 h-3 stroke-[3]" />}
                        </button>
                        <span className="font-medium select-none">
                          Season {pad2(s.season_number)}
                        </span>
                        {exists && (
                          <span className="flex items-center gap-1 text-[10px] font-medium text-emerald-400 ml-0.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                            Exists
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Separate always-visible Specials & Extras section with View Specials button */}
                <div
                  className={`flex items-center gap-2.5 pl-4 border-l ${
                    isDark ? "border-white/12" : "border-slate-900/10"
                  }`}
                >
                  <span className={`text-xs font-semibold ${isDark ? "text-indigo-300" : "text-indigo-700"}`}>
                    Specials &amp; Extras
                  </span>
                  <div
                    onClick={() => handleSelectSeasonTab(0)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") handleSelectSeasonTab(0);
                    }}
                    title="Click to scan & view files in Specials"
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer transition-all ${
                      activeSeason === 0
                        ? "bg-[#6367FF]/34 border-white text-white shadow-sm"
                        : "bg-white/5 border-[#8494FF]/40 text-slate-200 hover:bg-white/10"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIncludeSpecials((v) => !v);
                      }}
                      className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                        includeSpecials
                          ? "bg-[#6367FF] border-[#C9BEFF] text-white"
                          : "border-slate-500 bg-transparent"
                      }`}
                    >
                      {includeSpecials && <Check className="w-3 h-3 stroke-[3]" />}
                    </button>
                    <span className="font-medium select-none">Specials</span>
                    {folderScan?.specials_exists ? (
                      <span className="flex items-center gap-1 text-[10px] font-medium text-emerald-400 ml-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        Exists
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-[10px] font-medium text-rose-400 ml-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                        Doesn&apos;t exist
                      </span>
                    )}
                  </div>

                  {specialsSeason && (
                    <button
                      type="button"
                      onClick={() => setShowSpecialsModal(true)}
                      className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                        isDark
                          ? "bg-indigo-500/15 border-indigo-400/30 text-indigo-200 hover:bg-indigo-500/25"
                          : "bg-indigo-50 border-indigo-400/40 text-indigo-700 hover:bg-indigo-100"
                      }`}
                      title="See list of specials and their names from TVDb"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View ({specialsSeason.episode_count})
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Dual-Column Scanned Files Table — hidden until a movie or show is selected! */}
          {((mode === "movies" && selectedMovie) || (mode === "shows" && selectedShow)) && (() => {
            const renderFileRow = (row: PreviewRow) => {
              const isVid = row.source.kind === "video";
              const listIdx = isVid
                ? videoFiles.findIndex((f) => f.path === row.source.path)
                : subtitleFiles.findIndex((f) => f.path === row.source.path);
              const isDraggingThis =
                pointerDrag?.kind === row.source.kind && pointerDrag.fromIdx === listIdx;
              const isChecked =
                mode === "movies"
                  ? !excludedMoviePaths.has(row.source.path)
                  : !excludedShowPaths.has(row.source.path);

              return (
                <div
                  key={row.id}
                  onPointerDown={(e) => {
                    // Allow dragging from ANYWHERE on the row (except interactive buttons)
                    if (e.button !== 0 || listIdx < 0) return;
                    const target = e.target as HTMLElement | null;
                    if (target?.closest("button")) return;
                    e.preventDefault();
                    setPointerDrag({
                      kind: row.source.kind,
                      fromIdx: listIdx,
                      overIdx: listIdx,
                      label: row.source.name,
                      x: e.clientX,
                      y: e.clientY,
                    });
                  }}
                  onPointerEnter={() => {
                    // Live-reorder immediately on hover so what you see is 100% where it drops!
                    if (
                      pointerDrag &&
                      pointerDrag.kind === row.source.kind &&
                      listIdx >= 0 &&
                      pointerDrag.fromIdx !== listIdx
                    ) {
                      moveItem(row.source.kind, pointerDrag.fromIdx, listIdx);
                      setPointerDrag((prev) =>
                        prev ? { ...prev, fromIdx: listIdx, overIdx: listIdx } : null
                      );
                    }
                  }}
                  className={`grid grid-cols-[1fr_28px_1fr] items-center px-4 py-2.5 text-xs transition-colors select-none cursor-grab active:cursor-grabbing ${
                    isDraggingThis
                      ? "bg-[#7276FF]/35 ring-1 ring-[#FFE1FD]/70"
                      : "hover:bg-white/6"
                  } ${row.excluded ? "opacity-50" : row.alreadyReady ? "opacity-75" : ""}`}
                >
                  {/* Original file + Include checkbox + drag grip */}
                  <div className="flex items-center gap-2.5 min-w-0 pr-2">
                    <GripVertical className="w-4 h-4 shrink-0 text-slate-400" />
                    <button
                      type="button"
                      onClick={() => toggleFileSelection(row.source.path)}
                      className={`w-4 h-4 rounded shrink-0 flex items-center justify-center border transition-colors ${
                        isChecked
                          ? "bg-sky-500 border-sky-400 text-white"
                          : "border-slate-500 bg-transparent"
                      }`}
                      title={isChecked ? "Uncheck to skip renaming this file" : "Check to include this file"}
                    >
                      {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                    </button>
                    {isVid ? (
                      <Film className="w-3.5 h-3.5 shrink-0 text-sky-400" />
                    ) : (
                      <Subtitles className="w-3.5 h-3.5 shrink-0 text-indigo-400" />
                    )}
                    <span className="font-mono truncate" title={row.source.path}>
                      {renderSubtitleWithLangHighlight(row.source.name, !isVid)}
                    </span>
                    {!isVid && (
                      <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded-md font-medium bg-indigo-500/18 text-indigo-300">
                        sub
                      </span>
                    )}
                    {mode === "shows" && (
                      <button
                        type="button"
                        onClick={() => toggleTwoPart(row.source.path)}
                        title="Toggle 2-part multi-episode (e.g. S01E01-E02)"
                        className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded-md border transition-colors ${
                          row.isTwoPart
                            ? "bg-[#FFE1FD]/20 text-[#FFE1FD] border-[#FFE1FD]/45"
                            : "bg-white/5 text-slate-400 border-white/10 hover:text-slate-200 hover:bg-white/10"
                        }`}
                      >
                        2-part
                      </button>
                    )}
                    {row.multiSrtKey && (() => {
                      const epIdx =
                        row.multiSrtKey === "movie"
                          ? -1
                          : Number(row.multiSrtKey.split("-")[1] ?? 0);
                      const isPicked =
                        row.multiSrtKey === "movie"
                          ? selectedMovieSrt === row.source.path
                          : chosenEpisodeSrt[epIdx] === row.source.path;
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            if (row.multiSrtKey === "movie") {
                              setSelectedMovieSrt(row.source.path);
                            } else {
                              setChosenEpisodeSrt((prev) => ({ ...prev, [epIdx]: row.source.path }));
                            }
                          }}
                          title={isPicked ? "This SRT will be renamed" : "Use this SRT for renaming"}
                          className={`shrink-0 flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md border transition-colors ${
                            isPicked
                              ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/40"
                              : "bg-amber-500/20 text-amber-300 border-amber-400/30 hover:bg-amber-500/30"
                          }`}
                        >
                          {isPicked && <Check className="w-3 h-3 stroke-[3]" />}
                          {isPicked ? "Picked" : "Pick SRT"}
                        </button>
                      );
                    })()}
                  </div>

                  <div className="flex justify-center">
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                  </div>

                  {/* Preview New Name + blurred/clickable TVDb Episode Title */}
                  <div className="flex items-center justify-between gap-2 min-w-0 pl-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`font-mono truncate ${
                          row.hasConflict
                            ? "text-rose-400 font-semibold"
                            : row.excluded
                            ? "text-slate-500"
                            : "text-[#D3C9FF]"
                        }`}
                        title={row.destination}
                      >
                        {renderSubtitleWithLangHighlight(
                          row.displayNewName,
                          !isVid,
                          config.subtitle_lang
                        )}
                      </span>
                      {row.episodeTitle && (
                        <button
                          type="button"
                          onClick={() => row.episodeKey && toggleEpisodeReveal(row.episodeKey)}
                          title={
                            row.episodeTitleBlurred
                              ? "Click to reveal this episode title"
                              : "Click to hide this episode title"
                          }
                          className="text-[10px] text-slate-300/70 truncate shrink text-left cursor-pointer hover:text-slate-100 transition-[filter,color] duration-200"
                          style={row.episodeTitleBlurred ? { filter: "blur(4px)" } : undefined}
                        >
                          — {row.episodeTitle}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {row.alreadyReady && (
                        <span className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-md bg-emerald-500/18 text-emerald-300 border border-emerald-400/30">
                          <Check className="w-3 h-3 stroke-[3]" />
                          Ready
                        </span>
                      )}
                      {row.hasConflict && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-400/30">
                          Conflict
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            };

            const videoRows = previewRows.filter((r) => r.source.kind === "video");
            const subRows = previewRows.filter((r) => r.source.kind === "subtitle");

            if (mode === "shows") {
              return (
                <div className="space-y-3">
                  {/* TV Shows — Videos Box (independent Select All, Start at E, Smart Sort & Rename) */}
                  <div className={`${glassCard} rounded-2xl overflow-hidden flex flex-col`}>
                    <div className="grid grid-cols-[1fr_28px_1fr] items-center px-4 py-2 text-xs font-semibold border-b border-white/10 text-slate-200 bg-white/4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Film className="w-3.5 h-3.5 text-sky-400" />
                        <span>Video Files ({videoRows.length})</span>
                        {videoRows.length > 0 && (() => {
                          const allChecked = showVideos.every((f) => !excludedShowPaths.has(f.path));
                          return (
                            <button
                              type="button"
                              onClick={() => setAllKindSelected("video", !allChecked)}
                              className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-white/6 border border-white/15 text-slate-200 hover:bg-white/12 transition-colors"
                            >
                              {allChecked ? "Deselect all" : "Select all"}
                            </button>
                          );
                        })()}
                      </div>
                      <div />
                      <div className="flex items-center justify-between gap-2 pl-2 flex-wrap">
                        <span>Preview New Name</span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <label className="flex items-center gap-1 text-[11px] font-normal text-slate-300">
                            <span>Start at E</span>
                            <input
                              type="number"
                              min={1}
                              max={999}
                              value={videoStartEp}
                              onChange={(e) => setVideoStartEp(Math.max(1, Number(e.target.value) || 1))}
                              className="w-12 px-1.5 py-0.5 rounded-md text-[11px] font-mono bg-white/8 border border-white/15 text-white outline-none focus:border-[#92A0FF]"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => smartSortFiles("video")}
                            disabled={videoRows.length < 2}
                            title="Smart sort video files by episode number & name"
                            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border bg-white/6 border-white/15 text-slate-200 hover:bg-white/12 disabled:opacity-40 transition-colors"
                          >
                            <ArrowUpDown className="w-3 h-3" />
                            Smart Sort
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRenameExecute("video")}
                            disabled={executing || videoRows.length === 0}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 disabled:opacity-45 transition-all"
                          >
                            Rename Videos
                          </button>
                        </div>
                      </div>
                    </div>
                    {videoRows.length === 0 ? (
                      <div className="py-8 px-6 text-center text-xs text-slate-300/75">
                        {folderScan?.show_folder_exists
                          ? `No video files found in ${activeSeason === 0 ? "Specials" : `Season ${activeSeason}`} yet.`
                          : "Show folder does not exist yet — click Create Folder(s) above."}
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-500/10">{videoRows.map(renderFileRow)}</div>
                    )}
                  </div>

                  {/* TV Shows — Subtitles Box (independent Select All, Start at E, Smart Sort & Rename) */}
                  <div className={`${glassCard} rounded-2xl overflow-hidden flex flex-col`}>
                    <div className="grid grid-cols-[1fr_28px_1fr] items-center px-4 py-2 text-xs font-semibold border-b border-white/10 text-slate-200 bg-white/4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Subtitles className="w-3.5 h-3.5 text-indigo-300" />
                        <span>Subtitle Files ({subRows.length})</span>
                        {subRows.length > 0 && (() => {
                          const allChecked = showSubs.every((f) => !excludedShowPaths.has(f.path));
                          return (
                            <button
                              type="button"
                              onClick={() => setAllKindSelected("subtitle", !allChecked)}
                              className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-white/6 border border-white/15 text-slate-200 hover:bg-white/12 transition-colors"
                            >
                              {allChecked ? "Deselect all" : "Select all"}
                            </button>
                          );
                        })()}
                      </div>
                      <div />
                      <div className="flex items-center justify-between gap-2 pl-2 flex-wrap">
                        <span>Preview New Name</span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <label className="flex items-center gap-1 text-[11px] font-normal text-slate-300">
                            <span>Start at E</span>
                            <input
                              type="number"
                              min={1}
                              max={999}
                              value={subStartEp}
                              onChange={(e) => setSubStartEp(Math.max(1, Number(e.target.value) || 1))}
                              className="w-12 px-1.5 py-0.5 rounded-md text-[11px] font-mono bg-white/8 border border-white/15 text-white outline-none focus:border-[#92A0FF]"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => smartSortFiles("subtitle")}
                            disabled={subRows.length < 2}
                            title="Smart sort subtitle files by episode number & name"
                            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border bg-white/6 border-white/15 text-slate-200 hover:bg-white/12 disabled:opacity-40 transition-colors"
                          >
                            <ArrowUpDown className="w-3 h-3" />
                            Smart Sort
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRenameExecute("subtitle")}
                            disabled={executing || subRows.length === 0}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 disabled:opacity-45 transition-all"
                          >
                            Rename Subtitles
                          </button>
                        </div>
                      </div>
                    </div>
                    {subRows.length === 0 ? (
                      <div className="py-8 px-6 text-center text-xs text-slate-300/75">
                        {folderScan?.show_folder_exists
                          ? `No .srt subtitle files found in ${activeSeason === 0 ? "Specials" : `Season ${activeSeason}`} yet.`
                          : "Show folder does not exist yet — click Create Folder(s) above."}
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-500/10">{subRows.map(renderFileRow)}</div>
                    )}
                  </div>
                </div>
              );
            }

            // Movies mode — single Detected Files box with Smart Sort
            return (
              <div className={`${glassCard} rounded-2xl overflow-hidden flex flex-col`}>
                <div className="grid grid-cols-[1fr_28px_1fr] items-center px-4 py-2.5 text-xs font-semibold border-b border-white/10 text-slate-200 bg-white/4">
                  <div className="flex items-center gap-2">
                    <span>Detected Files</span>
                    {previewRows.length > 0 && (() => {
                      const allMoviePaths = [
                        ...movieVideos.map((f) => f.path),
                        ...movieSubs.map((f) => f.path),
                      ];
                      const allChecked = allMoviePaths.every((p) => !excludedMoviePaths.has(p));
                      return (
                        <button
                          type="button"
                          onClick={() => setAllKindSelected("all", !allChecked)}
                          className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-white/6 border border-white/15 text-slate-200 hover:bg-white/12 transition-colors"
                        >
                          {allChecked ? "Deselect all" : "Select all"}
                        </button>
                      );
                    })()}
                  </div>
                  <div />
                  <div className="flex items-center justify-between gap-2 pl-2">
                    <span>Preview New Name</span>
                    {previewRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          smartSortFiles("video");
                          smartSortFiles("subtitle");
                        }}
                        title="Smart sort detected files by name"
                        className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border bg-white/6 border-white/15 text-slate-200 hover:bg-white/12 transition-colors"
                      >
                        <ArrowUpDown className="w-3 h-3" />
                        Smart Sort
                      </button>
                    )}
                  </div>
                </div>

                {previewRows.length === 0 ? (
                  <div className="py-12 px-6 text-center space-y-2">
                    <Sparkles className="w-7 h-7 mx-auto text-[#C9BEFF]/80" />
                    <div className="text-sm font-medium">
                      {movieFolderExists
                        ? "No video or subtitle files found inside this movie folder yet"
                        : "Folder does not exist yet — click Create Folder above"}
                    </div>
                    <p className="text-xs max-w-md mx-auto text-slate-300/75">
                      JellySort automatically scans your library folders and lets you pick which detected files to rename.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-500/10">{previewRows.map(renderFileRow)}</div>
                )}
              </div>
            );
          })()}

          {/* Plain centered note below Detected Files when multiple SRTs exist */}
          {((mode === "movies" && selectedMovie) || (mode === "shows" && selectedShow)) &&
            previewRows.some((r) => r.multiSrtKey) && (
              <p className="text-center text-[11px] text-slate-300/75 -mt-1">
                Only the chosen SRT file will be renamed. The other SRT files will remain untouched
              </p>
            )}
        </div>

        {/* Stacked toast notifications with live countdown, 1.5s fade-out, and manual pink X */}
        {toasts.length > 0 && (
          <div className="px-6 pb-2 shrink-0 flex flex-col gap-1.5">
            {toasts.map((t) => (
              <div
                key={t.id}
                className={`rounded-xl px-3.5 py-2 text-xs font-medium flex items-center gap-2.5 border transition-opacity ease-out ${
                  t.fading ? "opacity-0 duration-[1500ms]" : "opacity-100 duration-200"
                } ${
                  t.type === "ok"
                    ? "bg-emerald-500/14 border-emerald-400/35 text-emerald-100"
                    : "bg-rose-500/14 border-rose-400/35 text-rose-100"
                }`}
              >
                <span
                  className={`shrink-0 font-mono text-[11px] px-1.5 py-0.5 rounded-md min-w-[34px] text-center ${
                    t.type === "ok"
                      ? "bg-emerald-400/20 text-emerald-300"
                      : "bg-rose-400/20 text-rose-300"
                  }`}
                >
                  {t.secondsLeft}s
                </span>
                {t.type === "ok" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                )}
                <span className="flex-1 min-w-0">{t.text}</span>
                <button
                  type="button"
                  onClick={() => dismissToastImmediate(t.id)}
                  title="Close notification"
                  className="shrink-0 p-1 rounded-md text-[#FFB8F5] hover:text-white hover:bg-[#FF8FE8]/25 transition-colors"
                >
                  <X className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Compact Bottom Action Bar */}
        <footer
          className="px-5 py-1.5 shrink-0 flex items-center justify-between gap-3 border-t border-white/10 bg-[#1a1536]/75"
          style={{ backdropFilter: "blur(20px)" }}
        >
          <div className="flex items-center gap-3 flex-wrap">
            {/* Toggleable Subtitle Language Menu (ON by default) */}
            <button
              type="button"
              onClick={() =>
                persistConfig({ ...config, show_lang_menu: !config.show_lang_menu })
              }
              title="Show or hide the subtitle language selector dropdown. When enabled, you can pick the language tag (like .en or .he) added to renamed .srt files."
              className="flex items-center gap-2 text-xs font-medium"
            >
              <span
                className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                  config.show_lang_menu
                    ? "bg-gradient-to-r from-[#6367FF] to-[#8494FF] justify-end"
                    : "bg-white/15 justify-start"
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white shadow-sm" />
              </span>
              <span className="text-slate-200">Language menu</span>
            </button>

            {config.show_lang_menu && (
              <LanguageDropdown
                selectedLang={config.subtitle_lang}
                pinnedLangs={config.pinned_langs}
                onSelect={(code) => persistConfig({ ...config, subtitle_lang: code })}
                onTogglePin={togglePinLanguage}
                onReorderPinned={(nextPinned) => persistConfig({ ...config, pinned_langs: nextPinned })}
                theme={config.theme}
              />
            )}

            <button
              type="button"
              onClick={() =>
                persistConfig({ ...config, include_default_tag: !config.include_default_tag })
              }
              title="Adds .default before .srt (e.g. Movie (2002).en.default.srt) so Jellyfin treats this subtitle as the default track."
              className="flex items-center gap-2 text-xs font-medium"
            >
              <span
                className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                  config.include_default_tag
                    ? "bg-gradient-to-r from-[#6367FF] to-[#8494FF] justify-end"
                    : "bg-white/15 justify-start"
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white shadow-sm" />
              </span>
              <span className={isDark ? "text-slate-200" : "text-slate-700"}>Add .default</span>
            </button>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {conflictCount > 0 && (
              <span className="text-xs text-rose-400 font-medium">
                {conflictCount} conflict{conflictCount > 1 ? "s" : ""} skipped
              </span>
            )}
            <button
              type="button"
              onClick={() => handleRenameExecute()}
              disabled={executing}
              className="px-5 py-2 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 shadow-lg shadow-[#6367FF]/30 transition-all disabled:opacity-60"
            >
              {executing ? "Renaming..." : "Rename Files"}
            </button>
          </div>
        </footer>
      </main>

      {showSettings && (
        <SettingsModal
          config={config}
          dataDir={dataDir}
          onSave={persistConfig}
          onOpenWelcome={() => setShowWelcome(true)}
          onClose={() => setShowSettings(false)}
          theme={config.theme}
        />
      )}

      {showWelcome && (
        <WelcomeModal
          onClose={handleCloseWelcome}
          onOpenSettings={() => setShowSettings(true)}
        />
      )}

      {/* High-res poster lightbox — contained inside the app window; any click closes it */}
      {enlargedPoster && (
        <div
          onClick={() => setEnlargedPoster(null)}
          className="fixed inset-0 z-[90] flex items-center justify-center p-8 bg-black/75 backdrop-blur-md cursor-zoom-out overflow-hidden"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setEnlargedPoster(null);
            }}
            title="Close (Esc)"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 border border-[#FFE1FD]/40 text-[#FFE1FD] hover:bg-[#FF8FE8]/30 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={enlargedPoster.url}
            alt={enlargedPoster.alt}
            className="max-w-full max-h-full w-auto h-auto object-contain rounded-2xl shadow-2xl shadow-black/70 border border-white/15"
            draggable={false}
          />
        </div>
      )}

      {showSpecialsModal && selectedShow && (
        <SpecialsModal
          showName={selectedShow.name}
          specials={specialsSeason?.episodes ?? []}
          onClose={() => setShowSpecialsModal(false)}
          theme={config.theme}
        />
      )}

      {undoPreview && (
        <UndoPreviewModal
          log={undoPreview}
          busy={undoBusy}
          onConfirm={handleConfirmUndo}
          onClose={() => setUndoPreview(null)}
        />
      )}

      <ContextMenu />

      {/* Floating pill following mouse while dragging a video/subtitle row */}
      {pointerDrag && (
        <div
          style={{
            left: pointerDrag.x + 14,
            top: pointerDrag.y - 14,
            backdropFilter: "blur(20px)",
          }}
          className="fixed z-[120] pointer-events-none flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#2a2254]/95 border border-[#FFE1FD]/55 shadow-2xl shadow-black/60 text-xs text-white max-w-sm"
        >
          {pointerDrag.kind === "video" ? (
            <Film className="w-3.5 h-3.5 shrink-0 text-[#92A0FF]" />
          ) : (
            <Subtitles className="w-3.5 h-3.5 shrink-0 text-[#FFE1FD]" />
          )}
          <span className="font-mono truncate">{pointerDrag.label}</span>
        </div>
      )}
    </div>
  );
}

export default App;
