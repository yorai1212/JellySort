import React, { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  X,
  FolderOpen,
  KeyRound,
  ShieldCheck,
  HardDrive,
  Eye,
  EyeOff,
  BookOpen,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Loader2,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { AppConfig } from "../types";

interface SettingsModalProps {
  config: AppConfig;
  dataDir: string;
  onSave: (next: AppConfig) => Promise<void>;
  onOpenWelcome: () => void;
  onOpenExternalUrl: (url: string) => void;
  onClose: () => void;
  theme: "dark" | "light";
}

type KeyCheckState =
  | { status: "idle" }
  | { status: "testing" }
  | { status: "ok" }
  | { status: "err"; message: string };

export const SettingsModal: React.FC<SettingsModalProps> = ({
  config,
  dataDir,
  onSave,
  onOpenWelcome,
  onOpenExternalUrl,
  onClose,
  theme,
}) => {
  const [draft, setDraft] = useState<AppConfig>({ ...config });
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [showTmdb, setShowTmdb] = useState(false);
  const [showTvdb, setShowTvdb] = useState(false);
  const [tmdbCheck, setTmdbCheck] = useState<KeyCheckState>({ status: "idle" });
  const [tvdbCheck, setTvdbCheck] = useState<KeyCheckState>({ status: "idle" });
  const isDark = theme === "dark";
  const isLinux =
    typeof navigator !== "undefined" &&
    navigator.userAgent.toLowerCase().includes("linux");

  const handleTestTmdb = async () => {
    setTmdbCheck({ status: "testing" });
    try {
      await invoke<boolean>("cmd_test_tmdb_key", { apiKey: draft.tmdb_api_key });
      setTmdbCheck({ status: "ok" });
    } catch (e) {
      setTmdbCheck({ status: "err", message: String(e) });
    }
  };

  const handleTestTvdb = async () => {
    setTvdbCheck({ status: "testing" });
    try {
      await invoke<boolean>("cmd_test_tvdb_key", { apiKey: draft.tvdb_api_key });
      setTvdbCheck({ status: "ok" });
    } catch (e) {
      setTvdbCheck({ status: "err", message: String(e) });
    }
  };

  const pickFolder = async (field: "movies_root" | "shows_root") => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: field === "movies_root" ? "Select Movies Library Folder" : "Select TV Shows Library Folder",
    });
    if (typeof selected === "string") {
      setDraft((prev) => ({ ...prev, [field]: selected }));
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      setSavedNotice(true);
      setTimeout(() => {
        setSavedNotice(false);
        onClose();
      }, 350);
    } finally {
      setSaving(false);
    }
  };

  const inputCls = isDark
    ? "w-full px-3 py-2 rounded-xl text-sm bg-white/5 border border-white/12 text-slate-100 placeholder-slate-500 outline-none focus:border-sky-400/60"
    : "w-full px-3 py-2 rounded-xl text-sm bg-slate-50 border border-slate-900/12 text-slate-900 placeholder-slate-400 outline-none focus:border-blue-500/60";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm fin-backdrop-in">
      <div
        className={`w-full max-w-3xl max-h-[92vh] overflow-y-auto fin-scroll rounded-2xl p-6 shadow-2xl fin-modal-in ${
          isDark ? "fin-glass-dark text-slate-100" : "fin-glass-light text-slate-900"
        }`}
      >
        <div className="flex items-center justify-between pb-4 border-b border-slate-500/15">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Settings</h2>
            <p className={`text-xs mt-0.5 ${isDark ? "text-slate-400" : "text-slate-500"}`}>
              Stored locally inside JellySort&apos;s portable folder (never uploaded to GitHub).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-2 rounded-xl transition-colors ${
              isDark ? "hover:bg-white/8 text-slate-400" : "hover:bg-slate-900/8 text-slate-500"
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-5 py-5">
          {/* API keys */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
              <KeyRound className="w-3.5 h-3.5" />
              <span>API Keys</span>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1 min-h-[24px]">
                <div className="flex items-center gap-2 min-w-0">
                  <label className={`text-xs font-medium shrink-0 ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                    TMDb API Key <span className="text-slate-400 font-normal">(Movies only — v3 key or v4 Bearer token)</span>
                  </label>
                  {tmdbCheck.status === "ok" && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-[11px] font-medium text-emerald-300 shrink-0 fin-backdrop-in">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      Connected
                    </span>
                  )}
                  {tmdbCheck.status === "err" && (
                    <span
                      title={tmdbCheck.message}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-400/30 text-[11px] font-medium text-rose-300 truncate min-w-0 fin-backdrop-in"
                    >
                      <XCircle className="w-3 h-3 shrink-0" />
                      <span className="truncate">{tmdbCheck.message}</span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenExternalUrl("https://www.themoviedb.org/settings/api")}
                  className="flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:text-sky-200 hover:underline transition-colors shrink-0"
                >
                  Get free TMDB key
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type={showTmdb ? "text" : "password"}
                    value={draft.tmdb_api_key}
                    onChange={(e) => {
                      setDraft({ ...draft, tmdb_api_key: e.target.value });
                      if (tmdbCheck.status !== "idle") setTmdbCheck({ status: "idle" });
                    }}
                    placeholder="Paste your TMDb key..."
                    className={`${inputCls} pr-10`}
                  />
                  {draft.tmdb_api_key.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowTmdb((v) => !v)}
                      title={showTmdb ? "Hide TMDb key" : "Show TMDb key"}
                      className={`absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg transition-colors ${
                        isDark
                          ? "text-slate-400 hover:text-slate-100 hover:bg-white/10"
                          : "text-slate-500 hover:text-slate-900 hover:bg-slate-900/8"
                      }`}
                    >
                      {showTmdb ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleTestTmdb}
                  disabled={!draft.tmdb_api_key.trim() || tmdbCheck.status === "testing"}
                  title="Verify your TMDb API key"
                  className="shrink-0 w-[108px] justify-center px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors bg-white/6 border-white/12 hover:bg-white/10 disabled:opacity-45"
                >
                  {tmdbCheck.status === "testing" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : null}
                  {tmdbCheck.status === "testing" ? "Checking" : "Test"}
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1 min-h-[24px]">
                <div className="flex items-center gap-2 min-w-0">
                  <label className={`text-xs font-medium shrink-0 ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                    TVDb API Key <span className="text-slate-400 font-normal">(TV Shows only — v4 API key)</span>
                  </label>
                  {tvdbCheck.status === "ok" && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-[11px] font-medium text-emerald-300 shrink-0 fin-backdrop-in">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      Connected
                    </span>
                  )}
                  {tvdbCheck.status === "err" && (
                    <span
                      title={tvdbCheck.message}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-400/30 text-[11px] font-medium text-rose-300 truncate min-w-0 fin-backdrop-in"
                    >
                      <XCircle className="w-3 h-3 shrink-0" />
                      <span className="truncate">{tvdbCheck.message}</span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenExternalUrl("https://www.thetvdb.com/api-information")}
                  className="flex items-center gap-1 text-[11px] font-medium text-[#D3C9FF] hover:text-white hover:underline transition-colors shrink-0"
                >
                  Get TVDB key
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type={showTvdb ? "text" : "password"}
                    value={draft.tvdb_api_key}
                    onChange={(e) => {
                      setDraft({ ...draft, tvdb_api_key: e.target.value });
                      if (tvdbCheck.status !== "idle") setTvdbCheck({ status: "idle" });
                    }}
                    placeholder="Paste your TVDb v4 key..."
                    className={`${inputCls} pr-10`}
                  />
                  {draft.tvdb_api_key.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowTvdb((v) => !v)}
                      title={showTvdb ? "Hide TVDb key" : "Show TVDb key"}
                      className={`absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg transition-colors ${
                        isDark
                          ? "text-slate-400 hover:text-slate-100 hover:bg-white/10"
                          : "text-slate-500 hover:text-slate-900 hover:bg-slate-900/8"
                      }`}
                    >
                      {showTvdb ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleTestTvdb}
                  disabled={!draft.tvdb_api_key.trim() || tvdbCheck.status === "testing"}
                  title="Verify your TVDb v4 API key"
                  className="shrink-0 w-[108px] justify-center px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors bg-white/6 border-white/12 hover:bg-white/10 disabled:opacity-45"
                >
                  {tvdbCheck.status === "testing" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : null}
                  {tvdbCheck.status === "testing" ? "Checking" : "Test"}
                </button>
              </div>
            </div>
          </div>

          {/* Library folders */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
              <HardDrive className="w-3.5 h-3.5" />
              <span>Library Folders</span>
            </div>

            <div>
              <label className={`block text-xs font-medium mb-1 ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                Movies Folder
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={draft.movies_root}
                  onChange={(e) => setDraft({ ...draft, movies_root: e.target.value })}
                  placeholder={isLinux ? "e.g. /mnt/media/Movies" : "e.g. E:\\Movies and TV Shows\\Movies"}
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => pickFolder("movies_root")}
                  className={`shrink-0 px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                    isDark
                      ? "bg-white/6 border-white/12 hover:bg-white/10"
                      : "bg-white border-slate-900/12 hover:bg-slate-50"
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Browse
                </button>
              </div>
            </div>

            <div>
              <label className={`block text-xs font-medium mb-1 ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                TV Shows Folder
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={draft.shows_root}
                  onChange={(e) => setDraft({ ...draft, shows_root: e.target.value })}
                  placeholder={isLinux ? "e.g. /mnt/media/TV Shows" : "e.g. E:\\Movies and TV Shows\\TV Shows"}
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => pickFolder("shows_root")}
                  className={`shrink-0 px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                    isDark
                      ? "bg-white/6 border-white/12 hover:bg-white/10"
                      : "bg-white border-slate-900/12 hover:bg-slate-50"
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Browse
                </button>
              </div>
            </div>
          </div>

          {/* Portable storage info */}
          <div
            className={`rounded-xl p-3 flex items-start gap-2.5 text-xs border ${
              isDark
                ? "bg-emerald-500/8 border-emerald-400/20 text-emerald-200/90"
                : "bg-emerald-50 border-emerald-600/20 text-emerald-900"
            }`}
          >
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            <div className="min-w-0 flex-1">
              <div className="font-medium">Clean &amp; portable storage</div>
              <div className="h-px w-full bg-[#ffffff] my-1.5" />
              <div className="opacity-95 break-all">
                Config &amp; undo log:{" "}
                <span className="font-mono text-[#ffffff]">{dataDir || "./data"}</span>
              </div>
              <div className="opacity-80 mt-2">
                JellySort never creates config or temp files inside your Movies or TV Shows folders.
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-500/15">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenWelcome();
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border bg-white/6 border-[#C9BEFF]/30 text-[#D3C9FF] hover:bg-white/12 transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Welcome Guide &amp; Legal
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                isDark ? "text-slate-300 hover:bg-white/8" : "text-slate-600 hover:bg-slate-900/6"
              }`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 shadow-md shadow-[#6367FF]/25 transition-all"
            >
              {savedNotice ? "Saved!" : saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
