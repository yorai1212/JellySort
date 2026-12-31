import React, { useState } from "react";
import {
  X,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Film,
  Tv,
  ShieldCheck,
  Heart,
  KeyRound,
  AlertCircle,
} from "lucide-react";

interface WelcomeModalProps {
  onClose: () => void;
  onOpenSettings?: () => void;
}

export const WelcomeModal: React.FC<WelcomeModalProps> = ({
  onClose,
  onOpenSettings,
}) => {
  const [page, setPage] = useState(0);

  const pages = [
    {
      title: "Welcome to JellySort",
      subtitle: "Built specifically for Jellyfin — not for Plex",
      icon: <Sparkles className="w-6 h-6 text-[#FFE1FD]" />,
      body: (
        <div className="space-y-4 text-sm leading-relaxed text-slate-200">
          <p>
            <strong>JellySort</strong> is a fast, portable Windows &amp; Linux desktop app designed to create
            clean folders and accurately rename your <strong>Movies</strong>,{" "}
            <strong>TV Shows</strong>, and <strong>.srt subtitles</strong> for{" "}
            <strong className="text-[#D3C9FF]">Jellyfin</strong>.
          </p>
          <div className="rounded-xl p-4 bg-[#7276FF]/16 border border-[#92A0FF]/35 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-[#FFE1FD]" />
            <div>
              <div className="font-semibold text-[#FFE1FD]">
                Made for Jellyfin (NOT Plex)
              </div>
              <p className="text-slate-300 mt-1 text-xs leading-relaxed">
                JellySort strictly follows <strong>Jellyfin&apos;s naming format</strong>—such as{" "}
                <code className="font-mono text-[#D3C9FF]">Title (Year) [tmdbid-180]</code>,{" "}
                <code className="font-mono text-[#D3C9FF]">Show (Year) [tvdbid-402910]</code>,{" "}
                <code className="font-mono text-[#D3C9FF]">Season 01</code>,{" "}
                <code className="font-mono text-[#D3C9FF]">Specials</code>, and{" "}
                <code className="font-mono text-[#D3C9FF]">.en.default.srt</code>. Plex uses
                different ID tags and folder conventions, so this tool is tailored specifically for
                Jellyfin libraries.
              </p>
            </div>
          </div>
          <p className="text-slate-300">
            <strong>Who is it for?</strong> Anyone running a Jellyfin server who wants an effortless,
            visual way to organize and name media folders and subtitles without messy scripts.
          </p>
        </div>
      ),
    },
    {
      title: "What JellySort Can Do",
      subtitle: "Strict databases, live previews, and total control",
      icon: <Film className="w-6 h-6 text-[#92A0FF]" />,
      body: (
        <div className="space-y-3.5 text-sm leading-relaxed text-slate-200">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl p-3.5 bg-white/5 border border-white/10">
              <div className="flex items-center gap-2 font-semibold text-sky-300 mb-1.5 text-xs">
                <Film className="w-4 h-4" />
                Movies — TMDB Only
              </div>
              <p className="text-slate-300 text-xs leading-relaxed">
                Searches TMDB exclusively, creates{" "}
                <code className="font-mono text-[#D3C9FF]">Title (Year) [tmdbid-ID]</code> folders,
                and renames movie videos &amp; subtitles cleanly.
              </p>
            </div>
            <div className="rounded-xl p-3.5 bg-white/5 border border-white/10">
              <div className="flex items-center gap-2 font-semibold text-[#D3C9FF] mb-1.5 text-xs">
                <Tv className="w-4 h-4" />
                TV Shows — TVDB Only
              </div>
              <p className="text-slate-300 text-xs leading-relaxed">
                Searches TheTVDB exclusively, scans existing{" "}
                <code className="font-mono text-[#D3C9FF]">Season 01+</code> and{" "}
                <code className="font-mono text-[#D3C9FF]">Specials</code> folders, and lets you
                create missing ones in one click.
              </p>
            </div>
          </div>
          <ul className="list-disc pl-5 space-y-1.5 text-slate-300 text-xs leading-relaxed">
            <li>
              <strong>Split Video &amp; Subtitle renaming:</strong> Reorder any row by dragging, use{" "}
              <strong>Smart Sort</strong>, set <strong>Start at E</strong> for partial seasons, or
              toggle <strong>2-part</strong> multi-episodes (<code className="font-mono">S01E01-E02</code>).
            </li>
            <li>
              <strong>Spoiler-safe by default:</strong> Episode titles start blurred—click any single
              episode to reveal/re-hide it, or toggle all titles per show.
            </li>
            <li>
              <strong>Safe &amp; reversible:</strong> Overwrite conflict protection, selective{" "}
              <strong>Undo Last</strong> preview, and Windows-safe filename cleanup.
            </li>
          </ul>
        </div>
      ),
    },
    {
      title: "Quick Setup & Privacy",
      subtitle: "Portable single-folder storage — your data stays on your PC",
      icon: <KeyRound className="w-6 h-6 text-emerald-300" />,
      body: (
        <div className="space-y-4 text-sm leading-relaxed text-slate-200">
          <ol className="list-decimal pl-5 space-y-2 text-slate-200">
            <li>
              Open <strong>Settings</strong> from the bottom-left sidebar.
            </li>
            <li>
              Paste your own free <strong>TMDB API Key</strong> (for Movies) and{" "}
              <strong>TVDB v4 API Key</strong> (for TV Shows).
            </li>
            <li>
              Choose your local <strong>Movies</strong> and <strong>TV Shows</strong> root folders.
            </li>
          </ol>
          <div className="rounded-xl p-4 bg-emerald-500/10 border border-emerald-400/25 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-emerald-400" />
            <div className="text-xs text-emerald-100/90 space-y-1 leading-relaxed">
              <div className="font-semibold text-sm">100% Portable &amp; Clean</div>
              <p>
                JellySort stores your settings and cached poster links strictly inside its own{" "}
                <code className="font-mono">data/</code> folder next to{" "}
                <code className="font-mono">JellySort.exe</code> (or next to the{" "}
                <code className="font-mono">.AppImage</code> on Linux, and{" "}
                <code className="font-mono">~/.config/jellysort</code> for{" "}
                <code className="font-mono">.deb</code> installs). It <strong>never</strong> creates
                config, log, or temp files inside your Movies or TV Shows folders.
              </p>
            </div>
          </div>
        </div>
      ),
    },
    {
      title: "About, AI Disclosure & Legal",
      subtitle: "Fan-made with love for the Jellyfin community",
      icon: <Heart className="w-6 h-6 text-[#FF8FE8]" />,
      body: (
        <div className="space-y-4 text-sm leading-relaxed text-slate-200">
          <div className="rounded-xl p-4 bg-[#FFE1FD]/10 border border-[#FFE1FD]/30 space-y-1.5">
            <div className="font-semibold text-sm text-[#FFE1FD]">
              100% AI-Coded • Fan-Made with Love
            </div>
            <p className="text-xs text-slate-200/90 leading-relaxed">
              JellySort is completely <strong>AI-coded</strong>—there is no human-written code in
              this project. It was created with love by a fan of Jellyfin to help fellow users keep
              their libraries neat and organized.
            </p>
          </div>

          <div className="rounded-xl p-4 bg-white/5 border border-white/12 space-y-2.5 text-xs text-slate-300 leading-relaxed">
            <div className="font-semibold text-sm text-slate-100">Legal &amp; API Notices</div>
            <p>
              <strong>TMDB:</strong> This product uses the TMDB API but is not endorsed or certified
              by TMDB.
            </p>
            <p>
              <strong>TheTVDB:</strong> TV series metadata and artwork are provided by TheTVDB. This
              product is not affiliated with, endorsed by, or certified by TheTVDB.
            </p>
            <p>
              <strong>Independent Project:</strong> JellySort is an independent, fan-made open-source
              application and is <strong>not</strong> an official TMDB, TheTVDB, or Jellyfin product.
              Provided &ldquo;as-is&rdquo; under the MIT License.
            </p>
          </div>
        </div>
      ),
    },
  ];

  const current = pages[page];
  const isFirst = page === 0;
  const isLast = page === pages.length - 1;

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-6 bg-black/65 backdrop-blur-sm fin-backdrop-in">
      <div className="w-full max-w-[47rem] rounded-2xl p-8 shadow-2xl fin-glass-dark text-slate-100 fin-modal-in">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-white/12">
          <div key={`hdr-${page}`} className="flex items-center gap-3.5 fin-page-in">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#6367FF]/35 to-[#FFE1FD]/25 border border-[#C9BEFF]/35 flex items-center justify-center shrink-0">
              {current.icon}
            </div>
            <div>
              <h2 className="text-xl font-semibold tracking-tight leading-tight">
                {current.title}
              </h2>
              <p className="text-sm text-slate-300/80 mt-0.5">{current.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close guide"
            className="p-2 rounded-lg text-[#FFB8F5] hover:text-white hover:bg-[#FF8FE8]/20 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Taller fixed-height Page Content — zero scrolling, buttons NEVER jump */}
        <div className="py-5 h-[460px] flex flex-col justify-between gap-3">
          <div key={`body-${page}`} className="overflow-y-auto fin-scroll pr-1 fin-page-in">
            {current.body}
          </div>
          <p className="text-xs text-slate-400 shrink-0">
            You can reopen this Welcome Guide anytime from <strong>Settings</strong>.
          </p>
        </div>

        {/* Footer with Back / Page Dots / Next */}
        <div className="flex items-center justify-between gap-4 pt-5 border-t border-white/12">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={isFirst}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium border bg-white/6 border-white/12 text-slate-200 hover:bg-white/12 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            Back
          </button>

          {/* Clickable page indicator dots */}
          <div className="flex items-center gap-2">
            {pages.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setPage(idx)}
                title={`Page ${idx + 1} of ${pages.length}`}
                className={`h-2.5 rounded-full transition-all ${
                  idx === page
                    ? "w-8 bg-gradient-to-r from-[#7276FF] to-[#FFE1FD]"
                    : "w-2.5 bg-white/25 hover:bg-white/45"
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2.5">
            {isLast && onOpenSettings && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="px-4 py-2 rounded-xl text-sm font-medium border bg-white/8 border-[#C9BEFF]/30 text-[#D3C9FF] hover:bg-white/14 transition-colors"
              >
                Open Settings
              </button>
            )}
            {isLast ? (
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 shadow-md shadow-[#6367FF]/30 transition-all"
              >
                Get Started
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(pages.length - 1, p + 1))}
                className="flex items-center gap-1.5 px-5 py-2 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-[#6367FF] to-[#8494FF] hover:brightness-110 shadow-md shadow-[#6367FF]/30 transition-all"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
