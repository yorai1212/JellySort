import React from "react";
import {
  X,
  Loader2,
  Check,
  Image as ImageIcon,
  AlertTriangle,
  RotateCcw,
  Download,
} from "lucide-react";
import { sanitizeWindowsName } from "../types";

interface PosterPickerModalProps {
  title: string;
  sourceLabel: "TMDb" | "TVDb";
  posters: string[];
  loading: boolean;
  resetting: boolean;
  error: string | null;
  currentUrl: string | null;
  onSelect: (url: string) => void;
  onSavePoster: (highResUrl: string, suggestedName: string) => void;
  onResetToDefault: () => void;
  onClose: () => void;
}

function normalizePosterForCompare(url: string | null): string {
  if (!url) return "";
  return url
    .replace(/\/t\/p\/[^/]+\//, "/t/p/SIZE/")
    .replace(/_t(\.[a-z]+)$/i, "$1")
    .trim();
}

function toHighResPosterUrl(url: string): string {
  if (url.includes("image.tmdb.org/t/p/")) {
    return url.replace(/\/t\/p\/[^/]+\//, "/t/p/original/");
  }
  if (url.includes("thetvdb.com")) {
    return url.replace(/_t(\.[a-z]+)$/i, "$1");
  }
  return url;
}

function suggestedPosterFilename(title: string, url: string): string {
  const extMatch = url.match(/\.(jpe?g|png|webp)(?:[?#].*)?$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : "jpg";
  const base = sanitizeWindowsName(title) || "poster";
  return `${base}.${ext}`;
}

export const PosterPickerModal: React.FC<PosterPickerModalProps> = ({
  title,
  sourceLabel,
  posters,
  loading,
  resetting,
  error,
  currentUrl,
  onSelect,
  onSavePoster,
  onResetToDefault,
  onClose,
}) => {
  const normalizedCurrent = normalizePosterForCompare(currentUrl);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm fin-backdrop-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[84vh] flex flex-col rounded-2xl p-5 shadow-2xl fin-glass-dark text-slate-100 fin-modal-in"
      >
        <div className="flex items-center justify-between pb-3.5 border-b border-white/10 shrink-0 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#6367FF]/25 border border-[#92A0FF]/35 shrink-0">
              <ImageIcon className="w-4 h-4 text-[#D3C9FF]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight truncate">
                Change Poster — {title}
              </h2>
              <p className="text-xs text-slate-400">
                {loading
                  ? `Fetching official ${sourceLabel} posters...`
                  : `${posters.length} official ${sourceLabel} poster(s) — click to apply, or use Save / right-click to download`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onResetToDefault}
              disabled={resetting || loading}
              title={`Revert to ${sourceLabel}'s automatic default poster for this title`}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border bg-white/6 border-[#C9BEFF]/30 text-[#D3C9FF] hover:bg-white/14 hover:text-white disabled:opacity-50 transition-colors"
            >
              {resetting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              {resetting ? "Reverting..." : `Reset to ${sourceLabel} default`}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close (Esc)"
              className="p-2 rounded-xl hover:bg-white/10 text-slate-400 hover:text-white transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto fin-scroll pt-4 pr-1 min-h-[240px]">
          {loading ? (
            <div className="h-56 flex flex-col items-center justify-center gap-3 text-xs text-slate-300">
              <Loader2 className="w-6 h-6 animate-spin text-[#92A0FF]" />
              <span>Loading alternate posters from {sourceLabel}...</span>
            </div>
          ) : error ? (
            <div className="rounded-xl p-4 bg-rose-500/12 border border-rose-400/30 text-rose-200 text-xs flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          ) : posters.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-xs text-slate-400">
              No alternate posters found on {sourceLabel}.
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
              {posters.map((url) => {
                const isCurrent =
                  normalizedCurrent !== "" &&
                  normalizePosterForCompare(url) === normalizedCurrent;
                const highResUrl = toHighResPosterUrl(url);
                const saveName = suggestedPosterFilename(title, highResUrl);
                return (
                  <div
                    key={url}
                    role="button"
                    tabIndex={0}
                    data-save-image-url={highResUrl}
                    data-save-image-name={saveName}
                    onClick={() => onSelect(url)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelect(url);
                      }
                    }}
                    className={`group relative aspect-[2/3] rounded-xl overflow-hidden border transition-all bg-slate-900/60 cursor-pointer ${
                      isCurrent
                        ? "border-white ring-2 ring-[#92A0FF] shadow-lg shadow-[#6367FF]/30"
                        : "border-white/12 hover:border-[#FFE1FD]/80 hover:scale-[1.02]"
                    }`}
                  >
                    <img
                      src={url}
                      alt={title}
                      loading="lazy"
                      draggable={false}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSavePoster(highResUrl, saveName);
                      }}
                      title="Save full-resolution poster via File Explorer..."
                      className="absolute top-1.5 left-1.5 z-10 flex items-center gap-1 px-2 py-1 rounded-lg bg-[#14122b]/88 border border-[#FFE1FD]/45 text-[#FFE1FD] hover:bg-[#6367FF] hover:text-white hover:border-white text-[10px] font-semibold opacity-0 group-hover:opacity-100 transition-all shadow-md"
                    >
                      <Download className="w-3 h-3" />
                      Save
                    </button>
                    {isCurrent && (
                      <div className="absolute top-1.5 right-1.5 flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#6367FF]/95 text-white text-[10px] font-semibold shadow">
                        <Check className="w-3 h-3 stroke-[3]" />
                        Current
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 py-1.5 px-2 bg-gradient-to-t from-black/85 to-transparent opacity-0 group-hover:opacity-100 transition-opacity text-[11px] font-medium text-white text-center pointer-events-none">
                      Use poster
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
