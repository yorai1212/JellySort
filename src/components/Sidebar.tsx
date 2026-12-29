import React, { useState } from "react";
import { Film, Tv, Settings, Undo2, PanelLeftClose, PanelLeftOpen } from "lucide-react";

interface SidebarProps {
  mode: "movies" | "shows";
  onModeChange: (mode: "movies" | "shows") => void;
  onOpenSettings: () => void;
  hasUndo: boolean;
  onUndo: () => void;
  undoBusy: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  mode,
  onModeChange,
  onOpenSettings,
  hasUndo,
  onUndo,
  undoBusy,
}) => {
  const [collapsed, setCollapsed] = useState(true);

  return (
    <aside
      className={`${
        collapsed ? "w-[78px] px-2.5" : "w-[272px] px-4"
      } shrink-0 flex flex-col justify-between py-4 fin-sidebar-dark text-slate-100 transition-all duration-200`}
    >
      <div>
        {/* Brand header + collapse toggle */}
        <div
          className={`flex items-center ${
            collapsed ? "flex-col gap-3 px-0" : "justify-between px-1"
          } pt-1 pb-5`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-gradient-to-br from-[#6367FF] via-[#8494FF] to-[#C9BEFF] shadow-lg shadow-[#6367FF]/30">
              <svg
                viewBox="0 0 24 24"
                className="w-5 h-5 text-white"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12c0-4.4 3.1-8 7-8s7 3.6 7 8c0 1.4-1.2 2.4-2.5 2.4H7.5C6.2 14.4 5 13.4 5 12Z" />
                <path d="M8.5 14.5c0 2.5-.8 4.2-.8 5.5" />
                <path d="M12 14.5v5.5" />
                <path d="M15.5 14.5c0 2.5.8 4.2.8 5.5" />
              </svg>
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-[17px] font-semibold tracking-tight leading-tight">
                  JellySort
                </div>
                <div className="text-[11px] font-medium text-slate-300/80 leading-tight mt-0.5 whitespace-nowrap">
                  Jellyfin Prep &amp; Renamer
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Two core mode buttons */}
        <nav className="space-y-1.5">
          <button
            type="button"
            onClick={() => onModeChange("movies")}
            title="Movies (TMDb only)"
            className={`w-full flex items-center ${
              collapsed ? "justify-center px-0" : "gap-3 px-3"
            } py-2.5 rounded-xl text-sm font-medium transition-all ${
              mode === "movies"
                ? "bg-gradient-to-r from-[#6367FF]/30 to-[#8494FF]/22 text-white border border-white/75 shadow-sm"
                : "text-slate-300 hover:bg-white/5 border border-transparent"
            }`}
          >
            <Film className="w-4 h-4 shrink-0" />
            {!collapsed && (
              <div className="flex flex-col items-start leading-tight">
                <span>Movies</span>
                <span
                  className={`text-[10px] font-normal ${
                    mode === "movies" ? "text-[#C9BEFF]" : "text-slate-500"
                  }`}
                >
                  TMDb only
                </span>
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => onModeChange("shows")}
            title="TV Shows (TVDb only)"
            className={`w-full flex items-center ${
              collapsed ? "justify-center px-0" : "gap-3 px-3"
            } py-2.5 rounded-xl text-sm font-medium transition-all ${
              mode === "shows"
                ? "bg-gradient-to-r from-[#6367FF]/30 to-[#8494FF]/22 text-white border border-white/75 shadow-sm"
                : "text-slate-300 hover:bg-white/5 border border-transparent"
            }`}
          >
            <Tv className="w-4 h-4 shrink-0" />
            {!collapsed && (
              <div className="flex flex-col items-start leading-tight">
                <span>TV Shows</span>
                <span
                  className={`text-[10px] font-normal ${
                    mode === "shows" ? "text-[#C9BEFF]" : "text-slate-500"
                  }`}
                >
                  TVDb only
                </span>
              </div>
            )}
          </button>
        </nav>
      </div>

      {/* Bottom utility actions */}
      <div className="space-y-1.5 pt-4 border-t border-slate-500/15">
        <button
          type="button"
          onClick={onUndo}
          disabled={!hasUndo || undoBusy}
          title={hasUndo ? "Preview and undo last action" : "No recent action to undo"}
          className={`w-full flex items-center ${
            collapsed ? "justify-center px-0" : "gap-2.5 px-3"
          } py-2 rounded-xl text-sm font-medium transition-all ${
            !hasUndo || undoBusy
              ? "text-slate-600 cursor-not-allowed"
              : "text-amber-300 hover:bg-amber-400/10"
          }`}
        >
          <Undo2 className="w-4 h-4 shrink-0" />
          {!collapsed && <span>{undoBusy ? "Undoing..." : "Undo Last"}</span>}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings"
          className={`w-full flex items-center ${
            collapsed ? "justify-center px-0" : "gap-2.5 px-3"
          } py-2 rounded-xl text-sm font-medium text-slate-300 hover:bg-white/6 transition-all`}
        >
          <Settings className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Settings</span>}
        </button>
      </div>
    </aside>
  );
};
