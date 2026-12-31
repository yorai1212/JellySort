import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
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
  Image as ImageIcon,
  Info,
  ChevronDown,
  ZoomIn,
  Trash2,
} from "lucide-react";
import { Sidebar } from "./components/Sidebar";
import { LanguageDropdown } from "./components/LanguageDropdown";
import { SettingsModal } from "./components/SettingsModal";
import { SpecialsModal } from "./components/SpecialsModal";
import { UndoPreviewModal } from "./components/UndoPreviewModal";
import { ContextMenu } from "./components/ContextMenu";
import { ScrollExpandBar } from "./components/ScrollExpandBar";
import { WelcomeModal } from "./components/WelcomeModal";
import { PosterPickerModal } from "./components/PosterPickerModal";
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
  TvdbSeasonInfo,
  UndoLog,
  UpdateInfo,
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
  sanitizeWindowsName,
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
  sidebar_collapsed: true,
  mouse_back_enabled: false,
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
  details?: string[];
  expanded?: boolean;
  secondsLeft: number;
  fading: boolean;
}

const MOVIE_EXTRAS_FOLDERS = [
  "extras",
  "trailers",
  "behind the scenes",
  "deleted scenes",
  "featurettes",
  "interviews",
  "scenes",
  "shorts",
] as const;

function cleanFolderNameForSearch(raw: string): string {
  let s = raw
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[._]+/g, " ");
  s = s.replace(
    /\b(2160p|1080p|720p|480p|4k|uhd|hdr10\+?|hdr|dv|dolby|atmos|bluray|blu-ray|bdrip|brrip|web-?dl|webrip|hdtv|dvdrip|remux|x264|x265|h\.?264|h\.?265|hevc|av1|10bit|aac|dts|ac3|ddp?5\.?1|complete|series|season\s*\d+)\b.*$/i,
    " "
  );
  s = s.replace(/\b(19|20)\d{2}\b.*$/, " ");
  s = s.replace(/[-–—]+$/, " ").replace(/\s+/g, " ").trim();
  return s || raw.trim();
}

function basename(fullPath: string): string {
  const idx = Math.max(fullPath.lastIndexOf("\\"), fullPath.lastIndexOf("/"));
  return idx >= 0 ? fullPath.slice(idx + 1) : fullPath;
}

