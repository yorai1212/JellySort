import React from "react";
import { X, Sparkles, Calendar } from "lucide-react";
import { TvdbEpisode, pad2 } from "../types";

interface SpecialsModalProps {
  showName: string;
  specials: TvdbEpisode[];
  onClose: () => void;
  theme: "dark" | "light";
}

export const SpecialsModal: React.FC<SpecialsModalProps> = ({
  showName,
  specials,
  onClose,
  theme,
}) => {
  const isDark = theme === "dark";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm fin-backdrop-in">
      <div
        className={`w-full max-w-lg rounded-2xl p-5 shadow-2xl fin-modal-in ${
          isDark ? "fin-glass-dark text-slate-100" : "fin-glass-light text-slate-900"
        }`}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-500/15">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold leading-tight">
                Specials &amp; Extras — {showName}
              </h3>
              <p className={`text-xs mt-0.5 ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                {specials.length} {specials.length === 1 ? "special" : "specials"} listed on TVDb
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-1.5 rounded-lg ${
              isDark ? "hover:bg-white/8 text-slate-400" : "hover:bg-slate-900/8 text-slate-500"
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="py-3 max-h-80 overflow-y-auto fin-scroll space-y-1.5 pr-1">
          {specials.length === 0 ? (
            <div className={`py-8 text-center text-xs ${isDark ? "text-slate-400" : "text-slate-500"}`}>
              No specials found on TVDb for this show.
            </div>
          ) : (
            specials.map((ep) => (
              <div
                key={ep.id}
                className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl border ${
                  isDark
                    ? "bg-white/4 border-white/8 text-slate-100"
                    : "bg-slate-50 border-slate-900/8 text-slate-800"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`shrink-0 text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md ${
                      isDark
                        ? "bg-indigo-500/20 text-indigo-300 border border-indigo-400/25"
                        : "bg-indigo-100 text-indigo-700"
                    }`}
                  >
                    S00E{pad2(ep.number)}
                  </span>
                  <span className="text-sm truncate" title={ep.name}>
                    {ep.name}
                  </span>
                </div>
                {ep.aired && (
                  <span
                    className={`shrink-0 flex items-center gap-1 text-[11px] ${
                      isDark ? "text-slate-400" : "text-slate-500"
                    }`}
                  >
                    <Calendar className="w-3 h-3" />
                    {ep.aired}
                  </span>
                )}
              </div>
            ))
          )}
        </div>

        <div className="flex justify-end pt-3 border-t border-slate-500/15">
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-1.5 rounded-xl text-xs font-medium transition-colors ${
              isDark ? "bg-white/8 hover:bg-white/12 text-slate-200" : "bg-slate-200/80 hover:bg-slate-300/70 text-slate-800"
            }`}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