function formatSeasonFirstAirDate(season: TvdbSeasonInfo | null | undefined): string | null {
  if (!season || !season.episodes || season.episodes.length === 0) return null;
  const ep1 = season.episodes.find((e) => e.number === 1 && e.aired && e.aired.trim());
  const firstWithDate = ep1 ?? season.episodes.find((e) => Boolean(e.aired && e.aired.trim()));
  const raw = firstWithDate?.aired?.trim();
  if (!raw) return null;
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return raw;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(dt);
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
  const [existingMovieExtras, setExistingMovieExtras] = useState<string[]>([]);
  const [checkedMovieExtras, setCheckedMovieExtras] = useState<Set<string>>(new Set());
  const [identifyingMovieFolder, setIdentifyingMovieFolder] = useState<LocalLibraryItem | null>(null);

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
  const [identifyingShowFolder, setIdentifyingShowFolder] = useState<LocalLibraryItem | null>(null);
  const [renamingFolder, setRenamingFolder] = useState(false);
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

  const handleOpenBothLibraryFolders = async () => {
    const mRoot = config.movies_root.trim();
    const sRoot = config.shows_root.trim();
    if (!mRoot && !sRoot) {
      showToast("err", "Set your Movies and TV Shows folders in Settings first.");
      setShowSettings(true);
      return;
    }
    const targets: string[] = [];
    if (mRoot) targets.push(mRoot);
    if (sRoot && sRoot.toLowerCase() !== mRoot.toLowerCase()) targets.push(sRoot);
    for (const p of targets) {
      try {
        await invoke("cmd_open_in_explorer", { path: p });
      } catch (e) {
        showToast("err", String(e));
      }
    }
    if (!mRoot || !sRoot) {
      showToast(
        "ok",
        `Opened ${mRoot ? "Movies" : "TV Shows"} folder. Set your ${mRoot ? "TV Shows" : "Movies"} folder in Settings to open both.`,
        8
      );
    }
  };

  const handleRevealFileInFolder = async (path: string) => {
    if (!path) return;
    try {
      await invoke("cmd_reveal_in_folder", { path });
    } catch (e) {
      showToast("err", String(e));
    }
  };

  const handleRequestTrashMediaFile = (path: string, name: string) => {
    if (!path) return;
    setPendingTrashFile({ path, name });
  };

  const handleConfirmTrashMediaFile = async () => {
    if (!pendingTrashFile || trashingFile) return;
    const { path, name } = pendingTrashFile;
    setTrashingFile(true);
    try {
      await invoke("cmd_trash_file", { path });
      setPendingTrashFile(null);
      // Clean up any local selection referencing the deleted file
      if (selectedMovieSrt === path) setSelectedMovieSrt(null);
      setTwoPartPaths((prev) => {
        if (!prev.has(path)) return prev;
        const next = new Set(prev);
        next.delete(path);
        return next;
      });
      const currentExcluded =
        mode === "movies" ? new Set(excludedMoviePaths) : new Set(excludedShowPaths);
      currentExcluded.delete(path);

      if (mode === "movies" && selectedMovie) {
        await scanMovieFolderAndFiles(selectedMovie, config.movies_root, currentExcluded);
      } else if (mode === "shows" && selectedShow) {
        await scanActiveSeasonFiles(folderScan, activeSeason, currentExcluded);
      }
      refreshLibraryLists(config);
      showToast("ok", `Moved "${name}" to Trash.`, 10, [
        `Sent to Recycle Bin / Trash (not permanently deleted):`,
        path,
      ]);
    } catch (e) {
      setPendingTrashFile(null);
      showToast("err", String(e), 15, [String(e)]);
    } finally {
      setTrashingFile(false);
    }
  };

  // Conflict check, execution, modals, toast
  const [conflicts, setConflicts] = useState<Set<string>>(new Set());
  const [executing, setExecuting] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [scanningFiles, setScanningFiles] = useState(false);
  const [showSpecialsModal, setShowSpecialsModal] = useState(false);
  const [pendingTrashFile, setPendingTrashFile] = useState<{ path: string; name: string } | null>(null);
  const [trashingFile, setTrashingFile] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdCounter = useRef(0);
  // Session-only per-episode unblur state (never persisted to disk!)
  const [revealedEpisodes, setRevealedEpisodes] = useState<Set<string>>(new Set());
  // High-res poster lightbox modal with scroll-to-zoom (clamped >= 1x) & pan when zoomed
  const [enlargedPoster, setEnlargedPoster] = useState<{ url: string; alt: string } | null>(null);
  const [posterZoom, setPosterZoom] = useState(1);
  const [posterPan, setPosterPan] = useState({ x: 0, y: 0 });
  const [posterQuickZoomReturn, setPosterQuickZoomReturn] = useState<{
    zoom: number;
    pan: { x: number; y: number };
  } | null>(null);
  const [isPanningPoster, setIsPanningPoster] = useState(false);
  const contextMenuOpenRef = useRef(false);
  const suppressNextLightboxCloseRef = useRef(false);
  const handleContextMenuOpenChange = useCallback((open: boolean) => {
    contextMenuOpenRef.current = open;
  }, []);
  const posterPanDragRef = useRef<{
    active: boolean;
    startedOnImage: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  }>({ active: false, startedOnImage: false, startX: 0, startY: 0, origX: 0, origY: 0, moved: false });

  // Silent GitHub update pill (stays invisible unless a strictly newer release exists)
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  // Alternate official poster picker modal
  const [posterPicker, setPosterPicker] = useState<{
    kind: "movie" | "show";
    id: number;
    title: string;
    cacheKey: string;
    sourceLabel: "TMDb" | "TVDb";
    currentUrl: string | null;
    posters: string[];
    loading: boolean;
    resetting: boolean;
    error: string | null;
  } | null>(null);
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

  const openEnlargedPoster = (url: string, alt: string) => {
    setPosterZoom(1);
    setPosterPan({ x: 0, y: 0 });
    setPosterQuickZoomReturn(null);
    setEnlargedPoster({ url, alt });
  };

  const handleTogglePosterQuickZoom = () => {
    if (posterQuickZoomReturn !== null) {
      setPosterZoom(posterQuickZoomReturn.zoom);
      setPosterPan(posterQuickZoomReturn.pan);
      setPosterQuickZoomReturn(null);
    } else {
      const nextZoom = Math.min(4, Math.round((posterZoom + 1) * 100) / 100);
      if (nextZoom <= posterZoom) return;
      setPosterQuickZoomReturn({ zoom: posterZoom, pan: { ...posterPan } });
      setPosterZoom(nextZoom);
    }
  };

  const handleSavePosterImage = async (url: string, suggestedName: string) => {
    try {
      const extMatch = suggestedName.match(/\.([a-z0-9]+)$/i);
      const primaryExt = extMatch ? extMatch[1].toLowerCase() : "jpg";
      const extList = Array.from(new Set([primaryExt, "jpg", "jpeg", "png", "webp"]));
      const chosenPath = await save({
        title: "Save poster image",
        defaultPath: suggestedName,
        filters: [
          {
            name: "Image",
            extensions: extList,
          },
        ],
      });
      if (!chosenPath) return;
      await invoke("cmd_download_image_to", {
        url,
        destPath: chosenPath,
      });
      showToast("ok", `Saved poster: ${basename(chosenPath)}`, 8, [
        `Saved to: ${chosenPath}`,
      ]);
    } catch (e) {
      showToast("err", `Failed to save poster: ${e}`, 12, [String(e)]);
    }
  };

  const openPosterPicker = async (
    kind: "movie" | "show",
    id: number,
    title: string,
    currentUrl: string | null
  ) => {
    const cacheKey = `${kind}-${id}`;
    const sourceLabel = kind === "movie" ? "TMDb" : "TVDb";
    setPosterPicker({
      kind,
      id,
      title,
      cacheKey,
      sourceLabel,
      currentUrl,
      posters: [],
      loading: true,
      resetting: false,
      error: null,
    });
    try {
      const urls =
        kind === "movie"
          ? await invoke<string[]>("cmd_get_movie_posters", { movieId: id })
          : await invoke<string[]>("cmd_get_show_posters", { showId: id });
      setPosterPicker((prev) =>
        prev && prev.cacheKey === cacheKey
          ? { ...prev, posters: urls, loading: false }
          : prev
      );
    } catch (e) {
      setPosterPicker((prev) =>
        prev && prev.cacheKey === cacheKey
          ? { ...prev, error: String(e), loading: false }
          : prev
      );
    }
  };

  const handleSelectCustomPoster = (url: string) => {
    if (!posterPicker) return;
    const { cacheKey, title, sourceLabel } = posterPicker;
    cachePoster(cacheKey, url);
    if (cacheKey.startsWith("movie-")) {
      const id = Number(cacheKey.slice(6));
      setSelectedMovie((prev) => (prev && prev.id === id ? { ...prev, poster_url: url } : prev));
    } else if (cacheKey.startsWith("show-")) {
      const id = Number(cacheKey.slice(5));
      setSelectedShow((prev) => (prev && prev.id === id ? { ...prev, poster_url: url } : prev));
    }
    setPosterPicker(null);
    showToast("ok", `Updated poster for ${title}.`, 6, [
      `Source: ${sourceLabel} alternate poster`,
      "Saved to JellySort's local poster cache (data/posters).",
    ]);
  };

  const handleResetPosterToDefault = async () => {
    if (!posterPicker) return;
    const { kind, id, cacheKey, title, sourceLabel } = posterPicker;
    setPosterPicker((prev) => (prev ? { ...prev, resetting: true, error: null } : prev));
    try {
      let defaultUrl: string | null = null;
      if (kind === "movie") {
        defaultUrl = await invoke<string | null>("cmd_fetch_movie_poster", { movieId: id });
      } else {
        const details = await invoke<ShowDetails>("cmd_get_show_details", { showId: id });
        defaultUrl = details.poster_url;
      }
      if (!defaultUrl) {
        setPosterPicker((prev) =>
          prev ? { ...prev, resetting: false, error: `No automatic default poster found on ${sourceLabel}.` } : prev
        );
        return;
      }
      cachePoster(cacheKey, defaultUrl);
      if (kind === "movie") {
        setSelectedMovie((prev) =>
          prev && prev.id === id ? { ...prev, poster_url: defaultUrl } : prev
        );
      } else {
        setSelectedShow((prev) =>
          prev && prev.id === id ? { ...prev, poster_url: defaultUrl } : prev
        );
      }
      setPosterPicker(null);
      showToast("ok", `Reverted ${title} to automatic ${sourceLabel} poster.`, 6, [
        `Fetched official default poster from ${sourceLabel}.`,
      ]);
    } catch (e) {
      setPosterPicker((prev) =>
        prev ? { ...prev, resetting: false, error: String(e) } : prev
      );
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

  const showToast = (type: "ok" | "err", text: string, seconds = 20, details?: string[]) => {
    const id = ++toastIdCounter.current;
    const cleanDetails = details && details.length > 0 ? details : undefined;
    setToasts((prev) => [
      ...prev,
      { id, type, text, details: cleanDetails, expanded: false, secondsLeft: seconds, fading: false },
    ]);
  };

  const toggleToastDetails = (id: number) => {
    setToasts((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              expanded: !t.expanded,
              // If user opens details right as it starts fading, pause & rescue it cleanly
              fading: !t.expanded ? false : t.fading,
              secondsLeft: !t.expanded && t.secondsLeft < 5 ? 5 : t.secondsLeft,
            }
          : t
      )
    );
  };

  const dismissToastImmediate = (id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  // Single 1-second tick updates all stacked toast timers (pauses any toast whose Details drawer is open)
  const hasActiveToasts = toasts.some((t) => !t.fading && !t.expanded);
  useEffect(() => {
    if (!hasActiveToasts) return;
    const interval = window.setInterval(() => {
      setToasts((prev) =>
        prev.map((t) => {
          if (t.fading || t.expanded) return t;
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
    const updatedNames: string[] = [];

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
              updatedNames.push(`${m.title} (${m.year}) — TMDb default poster`);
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
              updatedNames.push(`${s.title} (${s.year}) — TVDb default poster`);
            }
          } catch {
            // keep going on individual errors
          }
        }
      }
      if (force) {
        const label =
          scope === "movies" ? "movie" : scope === "shows" ? "TV show" : "cached";
        showToast("ok", `Updated ${updated} ${label} poster(s).`, 5, updatedNames);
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
        invoke<UpdateInfo | null>("cmd_check_github_update")
          .then((info) => {
            if (info) setUpdateInfo(info);
          })
          .catch(() => {});
      } catch (e) {
        console.error(e);
      }
    })();
  }, []);

  // Block external file/image drag-and-drop cleanly (prevents WebView2/WebKitGTK "Copy" cursor & navigation)
  useEffect(() => {
    const blockDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "none";
      }
    };
    const blockDrop = (e: DragEvent) => {
      e.preventDefault();
    };
    window.addEventListener("dragover", blockDragOver);
    window.addEventListener("drop", blockDrop);
    return () => {
      window.removeEventListener("dragover", blockDragOver);
      window.removeEventListener("drop", blockDrop);
    };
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
        const [files, extras] = await Promise.all([
          invoke<LocalMediaFile[]>("cmd_list_media_files", { paths: [path] }),
          invoke<string[]>("cmd_scan_movie_extras", { movieFolderPath: path }),
        ]);
        const vids = files.filter((f) => f.kind === "video");
        const subs = files.filter((f) => f.kind === "subtitle");
        setMovieVideos(vids);
        setMovieSubs(subs);
        setExistingMovieExtras(extras);
        setCheckedMovieExtras(new Set(extras));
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
        setExistingMovieExtras([]);
        setCheckedMovieExtras(new Set());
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
    const cacheKey = `movie-${item.id}`;
    const existingCached = posterCache[cacheKey];
    const effectivePoster = existingCached || item.poster_url;
    setSelectedMovie({ ...item, poster_url: effectivePoster });
    setMovieResults([]);
    if (!existingCached && item.poster_url) {
      cachePoster(cacheKey, item.poster_url);
    }
  };

  // Click an existing matched local Movie folder (has BOTH year & tmdbid) -> NEVER guesses!
  const handleOpenLocalMovie = async (item: LocalLibraryItem) => {
    if (!item.year || !item.db_id) return;
    const cacheKey = `movie-${item.db_id}`;
    const existingCached = posterCache[cacheKey];
    let movieObj: MovieSearchResult = {
      id: item.db_id,
      title: item.title,
      year: item.year,
      poster_url: existingCached ?? null,
      overview: "",
    };
    if (config.tmdb_api_key.trim()) {
      try {
        const res = await invoke<MovieSearchResult[]>("cmd_search_movies", { query: item.title });
        const exact = res.find((r) => r.id === item.db_id);
        if (exact) {
          movieObj = { ...exact, poster_url: existingCached || exact.poster_url };
          if (!existingCached && exact.poster_url) {
            cachePoster(cacheKey, exact.poster_url);
          }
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
      const cacheKey = `show-${details.id}`;
      const existingCached = posterCache[cacheKey];
      const effectivePoster = existingCached || details.poster_url || item.poster_url;
      setSelectedShow({ ...details, poster_url: effectivePoster });
      if (!existingCached && effectivePoster) {
        cachePoster(cacheKey, effectivePoster);
      }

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
    const basePath =
      movieFolderExists && movieFolderPath ? movieFolderPath : joinPath(config.movies_root, folderName);
    const dirsToCreate: string[] = [basePath];
    checkedMovieExtras.forEach((extra) => dirsToCreate.push(joinPath(basePath, extra)));

    setCreatingFolder(true);
    try {
      const res = await invoke<ExecuteRenameResult>("cmd_execute_renames", {
        operations: [],
        createDirs: dirsToCreate,
      });
      setHasUndo(await invoke<boolean>("cmd_has_undo"));
      if (res.errors.length > 0) {
        showToast("err", res.errors[0], 20, res.errors);
      } else {
        showToast(
          "ok",
          res.created_dirs_count > 0
            ? `Created ${res.created_dirs_count} folder(s) for ${selectedMovie.title}.`
            : `All selected folders already exist for ${selectedMovie.title}.`,
          20,
          dirsToCreate.map((d) => `Folder: ${d}`)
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

  const toggleMovieExtra = (extra: string) => {
    setCheckedMovieExtras((prev) => {
      const next = new Set(prev);
      if (next.has(extra)) next.delete(extra);
      else next.add(extra);
      return next;
    });
  };

  const handleStartIdentifyMovie = (item: LocalLibraryItem) => {
    if (!config.tmdb_api_key.trim()) {
      showToast("err", "Add your TMDb API key in Settings first to identify this movie.");
      setShowSettings(true);
      return;
    }
    const cleaned = cleanFolderNameForSearch(item.folder_name);
    setIdentifyingMovieFolder(item);
    setSelectedMovie(null);
    setMovieQuery(cleaned);
    if (cleaned.length < 2) {
      runMovieSearch(cleaned, true);
    }
  };

  const handleStartIdentifyShow = (item: LocalLibraryItem) => {
    if (!config.tvdb_api_key.trim()) {
      showToast("err", "Add your TVDb API key in Settings first to identify this TV show.");
      setShowSettings(true);
      return;
    }
    const cleaned = cleanFolderNameForSearch(item.folder_name);
    setIdentifyingShowFolder(item);
    setSelectedShow(null);
    setShowQuery(cleaned);
    if (cleaned.length < 2) {
      runShowSearch(cleaned, true);
    }
  };

  const handleRenameIdentifiedMovieFolder = async () => {
    if (!identifyingMovieFolder || !selectedMovie) return;
    const newFolderName = formatMovieFolder(selectedMovie.title, selectedMovie.year, selectedMovie.id);
    const oldFolderName = identifyingMovieFolder.folder_name;
    setRenamingFolder(true);
    try {
      const newPath = await invoke<string>("cmd_rename_folder", {
        sourcePath: identifyingMovieFolder.folder_path,
        newFolderName,
      });
      setHasUndo(await invoke<boolean>("cmd_has_undo"));
      setIdentifyingMovieFolder(null);
      await scanMovieFolderAndFiles(selectedMovie, config.movies_root);
      await refreshLibraryLists(config);
      showToast("ok", `Renamed folder to "${newFolderName}".`, 12, [
        `${oldFolderName}  →  ${newFolderName}`,
        newPath,
      ]);
    } catch (e) {
      showToast("err", String(e), 15, [String(e)]);
    } finally {
      setRenamingFolder(false);
    }
  };

  const handleRenameIdentifiedShowFolder = async () => {
    if (!identifyingShowFolder || !selectedShow) return;
    const newFolderName = formatShowFolder(selectedShow.name, selectedShow.year, selectedShow.id);
    const oldFolderName = identifyingShowFolder.folder_name;
    setRenamingFolder(true);
    try {
      const newPath = await invoke<string>("cmd_rename_folder", {
        sourcePath: identifyingShowFolder.folder_path,
        newFolderName,
      });
      setHasUndo(await invoke<boolean>("cmd_has_undo"));
      setIdentifyingShowFolder(null);
      const scan = await invoke<ExistingFoldersScan>("cmd_scan_show_folders", {
        showsRoot: config.shows_root,
        folderName: newFolderName,
        tvdbId: selectedShow.id,
      });
      setFolderScan(scan);
      setCheckedSeasons(new Set<number>(scan.existing_seasons));
      setIncludeSpecials(scan.specials_exists);
      const firstExisting = scan.existing_seasons[0];
      const targetSeason = firstExisting ?? activeSeason;
      setActiveSeason(targetSeason);
      await scanActiveSeasonFiles(scan, targetSeason);
      await refreshLibraryLists(config);
      showToast("ok", `Renamed folder to "${newFolderName}".`, 12, [
        `${oldFolderName}  →  ${newFolderName}`,
        newPath,
      ]);
    } catch (e) {
      showToast("err", String(e), 15, [String(e)]);
    } finally {
      setRenamingFolder(false);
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
        showToast("err", res.errors[0], 20, res.errors);
      } else {
        showToast(
          "ok",
          res.created_dirs_count > 0
            ? `Created ${res.created_dirs_count} folder(s) for ${selectedShow.name}.`
            : `All selected folders already exist for ${selectedShow.name}.`,
          20,
          dirsToCreate.map((d) => `Folder: ${d}`)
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
    const count =
      mode === "movies"
        ? kind === "video"
          ? movieVideos.length
          : movieSubs.length
        : kind === "video"
        ? showVideos.length
        : showSubs.length;
    showToast("ok", `Smart-sorted ${kind === "video" ? "video" : "subtitle"} files.`, 5, [
      `Ordered ${count} ${kind} file(s) by detected episode number and natural filename order.`,
    ]);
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
        const detailLines = [
          ...res.errors.map((err) => `Issue: ${err}`),
          ...(res.moved_count > 0
            ? [`Completed ${res.moved_count} other rename(s) before/around the issue.`]
            : ["No files were changed (all staged moves rolled back safely)."]),
        ];
        showToast(
          "err",
          `Done with ${res.errors.length} issue(s): ${res.errors[0]}`,
          20,
          detailLines
        );
      } else {
        const renameDetails = ops.map(
          (op) => `${basename(op.source)}  →  ${basename(op.destination)}`
        );
        showToast("ok", `Renamed ${res.moved_count} file(s).`, 20, renameDetails);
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
    const previewSnapshot = undoPreview;
    setUndoBusy(true);
    try {
      const res = await invoke<ExecuteRenameResult>("cmd_undo_selected", {
        selectedMoveIndices,
        selectedDirIndices,
      });
      setHasUndo(await invoke<boolean>("cmd_has_undo"));
      setUndoPreview(null);
      if (res.errors.length > 0) {
        showToast(
          "err",
          `Undo had ${res.errors.length} issue(s): ${res.errors[0]}`,
          20,
          res.errors
        );
      } else {
        const undoDetails: string[] = [];
        if (previewSnapshot) {
          selectedMoveIndices.forEach((idx) => {
            const m = previewSnapshot.moves[idx];
            if (m) {
              undoDetails.push(`Restored: ${basename(m.destination)}  →  ${basename(m.source)}`);
            }
          });
          selectedDirIndices.forEach((idx) => {
            const d = previewSnapshot.created_dirs[idx];
            if (d) {
              undoDetails.push(`Removed empty folder: ${d}`);
            }
          });
        }
        showToast(
          "ok",
          `Restored ${res.moved_count} file(s) and removed ${res.created_dirs_count} empty folder(s).`,
          20,
          undoDetails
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
    setIdentifyingMovieFolder(null);
    setMovieQuery("");
    setMovieResults([]);
    setMovieFolderExists(false);
    setMovieFolderPath("");
    setMovieVideos([]);
    setMovieSubs([]);
    setExistingMovieExtras([]);
    setCheckedMovieExtras(new Set());
    setSelectedMovieSrt(null);
    setExcludedMoviePaths(new Set());
    setMovieSearchError(null);
  };

  const handleBackToMainShow = () => {
    setSelectedShow(null);
    setIdentifyingShowFolder(null);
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

  // Shared one-step-back navigation (used by Esc, Mouse Back button, BrowserBack, and Alt+Left)
  const goBackOneStep = () => {
    if (enlargedPoster) setEnlargedPoster(null);
    else if (pendingTrashFile && !trashingFile) setPendingTrashFile(null);
    else if (showWelcome) handleCloseWelcome();
    else if (posterPicker) setPosterPicker(null);
    else if (undoPreview) setUndoPreview(null);
    else if (showSpecialsModal) setShowSpecialsModal(false);
    else if (showSettings) setShowSettings(false);
    else if (
      mode === "movies" &&
      (selectedMovie || movieResults.length > 0 || movieQuery.trim() !== "" || identifyingMovieFolder)
    ) {
      handleBackToMainMovie();
    } else if (
      mode === "shows" &&
      (selectedShow || showResults.length > 0 || showQuery.trim() !== "" || identifyingShowFolder)
    ) {
      handleBackToMainShow();
    }
  };

  // Keyboard & Mouse Back button shortcuts (Esc / Mouse Back / BrowserBack / Alt+Left; Ctrl+Z for Undo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

      if (e.key === "Escape" || (e.altKey && e.key === "ArrowLeft")) {
        if (e.key !== "Escape") e.preventDefault();
        goBackOneStep();
      } else if (e.key === "BrowserBack") {
        e.preventDefault();
        if (config.mouse_back_enabled) {
          goBackOneStep();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !inInput) {
        if (hasUndo && !undoBusy && !undoPreview) {
          e.preventDefault();
          handleOpenUndoPreview();
        }
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      // button === 3 is the side Mouse Back button (XBUTTON1); button === 4 is Forward (XBUTTON2)
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        e.stopPropagation();
        if (config.mouse_back_enabled) {
          goBackOneStep();
        }
      } else if (e.button === 4) {
        e.preventDefault();
      }
    };

    const onAuxClick = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("mouseup", onMouseUp, true);
    window.addEventListener("auxclick", onAuxClick, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("mouseup", onMouseUp, true);
      window.removeEventListener("auxclick", onAuxClick, true);
    };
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

  const renderMatchedMovieCard = (m: LocalLibraryItem) => {
    const cachedPoster = m.db_id ? posterCache[`movie-${m.db_id}`] : undefined;
    return (
      <button
        key={m.folder_path}
        type="button"
        data-open-folder-path={m.folder_path}
        onClick={() => handleOpenLocalMovie(m)}
        className="flex items-start gap-2.5 p-2.5 rounded-xl text-left border bg-white/5 border-[#D3C9FF]/22 hover:border-[#FFE1FD]/65 hover:bg-[#7276FF]/24 transition-all"
      >
        {cachedPoster ? (
          <img
            src={cachedPoster}
            alt={m.title}
            draggable={false}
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
            {m.video_count} {m.video_count === 1 ? "video" : "videos"} • {m.subtitle_count}{" "}
            {m.subtitle_count === 1 ? "sub" : "subs"}
          </div>
        </div>
      </button>
    );
  };

  const renderUnmatchedMovieCard = (m: LocalLibraryItem) => (
    <button
      key={m.folder_path}
      type="button"
      data-open-folder-path={m.folder_path}
      onClick={() => handleStartIdentifyMovie(m)}
      className="group flex flex-col items-start text-left p-3 rounded-xl border bg-white/4 border-[#FFE1FD]/22 hover:border-[#FFE1FD]/70 hover:bg-[#7276FF]/22 transition-all cursor-pointer"
      title="Click to search TMDb and rename this folder to Jellyfin format (right-click to open folder)"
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
      <div className="text-[10px] mt-1 text-[#FFE1FD]/75 group-hover:text-white transition-colors">
        No year / TMDb ID • Click to identify
      </div>
    </button>
  );

  const renderMatchedShowCard = (s: LocalLibraryItem) => {
    const cachedPoster = s.db_id ? posterCache[`show-${s.db_id}`] : undefined;
    return (
      <button
        key={s.folder_path}
        type="button"
        data-open-folder-path={s.folder_path}
        onClick={() => handleOpenLocalShow(s)}
        className="flex items-start gap-2.5 p-2.5 rounded-xl text-left border bg-white/5 border-[#D3C9FF]/22 hover:border-[#FFE1FD]/65 hover:bg-[#7276FF]/24 transition-all"
      >
        {cachedPoster ? (
          <img
            src={cachedPoster}
            alt={s.title}
            draggable={false}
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
            {s.video_count} {s.video_count === 1 ? "video" : "videos"} • {s.subtitle_count}{" "}
            {s.subtitle_count === 1 ? "sub" : "subs"}
          </div>
        </div>
      </button>
    );
  };

  const renderUnmatchedShowCard = (s: LocalLibraryItem) => (
    <button
      key={s.folder_path}
      type="button"
      data-open-folder-path={s.folder_path}
      onClick={() => handleStartIdentifyShow(s)}
      className="group flex flex-col items-start text-left p-3 rounded-xl border bg-white/4 border-[#FFE1FD]/22 hover:border-[#FFE1FD]/70 hover:bg-[#7276FF]/22 transition-all cursor-pointer"
      title="Click to search TVDb and rename this folder to Jellyfin format (right-click to open folder)"
    >
      <div className="flex items-center justify-between w-full mb-1">
        <AlertTriangle className="w-4 h-4 text-[#FFE1FD]/85" />
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-slate-300">
          {s.season_count} {s.season_count === 1 ? "folder" : "folders"}
        </span>
      </div>
      <div className="text-[10px] text-slate-300/75 mb-1">
        {s.video_count} {s.video_count === 1 ? "video" : "videos"} • {s.subtitle_count}{" "}
        {s.subtitle_count === 1 ? "sub" : "subs"}
      </div>
      <div className="text-sm font-medium leading-snug line-clamp-2 w-full">
        {s.folder_name}
      </div>
      <div className="text-[10px] mt-1 text-[#FFE1FD]/75 group-hover:text-white transition-colors">
        No year / TVDb ID • Click to identify
      </div>
    </button>
  );

  const glassCard = isDark ? "fin-glass-dark" : "fin-glass-light";
  const conflictCount = previewRows.filter((r) => !r.excluded && r.hasConflict).length;
  const hasActiveSelection =
    (mode === "movies" && Boolean(selectedMovie)) || (mode === "shows" && Boolean(selectedShow));
  const pendingVideoCount = previewRows.filter(
    (r) =>
      r.source.kind === "video" &&
      !r.excluded &&
      !r.hasConflict &&
      r.source.path !== r.destination
  ).length;
  const pendingSubCount = previewRows.filter(
    (r) =>
      r.source.kind === "subtitle" &&
      !r.excluded &&
      !r.hasConflict &&
      r.source.path !== r.destination
  ).length;
  const pendingAllCount = pendingVideoCount + pendingSubCount;
  const allActiveReady =
    hasActiveSelection &&
    pendingAllCount === 0 &&
    previewRows.length > 0 &&
    previewRows.some((r) => r.alreadyReady);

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
        canOpenBothFolders={Boolean(config.movies_root.trim() || config.shows_root.trim())}
        onOpenBothFolders={handleOpenBothLibraryFolders}
        collapsed={config.sidebar_collapsed ?? true}
        onToggleCollapse={() =>
          persistConfig({
            ...config,
            sidebar_collapsed: !(config.sidebar_collapsed ?? true),
          })
        }
        updateInfo={updateInfo}
        onOpenUpdate={() => updateInfo && openExternalUrl(updateInfo.url)}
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
        <div className="flex-1 overflow-y-auto fin-scroll fin-scroll-stable px-6 pb-4 space-y-3.5 min-h-0">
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

          {/* Active "Identify local folder" banner while picking a match from search */}
          {mode === "movies" && identifyingMovieFolder && !selectedMovie && (
            <div className="rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs border bg-[#6367FF]/18 border-[#92A0FF]/45 text-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <Search className="w-4 h-4 shrink-0 text-[#FFE1FD]" />
                <span className="truncate">
                  Identifying local folder:{" "}
                  <strong className="font-mono text-[#FFE1FD]">
                    {identifyingMovieFolder.folder_name}
                  </strong>{" "}
                  — pick the matching movie below to rename it to Jellyfin format.
                </span>
              </div>
              <button
                type="button"
                onClick={handleBackToMainMovie}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/18 text-white font-medium transition-colors"
              >
                Cancel
              </button>
            </div>
          )}

          {mode === "shows" && identifyingShowFolder && !selectedShow && (
            <div className="rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs border bg-[#6367FF]/18 border-[#92A0FF]/45 text-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <Search className="w-4 h-4 shrink-0 text-[#FFE1FD]" />
                <span className="truncate">
                  Identifying local folder:{" "}
                  <strong className="font-mono text-[#FFE1FD]">
                    {identifyingShowFolder.folder_name}
                  </strong>{" "}
                  — pick the matching TV show below to rename it to Jellyfin format.
                </span>
              </div>
              <button
                type="button"
                onClick={handleBackToMainShow}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/18 text-white font-medium transition-colors"
              >
                Cancel
              </button>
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
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(config.mouse_back_enabled)}
                      onClick={() =>
                        persistConfig({
                          ...config,
                          mouse_back_enabled: !config.mouse_back_enabled,
                        })
                      }
                      title="Enable or disable using your mouse's side Back button to go back one screen (off by default)"
                      className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-medium bg-white/6 border border-white/15 text-slate-200 hover:bg-white/12 transition-colors"
                    >
                      <span
                        className={`w-7 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center ${
                          config.mouse_back_enabled
                            ? "bg-gradient-to-r from-[#6367FF] to-[#8494FF]"
                            : "bg-white/20"
                        }`}
                      >
                        <span
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            config.mouse_back_enabled ? "translate-x-3" : "translate-x-0"
                          }`}
                        />
                      </span>
                      <span>Mouse back</span>
                    </button>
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
                          onClick={() => openInExplorer(config.movies_root)}
                          title="Open your Movies library folder"
                          className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-white/6 text-slate-200 border border-white/15 hover:bg-white/12 hover:text-white transition-colors"
                        >
                          <FolderOpen className="w-3 h-3" />
                          Open Movies folder
                        </button>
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
                  <>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
                      {matchedLibraryMovies.slice(0, 20).map(renderMatchedMovieCard)}
                    </div>
                    {matchedLibraryMovies.length > 20 && (
                      <div
                        className={`grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          expandMovies ? "grid-rows-[1fr]" : "grid-rows-[0fr] pointer-events-none"
                        }`}
                      >
                        <div className="overflow-hidden min-h-0">
                          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 pt-2.5">
                            {matchedLibraryMovies.slice(20).map(renderMatchedMovieCard)}
                          </div>
                        </div>
                      </div>
                    )}
                  </>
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
                    {unmatchedLibraryMovies.slice(0, 20).map(renderUnmatchedMovieCard)}
                  </div>
                  {unmatchedLibraryMovies.length > 20 && (
                    <div
                      className={`grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        expandUnmatchedMovies ? "grid-rows-[1fr]" : "grid-rows-[0fr] pointer-events-none"
                      }`}
                    >
                      <div className="overflow-hidden min-h-0">
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 pt-2.5">
                          {unmatchedLibraryMovies.slice(20).map(renderUnmatchedMovieCard)}
                        </div>
                      </div>
                    </div>
                  )}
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
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(config.mouse_back_enabled)}
                      onClick={() =>
                        persistConfig({
                          ...config,
                          mouse_back_enabled: !config.mouse_back_enabled,
                        })
                      }
                      title="Enable or disable using your mouse's side Back button to go back one screen (off by default)"
                      className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-medium bg-white/6 border border-white/15 text-slate-200 hover:bg-white/12 transition-colors"
                    >
                      <span
                        className={`w-7 h-4 rounded-full p-0.5 transition-colors duration-200 flex items-center ${
                          config.mouse_back_enabled
                            ? "bg-gradient-to-r from-[#6367FF] to-[#8494FF]"
                            : "bg-white/20"
                        }`}
                      >
                        <span
                          className={`w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            config.mouse_back_enabled ? "translate-x-3" : "translate-x-0"
                          }`}
                        />
                      </span>
                      <span>Mouse back</span>
                    </button>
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
                          onClick={() => openInExplorer(config.shows_root)}
                          title="Open your TV Shows library folder"
                          className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-white/6 text-slate-200 border border-white/15 hover:bg-white/12 hover:text-white transition-colors"
                        >
                          <FolderOpen className="w-3 h-3" />
                          Open TV Shows folder
                        </button>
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
                  <>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
                      {matchedLibraryShows.slice(0, 20).map(renderMatchedShowCard)}
                    </div>
                    {matchedLibraryShows.length > 20 && (
                      <div
                        className={`grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          expandShows ? "grid-rows-[1fr]" : "grid-rows-[0fr] pointer-events-none"
                        }`}
                      >
                        <div className="overflow-hidden min-h-0">
                          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 pt-2.5">
                            {matchedLibraryShows.slice(20).map(renderMatchedShowCard)}
                          </div>
                        </div>
                      </div>
                    )}
                  </>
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
                    {unmatchedLibraryShows.slice(0, 20).map(renderUnmatchedShowCard)}
                  </div>
                  {unmatchedLibraryShows.length > 20 && (
                    <div
                      className={`grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        expandUnmatchedShows ? "grid-rows-[1fr]" : "grid-rows-[0fr] pointer-events-none"
                      }`}
                    >
                      <div className="overflow-hidden min-h-0">
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 pt-2.5">
                          {unmatchedLibraryShows.slice(20).map(renderUnmatchedShowCard)}
                        </div>
                      </div>
                    </div>
                  )}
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
                        draggable={false}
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
                        draggable={false}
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
            <>
              <div className={`${glassCard} rounded-2xl p-4 flex items-center gap-5`}>
              {selectedMovie.poster_url ? (
                <button
                  type="button"
                  onClick={() =>
                    openEnlargedPoster(
                      getHighResPosterUrl(selectedMovie.poster_url!),
                      selectedMovie.title
                    )
                  }
                  title="Click to enlarge poster"
                  className="shrink-0 w-[72px] h-[108px] rounded-xl overflow-hidden shadow-lg hover:ring-2 hover:ring-[#FFE1FD]/70 transition-all cursor-zoom-in"
                >
                  <img
                    src={selectedMovie.poster_url}
                    alt={selectedMovie.title}
                    draggable={false}
                    className="w-full h-full object-cover"
                  />
                </button>
              ) : (
                <div className="w-[72px] h-[108px] rounded-xl bg-slate-700/40 flex items-center justify-center shrink-0">
                  <Film className="w-7 h-7 opacity-50" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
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
                  <button
                    type="button"
                    onClick={() =>
                      openPosterPicker(
                        "movie",
                        selectedMovie.id,
                        selectedMovie.title,
                        selectedMovie.poster_url
                      )
                    }
                    title="Pick an alternate official poster from TMDb (or reset to automatic default)"
                    className="flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium border bg-white/6 border-white/14 text-slate-200 hover:bg-white/14 hover:text-white transition-colors"
                  >
                    <ImageIcon className="w-3 h-3" />
                    Change poster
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

              {/* In-place rename banner when identifying an unmatched local movie folder */}
              {identifyingMovieFolder && (
                <div className="rounded-2xl px-4 py-3 flex items-center justify-between gap-4 flex-wrap border bg-gradient-to-r from-[#6367FF]/22 to-[#8494FF]/16 border-[#FFE1FD]/45">
                  <div className="flex items-center gap-2 text-xs min-w-0 flex-wrap">
                    <span className="font-semibold text-[#FFE1FD]">Rename existing folder:</span>
                    <span className="font-mono px-2 py-0.5 rounded bg-black/25 text-slate-200">
                      {identifyingMovieFolder.folder_name}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#D3C9FF] shrink-0" />
                    <span className="font-mono px-2 py-0.5 rounded bg-[#6367FF]/30 text-white border border-white/25">
                      {formatMovieFolder(selectedMovie.title, selectedMovie.year, selectedMovie.id)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIdentifyingMovieFolder(null)}
                      disabled={renamingFolder}
                      className="px-3 py-1.5 rounded-xl text-xs font-medium bg-white/8 hover:bg-white/15 text-slate-200 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleRenameIdentifiedMovieFolder}
                      disabled={renamingFolder}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 shadow-md shadow-[#6367FF]/30 transition-all disabled:opacity-60"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      {renamingFolder ? "Renaming..." : "Rename Folder"}
                    </button>
                  </div>
                </div>
              )}

              {/* Jellyfin Movie Extras Subfolders Bar */}
              {(() => {
                const pendingExtrasCount = Array.from(checkedMovieExtras).filter(
                  (ex) => !existingMovieExtras.includes(ex)
                ).length;
                return (
                  <div className={`${glassCard} rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap`}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="text-xs font-semibold mr-0.5 text-slate-300"
                        title="Optional Jellyfin bonus folders created inside this movie folder (right-click an existing extra to open it)"
                      >
                        Extras:
                      </span>
                      {MOVIE_EXTRAS_FOLDERS.map((extra) => {
                        const checked = checkedMovieExtras.has(extra);
                        const exists = existingMovieExtras.includes(extra);
                        const extraPath =
                          exists && movieFolderPath ? joinPath(movieFolderPath, extra) : undefined;
                        return (
                          <button
                            key={extra}
                            type="button"
                            data-open-folder-path={extraPath}
                            onClick={() => toggleMovieExtra(extra)}
                            title={
                              exists
                                ? `Exists inside movie folder (right-click to open "${extra}")`
                                : `Check to create "${extra}" folder inside this movie folder`
                            }
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs select-none transition-all ${
                              checked
                                ? "bg-[#6367FF]/28 border-[#92A0FF]/75 text-white"
                                : "bg-white/5 border-[#8494FF]/30 text-slate-200 hover:bg-white/10"
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded flex items-center justify-center border transition-colors ${
                                checked
                                  ? "bg-[#6367FF] border-[#C9BEFF] text-white"
                                  : "border-slate-500 bg-transparent"
                              }`}
                            >
                              {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                            </span>
                            <span className="font-medium">{extra}</span>
                            {exists && (
                              <span className="flex items-center gap-1 text-[10px] font-medium text-emerald-400 ml-0.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                Exists
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={handleCreateMovieFolder}
                      disabled={creatingFolder || pendingExtrasCount === 0}
                      title={
                        pendingExtrasCount > 0
                          ? `Create ${pendingExtrasCount} selected extra folder(s)`
                          : "Check any extra folder(s) above to create them"
                      }
                      className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 disabled:opacity-40 transition-all"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      {creatingFolder
                        ? "Creating..."
                        : pendingExtrasCount > 0
                        ? `Create Extras (${pendingExtrasCount})`
                        : "Create Extras"}
                    </button>
                  </div>
                );
              })()}
            </>
          )}

          {/* Selected TV Show Card with BIGGER poster + Create Folder(s) + Rescan */}
          {mode === "shows" && selectedShow && (
            <>
              <div className={`${glassCard} rounded-2xl p-4 flex items-center gap-5`}>
                {selectedShow.poster_url ? (
                  <button
                    type="button"
                    onClick={() =>
                      openEnlargedPoster(
                        getHighResPosterUrl(selectedShow.poster_url!),
                        selectedShow.name
                      )
                    }
                    title="Click to enlarge poster"
                    className="shrink-0 w-[72px] h-[108px] rounded-xl overflow-hidden shadow-lg hover:ring-2 hover:ring-[#FFE1FD]/70 transition-all cursor-zoom-in"
                  >
                    <img
                      src={selectedShow.poster_url}
                      alt={selectedShow.name}
                      draggable={false}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ) : (
                  <div className="w-[72px] h-[108px] rounded-xl bg-slate-700/40 flex items-center justify-center shrink-0">
                    <Film className="w-7 h-7 opacity-50" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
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
                    <button
                      type="button"
                      onClick={() =>
                        openPosterPicker(
                          "show",
                          selectedShow.id,
                          selectedShow.name,
                          selectedShow.poster_url
                        )
                      }
                      title="Pick an alternate official poster from TVDb (or reset to automatic default)"
                      className="flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium border bg-white/6 border-white/14 text-slate-200 hover:bg-white/14 hover:text-white transition-colors"
                    >
                      <ImageIcon className="w-3 h-3" />
                      Change poster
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
                  {folderScan?.show_folder_exists && (() => {
                    const activeSeasonInfo = selectedShow.seasons.find(
                      (se) => se.season_number === activeSeason
                    );
                    const expectedCount = activeSeasonInfo?.episode_count ?? 0;
                    const coveredVideos = showVideos.reduce(
                      (sum, v) => sum + (twoPartPaths.has(v.path) ? 2 : 1),
                      0
                    );
                    const coveredSubs = showSubs.reduce(
                      (sum, s) => sum + (twoPartPaths.has(s.path) ? 2 : 1),
                      0
                    );
                    const isSpecials = activeSeason === 0;
                    const hasAnyFiles = showVideos.length > 0 || showSubs.length > 0;
                    const epsComplete = !isSpecials && expectedCount > 0 && coveredVideos === expectedCount;
                    const epsMissing = !isSpecials && expectedCount > 0 && coveredVideos > 0 && coveredVideos < expectedCount;
                    const epsExtra = !isSpecials && expectedCount > 0 && coveredVideos > expectedCount;
                    const subsMatchVideos = showVideos.length > 0 && coveredSubs === coveredVideos;
                    const subsMismatch = showVideos.length > 0 && coveredSubs !== coveredVideos;
                    const allComplete = epsComplete && coveredSubs === expectedCount;

                    return (
                      <div
                        className="flex items-center gap-2 flex-wrap text-[11px] mt-1.5 text-slate-300/80"
                        title="Compared against TVDb's official episode count for this season (2-part episodes count as 2)"
                      >
                        <span>
                          Currently viewing {isSpecials ? "Specials" : `Season ${activeSeason}`}:
                        </span>
                        {expectedCount > 0 ? (
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-medium ${
                              allComplete
                                ? "bg-emerald-500/14 border-emerald-400/30 text-emerald-300"
                                : !hasAnyFiles
                                ? "bg-white/5 border-white/10 text-slate-300/80"
                                : epsMissing || epsExtra || subsMismatch
                                ? "bg-amber-500/12 border-amber-400/30 text-amber-200"
                                : "bg-white/6 border-white/12 text-slate-200"
                            }`}
                          >
                            {allComplete && <Check className="w-3 h-3 stroke-[3] text-emerald-400" />}
                            <span
                              className={
                                epsComplete && !allComplete ? "text-emerald-300" : undefined
                              }
                            >
                              {coveredVideos} / {expectedCount}{" "}
                              {isSpecials
                                ? expectedCount === 1
                                  ? "special"
                                  : "specials"
                                : expectedCount === 1
                                ? "episode"
                                : "episodes"}
                              {epsMissing
                                ? ` (${expectedCount - coveredVideos} missing)`
                                : epsExtra
                                ? ` (${coveredVideos - expectedCount} extra)`
                                : ""}
                            </span>
                            <span className="opacity-50">•</span>
                            <span
                              className={
                                subsMatchVideos
                                  ? "text-emerald-300"
                                  : subsMismatch
                                  ? "text-amber-300"
                                  : undefined
                              }
                            >
                              {coveredSubs} {coveredSubs === 1 ? "sub" : "subs"}
                              {subsMismatch && coveredSubs < coveredVideos
                                ? ` (${coveredVideos - coveredSubs} missing)`
                                : subsMismatch && coveredSubs > coveredVideos
                                ? ` (${coveredSubs - coveredVideos} extra)`
                                : ""}
                            </span>
                          </span>
                        ) : (
                          <span>
                            {showVideos.length} video(s), {showSubs.length} subtitle(s) found
                          </span>
                        )}
                      </div>
                    );
                  })()}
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

              {/* In-place rename banner when identifying an unmatched local TV show folder */}
              {identifyingShowFolder && (
                <div className="rounded-2xl px-4 py-3 flex items-center justify-between gap-4 flex-wrap border bg-gradient-to-r from-[#6367FF]/22 to-[#8494FF]/16 border-[#FFE1FD]/45">
                  <div className="flex items-center gap-2 text-xs min-w-0 flex-wrap">
                    <span className="font-semibold text-[#FFE1FD]">Rename existing folder:</span>
                    <span className="font-mono px-2 py-0.5 rounded bg-black/25 text-slate-200">
                      {identifyingShowFolder.folder_name}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#D3C9FF] shrink-0" />
                    <span className="font-mono px-2 py-0.5 rounded bg-[#6367FF]/30 text-white border border-white/25">
                      {formatShowFolder(selectedShow.name, selectedShow.year, selectedShow.id)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIdentifyingShowFolder(null)}
                      disabled={renamingFolder}
                      className="px-3 py-1.5 rounded-xl text-xs font-medium bg-white/8 hover:bg-white/15 text-slate-200 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleRenameIdentifiedShowFolder}
                      disabled={renamingFolder}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 shadow-md shadow-[#6367FF]/30 transition-all disabled:opacity-60"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      {renamingFolder ? "Renaming..." : "Rename Folder"}
                    </button>
                  </div>
                </div>
              )}

              {/* Seasons Checkboxes + Select All/None + Always-visible Specials & Extras Section */}
              <div className={`${glassCard} rounded-2xl px-4 py-3 flex items-start justify-between gap-4 flex-wrap`}>
                <div className="flex items-start gap-2.5 flex-wrap">
                  <span className={`text-xs font-semibold mr-1 h-[34px] flex items-center ${isDark ? "text-slate-300" : "text-slate-600"}`}>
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
                    className="h-[34px] px-2.5 rounded-xl text-[11px] font-medium border bg-[#92A0FF]/16 border-[#92A0FF]/35 text-[#FFE1FD] hover:bg-[#92A0FF]/28 transition-colors flex items-center"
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
                    const firstAirDate = formatSeasonFirstAirDate(s);
                    return (
                      <div key={s.season_number} className="flex flex-col items-center gap-1">
                        <div
                          onClick={() => handleSelectSeasonTab(s.season_number)}
                          onDoubleClick={() => toggleSeasonCheck(s.season_number)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") handleSelectSeasonTab(s.season_number);
                          }}
                          title="Click to view this season • Double-click to check/uncheck folder"
                          className={`h-[34px] flex items-center gap-1.5 px-2.5 rounded-xl border text-xs cursor-pointer select-none transition-all ${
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
                            onDoubleClick={(e) => e.stopPropagation()}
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
                        {firstAirDate && (
                          <span className="text-[10px] font-medium text-[#FFB8F5]/80 leading-none select-none">
                            {firstAirDate}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Separate always-visible Specials & Extras section with View Specials button */}
                <div
                  className={`flex items-start gap-2.5 pl-4 border-l ${
                    isDark ? "border-white/12" : "border-slate-900/10"
                  }`}
                >
                  <span className={`text-xs font-semibold h-[34px] flex items-center ${isDark ? "text-indigo-300" : "text-indigo-700"}`}>
                    Specials &amp; Extras
                  </span>
                  {(() => {
                    const specialsAirDate = formatSeasonFirstAirDate(specialsSeason);
                    return (
                      <div className="flex flex-col items-center gap-1">
                        <div
                          onClick={() => handleSelectSeasonTab(0)}
                          onDoubleClick={() => setIncludeSpecials((v) => !v)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") handleSelectSeasonTab(0);
                          }}
                          title="Click to view Specials • Double-click to check/uncheck folder"
                          className={`h-[34px] flex items-center gap-1.5 px-2.5 rounded-xl border text-xs cursor-pointer select-none transition-all ${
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
                            onDoubleClick={(e) => e.stopPropagation()}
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
                        {specialsAirDate && (
                          <span className="text-[10px] font-medium text-[#FFB8F5]/80 leading-none select-none">
                            {specialsAirDate}
                          </span>
                        )}
                      </div>
                    );
                  })()}

                  {specialsSeason && (
                    <button
                      type="button"
                      onClick={() => setShowSpecialsModal(true)}
                      className={`h-[34px] flex items-center gap-1 px-2.5 rounded-xl border text-xs font-medium transition-colors ${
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
                  data-file-path={row.source.path}
                  data-file-name={row.source.name}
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
                          {(() => {
                            const videosAllReady =
                              pendingVideoCount === 0 &&
                              videoRows.length > 0 &&
                              videoRows.some((r) => r.alreadyReady);
                            return (
                              <button
                                type="button"
                                onClick={() => handleRenameExecute("video")}
                                disabled={executing || pendingVideoCount === 0}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                                  videosAllReady
                                    ? "bg-emerald-500/18 border border-emerald-400/35 text-emerald-300 cursor-default"
                                    : "text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 disabled:opacity-45"
                                }`}
                              >
                                {executing
                                  ? "Renaming..."
                                  : pendingVideoCount > 0
                                  ? `Rename Videos (${pendingVideoCount})`
                                  : videosAllReady
                                  ? "All Ready"
                                  : "Rename Videos (0)"}
                              </button>
                            );
                          })()}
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
                          {(() => {
                            const subsAllReady =
                              pendingSubCount === 0 &&
                              subRows.length > 0 &&
                              subRows.some((r) => r.alreadyReady);
                            return (
                              <button
                                type="button"
                                onClick={() => handleRenameExecute("subtitle")}
                                disabled={executing || pendingSubCount === 0}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                                  subsAllReady
                                    ? "bg-emerald-500/18 border border-emerald-400/35 text-emerald-300 cursor-default"
                                    : "text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 disabled:opacity-45"
                                }`}
                              >
                                {executing
                                  ? "Renaming..."
                                  : pendingSubCount > 0
                                  ? `Rename Subtitles (${pendingSubCount})`
                                  : subsAllReady
                                  ? "All Ready"
                                  : "Rename Subtitles (0)"}
                              </button>
                            );
                          })()}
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

        {/* Stacked toast notifications with live countdown, expandable Details, 1.5s fade-out, and manual pink X */}
        {toasts.length > 0 && (
          <div className="px-6 pb-2 shrink-0 flex flex-col gap-1.5">
            {toasts.map((t) => (
              <div
                key={t.id}
                className={`rounded-xl px-3.5 py-2 text-xs font-medium border transition-opacity ease-out ${
                  t.fading ? "opacity-0 duration-[1500ms]" : "opacity-100 duration-200 fin-toast-in"
                } ${
                  t.type === "ok"
                    ? "bg-emerald-500/14 border-emerald-400/35 text-emerald-100"
                    : "bg-rose-500/14 border-rose-400/35 text-rose-100"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`shrink-0 font-mono text-[11px] px-1.5 py-0.5 rounded-md min-w-[34px] text-center ${
                      t.type === "ok"
                        ? "bg-emerald-400/20 text-emerald-300"
                        : "bg-rose-400/20 text-rose-300"
                    }`}
                    title={t.expanded ? "Timer paused while viewing details" : undefined}
                  >
                    {t.expanded ? "⏸" : `${t.secondsLeft}s`}
                  </span>
                  {t.type === "ok" ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                  )}
                  <span className="flex-1 min-w-0">{t.text}</span>
                  {t.details && t.details.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleToastDetails(t.id)}
                      title={t.expanded ? "Hide notification details" : "Show detailed info (pauses timer)"}
                      className="shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium bg-white/10 hover:bg-white/18 text-white/90 border border-white/15 transition-colors"
                    >
                      <Info className="w-3 h-3" />
                      <span>{t.expanded ? "Hide info" : "Info"}</span>
                      <ChevronDown
                        className={`w-3 h-3 transition-transform duration-200 ${
                          t.expanded ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => dismissToastImmediate(t.id)}
                    title="Close notification"
                    className="shrink-0 p-1 rounded-md text-[#FFB8F5] hover:text-white hover:bg-[#FF8FE8]/25 transition-colors"
                  >
                    <X className="w-3.5 h-3.5 stroke-[2.5]" />
                  </button>
                </div>

                {t.details && t.details.length > 0 && (
                  <div
                    className={`grid transition-[grid-template-rows,opacity,margin] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      t.expanded
                        ? "grid-rows-[1fr] opacity-100 mt-2"
                        : "grid-rows-[0fr] opacity-0 mt-0 pointer-events-none"
                    }`}
                  >
                    <div className="overflow-hidden">
                      <div className="pt-2 border-t border-white/15 max-h-40 overflow-y-auto fin-scroll space-y-1 pr-1 font-mono text-[11px] font-normal text-slate-100/90">
                        {t.details.map((line, i) => (
                          <div key={i} className="break-all leading-relaxed">
                            {line}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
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
                className={`w-9 h-5 rounded-full p-0.5 transition-colors duration-200 flex items-center ${
                  config.show_lang_menu
                    ? "bg-gradient-to-r from-[#6367FF] to-[#8494FF]"
                    : "bg-white/15"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    config.show_lang_menu ? "translate-x-4" : "translate-x-0"
                  }`}
                />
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
                className={`w-9 h-5 rounded-full p-0.5 transition-colors duration-200 flex items-center ${
                  config.include_default_tag
                    ? "bg-gradient-to-r from-[#6367FF] to-[#8494FF]"
                    : "bg-white/15"
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    config.include_default_tag ? "translate-x-4" : "translate-x-0"
                  }`}
                />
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
            {(() => {
              const needsMovieSrtPick =
                mode === "movies" &&
                Boolean(selectedMovie) &&
                movieSubs.length > 1 &&
                !selectedMovieSrt &&
                pendingVideoCount === 0;
              const disabled = executing || !hasActiveSelection || pendingAllCount === 0;
              return (
                <button
                  type="button"
                  onClick={() => handleRenameExecute()}
                  disabled={disabled}
                  className={`px-5 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-1.5 ${
                    allActiveReady
                      ? "bg-emerald-500/18 border border-emerald-400/35 text-emerald-300 cursor-default"
                      : needsMovieSrtPick
                      ? "bg-amber-500/18 border border-amber-400/35 text-amber-200 cursor-default"
                      : "text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 shadow-lg shadow-[#6367FF]/30 disabled:opacity-45 disabled:shadow-none"
                  }`}
                >
                  {allActiveReady && <Check className="w-4 h-4 stroke-[2.5]" />}
                  {executing
                    ? "Renaming..."
                    : !hasActiveSelection
                    ? "Rename Files"
                    : pendingAllCount > 0
                    ? `Rename Files (${pendingAllCount})`
                    : needsMovieSrtPick
                    ? "Pick an SRT"
                    : allActiveReady
                    ? "All Ready"
                    : "Rename Files (0)"}
                </button>
              );
            })()}
          </div>
        </footer>
      </main>

      {showSettings && (
        <SettingsModal
          config={config}
          dataDir={dataDir}
          onSave={persistConfig}
          onOpenWelcome={() => setShowWelcome(true)}
          onOpenExternalUrl={openExternalUrl}
          onClose={() => setShowSettings(false)}
          theme={config.theme}
        />
      )}

      {posterPicker && (
        <PosterPickerModal
          title={posterPicker.title}
          sourceLabel={posterPicker.sourceLabel}
          posters={posterPicker.posters}
          loading={posterPicker.loading}
          resetting={posterPicker.resetting}
          error={posterPicker.error}
          currentUrl={posterPicker.currentUrl}
          onSelect={handleSelectCustomPoster}
          onSavePoster={handleSavePosterImage}
          onResetToDefault={handleResetPosterToDefault}
          onClose={() => setPosterPicker(null)}
        />
      )}

      {showWelcome && (
        <WelcomeModal
          onClose={handleCloseWelcome}
          onOpenSettings={() => setShowSettings(true)}
        />
      )}

      {/* High-res poster lightbox — mouse wheel zoom in/out (clamped >= 1x default size), drag to pan when zoomed, click to close */}
      {enlargedPoster && (
        <div
          onWheel={(e) => {
            e.stopPropagation();
            const step = e.deltaY < 0 ? 0.25 : -0.25;
            setPosterZoom((prev) => {
              const next = Math.min(4, Math.max(1, Math.round((prev + step) * 100) / 100));
              if (next <= 1) {
                setPosterPan({ x: 0, y: 0 });
                setPosterQuickZoomReturn(null);
              } else if (posterQuickZoomReturn && next <= posterQuickZoomReturn.zoom) {
                setPosterQuickZoomReturn(null);
              }
              return next;
            });
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            // If the right-click menu is open, let this click only dismiss the menu instead of zooming/closing
            if (contextMenuOpenRef.current) {
              suppressNextLightboxCloseRef.current = true;
              return;
            }
            suppressNextLightboxCloseRef.current = false;
            const startedOnImage = (e.target as HTMLElement | null)?.tagName === "IMG";
            posterPanDragRef.current = {
              active: posterZoom > 1,
              startedOnImage,
              startX: e.clientX,
              startY: e.clientY,
              origX: posterPan.x,
              origY: posterPan.y,
              moved: false,
            };
            if (posterZoom > 1) setIsPanningPoster(true);
          }}
          onPointerMove={(e) => {
            const drag = posterPanDragRef.current;
            if (!drag.active) return;
            const dx = e.clientX - drag.startX;
            const dy = e.clientY - drag.startY;
            if (Math.hypot(dx, dy) > 5) {
              drag.moved = true;
            }
            if (drag.moved) {
              setPosterPan({ x: drag.origX + dx, y: drag.origY + dy });
            }
          }}
          onPointerUp={(e) => {
            if (e.button !== 0) return;
            if (suppressNextLightboxCloseRef.current) {
              suppressNextLightboxCloseRef.current = false;
              return;
            }
            const wasDrag = posterPanDragRef.current.moved;
            const startedOnImage = posterPanDragRef.current.startedOnImage;
            posterPanDragRef.current.active = false;
            posterPanDragRef.current.moved = false;
            posterPanDragRef.current.startedOnImage = false;
            setIsPanningPoster(false);
            if (!wasDrag) {
              if (startedOnImage) {
                // Left-clicking the poster toggles +100% zoom once, then back to previous zoom/pan
                handleTogglePosterQuickZoom();
              } else {
                // Clicking outside the poster closes the lightbox
                setEnlargedPoster(null);
              }
            }
          }}
          className="fixed inset-0 z-[90] flex items-center justify-center p-8 bg-black/78 backdrop-blur-md overflow-hidden select-none cursor-default fin-backdrop-in"
        >
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setEnlargedPoster(null);
            }}
            title="Close (Esc)"
            className="absolute top-4 right-4 z-10 p-2 rounded-full bg-white/10 border border-[#FFE1FD]/40 text-[#FFE1FD] hover:bg-[#FF8FE8]/30 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {(() => {
            const urlExtMatch = enlargedPoster.url.match(/\.(jpe?g|png|webp)(?:[?#].*)?$/i);
            const saveExt = urlExtMatch ? urlExtMatch[1].toLowerCase() : "jpg";
            const safeBase = sanitizeWindowsName(enlargedPoster.alt) || "poster";
            const quickZoomActive = posterQuickZoomReturn !== null;
            return (
              <div className="max-w-full max-h-full flex items-center justify-center fin-modal-in">
                <img
                  src={enlargedPoster.url}
                  alt={enlargedPoster.alt}
                  data-save-image-url={enlargedPoster.url}
                  data-save-image-name={`${safeBase}.${saveExt}`}
                  style={{
                    transform: `translate3d(${posterPan.x}px, ${posterPan.y}px, 0) scale(${posterZoom})`,
                    transition: isPanningPoster
                      ? "none"
                      : "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                  className={`max-w-full max-h-[calc(100vh-4rem)] w-auto h-auto object-contain rounded-2xl shadow-2xl shadow-black/70 border border-white/15 will-change-transform ${
                    isPanningPoster
                      ? "cursor-grabbing"
                      : quickZoomActive
                      ? "cursor-zoom-out"
                      : "cursor-zoom-in"
                  }`}
                  draggable={false}
                />
              </div>
            );
          })()}

          <div
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            className="absolute bottom-5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#15122b]/85 border border-white/15 text-[11px] text-slate-200 shadow-lg backdrop-blur-md"
          >
            <ZoomIn className="w-3.5 h-3.5 text-[#D3C9FF]" />
            <span className="font-mono">{Math.round(posterZoom * 100)}%</span>
            <span className="text-slate-400">•</span>
            <span className="text-slate-300">
              {posterQuickZoomReturn !== null
                ? `Click poster to return to ${Math.round(posterQuickZoomReturn.zoom * 100)}% • Drag to pan`
                : posterZoom > 1
                ? "Click poster for +100% • Drag to pan • Click outside to close"
                : "Click poster to zoom +100% • Scroll to zoom • Right-click to save"}
            </span>
            {posterZoom > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPosterZoom(1);
                  setPosterPan({ x: 0, y: 0 });
                  setPosterQuickZoomReturn(null);
                }}
                className="ml-1 px-2 py-0.5 rounded-full bg-white/12 hover:bg-white/22 text-white text-[10px] font-medium transition-colors cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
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

      {pendingTrashFile && (
        <div
          onClick={() => {
            if (!trashingFile) setPendingTrashFile(null);
          }}
          className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm fin-backdrop-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl p-5 shadow-2xl fin-glass-dark text-slate-100 fin-modal-in"
          >
            <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-white/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-rose-500/18 border border-rose-400/30 text-rose-300 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold leading-tight">
                    Move file to Trash?
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Sent to Recycle Bin / Trash — not permanently deleted.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingTrashFile(null)}
                disabled={trashingFile}
                title="Cancel (Esc)"
                className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-colors shrink-0 disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-4 space-y-2">
              <p className="text-xs text-slate-300">
                Are you sure you want to send this file to your Trash bin?
              </p>
              <div className="rounded-xl p-3 bg-white/5 border border-white/10 space-y-1">
                <div className="font-mono text-xs font-semibold text-white break-all">
                  {pendingTrashFile.name}
                </div>
                <div className="font-mono text-[10px] text-slate-400 break-all">
                  {dirname(pendingTrashFile.path)}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setPendingTrashFile(null)}
                disabled={trashingFile}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-white/8 transition-colors disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmTrashMediaFile}
                disabled={trashingFile}
                className="min-w-[132px] justify-center flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-rose-500 to-pink-500 hover:brightness-110 shadow-md shadow-rose-500/25 transition-all disabled:opacity-60"
              >
                {trashingFile ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                )}
                {trashingFile ? "Moving..." : "Move to Trash"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ContextMenu
        onSaveImage={handleSavePosterImage}
        onRevealFile={handleRevealFileInFolder}
        onTrashFile={handleRequestTrashMediaFile}
        onOpenChange={handleContextMenuOpenChange}
      />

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
