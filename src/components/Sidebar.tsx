import React from "react";
import {
  Film,
  Tv,
  Settings,
  Undo2,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowUpCircle,
  ExternalLink,
  Folders,
} from "lucide-react";
import { UpdateInfo } from "../types";

interface SidebarProps {
  mode: "movies" | "shows";
  onModeChange: (mode: "movies" | "shows") => void;
  onOpenSettings: () => void;
  hasUndo: boolean;
  onUndo: () => void;
  undoBusy: boolean;
  canOpenBothFolders: boolean;
  onOpenBothFolders: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  updateInfo: UpdateInfo | null;
  onOpenUpdate: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  mode,
  onModeChange,
  onOpenSettings,
  hasUndo,
  onUndo,
  undoBusy,
  canOpenBothFolders,
  onOpenBothFolders,
  collapsed,
  onToggleCollapse,
  updateInfo,
  onOpenUpdate,
}) => {
  // Exact pixel geometry (remember root font-size is 20px):
  // Collapsed width = 78px, aside px = 14px -> inner rail = 50px (center = 39px from left edge).
  // Logo = 44px with pl-[3px] -> center = 14 + 3 + 22 = 39px.
  // All buttons have border (1px) + pl-[14px] + 20px icon -> center = 14 + 1 + 14 + 10 = 39px!
  // Fixed button heights keep every collapsed button a crisp square/pill with zero vertical jump.
  const labelTransition =
    "overflow-hidden whitespace-nowrap transition-[opacity,max-width,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]";
  const labelState = collapsed
    ? "max-w-0 opacity-0 -translate-x-2 ml-0 pointer-events-none"
    : "max-w-[180px] opacity-100 translate-x-0 ml-[12px]";

  return (
    <aside
      className={`${
        collapsed ? "w-[78px]" : "w-[276px]"
      } shrink-0 overflow-hidden flex flex-col justify-between py-4 px-[14px] fin-sidebar-dark text-slate-100 transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]`}
    >
      <div>
        {/* Brand header — logo stays dead-centered at 39px from left edge */}
        <div className="flex items-center h-[48px] pl-[3px] mb-2">
          <div className="w-[44px] h-[44px] rounded-xl flex items-center justify-center shrink-0 bg-gradient-to-br from-[#6367FF] via-[#8494FF] to-[#C9BEFF] shadow-lg shadow-[#6367FF]/30">
            <svg
              viewBox="0 0 24 24"
              className="w-[24px] h-[24px] text-white"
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
          <div className={`${labelTransition} ${labelState}`}>
            <div className="text-[17px] font-semibold tracking-tight leading-tight">
              JellySort
            </div>
            <div className="text-[11px] font-medium text-slate-300/80 leading-tight mt-0.5">
              Jellyfin Prep &amp; Renamer
            </div>
          </div>
        </div>

        {/* Dedicated collapse/expand button pinned on exact same 39px icon rail */}
        <div className="mb-3">
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="w-full h-[44px] flex items-center pl-[14px] pr-[10px] rounded-xl border border-transparent text-xs font-medium text-slate-300/90 hover:text-white hover:bg-white/8 transition-colors"
          >
            <span className="relative w-[20px] h-[20px] shrink-0">
              <PanelLeftOpen
                className={`w-[20px] h-[20px] absolute inset-0 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  collapsed ? "opacity-100 scale-100 rotate-0" : "opacity-0 scale-75 -rotate-12"
                }`}
              />
              <PanelLeftClose
                className={`w-[20px] h-[20px] absolute inset-0 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  collapsed ? "opacity-0 scale-75 rotate-12" : "opacity-100 scale-100 rotate-0"
                }`}
              />
            </span>
            <span className={`${labelTransition} ${labelState} text-slate-300/85`}>
              Collapse sidebar
            </span>
          </button>
        </div>

        {/* Two core mode buttons — perfect 50x50 square when collapsed, gliding smoothly to 248x50 */}
        <nav className="space-y-2">
          <button
            type="button"
            onClick={() => onModeChange("movies")}
            title="Movies (TMDb only)"
            className={`w-full h-[50px] flex items-center pl-[14px] pr-[10px] rounded-xl text-sm font-medium transition-colors ${
              mode === "movies"
                ? "bg-gradient-to-r from-[#6367FF]/30 to-[#8494FF]/22 text-white border border-white/75 shadow-sm"
                : "text-slate-300 hover:bg-white/6 border border-transparent"
            }`}
          >
            <Film className="w-[20px] h-[20px] shrink-0" />
            <div className={`${labelTransition} ${labelState} flex flex-col items-start leading-tight`}>
              <span>Movies</span>
              <span
                className={`text-[10px] font-normal ${
                  mode === "movies" ? "text-[#C9BEFF]" : "text-slate-500"
                }`}
              >
                TMDb only
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onModeChange("shows")}
            title="TV Shows (TVDb only)"
            className={`w-full h-[50px] flex items-center pl-[14px] pr-[10px] rounded-xl text-sm font-medium transition-colors ${
              mode === "shows"
                ? "bg-gradient-to-r from-[#6367FF]/30 to-[#8494FF]/22 text-white border border-white/75 shadow-sm"
                : "text-slate-300 hover:bg-white/6 border border-transparent"
            }`}
          >
            <Tv className="w-[20px] h-[20px] shrink-0" />
            <div className={`${labelTransition} ${labelState} flex flex-col items-start leading-tight`}>
              <span>TV Shows</span>
              <span
                className={`text-[10px] font-normal ${
                  mode === "shows" ? "text-[#C9BEFF]" : "text-slate-500"
                }`}
              >
                TVDb only
              </span>
            </div>
          </button>
        </nav>
      </div>

      {/* Bottom utility actions — exact same 39px icon rail */}
      <div className="space-y-1.5 pt-4 border-t border-slate-500/15">
        {updateInfo && (
          <button
            type="button"
            onClick={onOpenUpdate}
            title={`New version ${updateInfo.version} available — click to open GitHub Releases`}
            className="w-full h-[44px] flex items-center pl-[14px] pr-[10px] rounded-xl text-xs font-medium bg-emerald-500/16 border border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/26 transition-colors"
          >
            <span className="relative w-[20px] h-[20px] shrink-0 flex items-center justify-center">
              <ArrowUpCircle className="w-[20px] h-[20px] text-emerald-300" />
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400" />
            </span>
            <span
              className={`${labelTransition} ${labelState} flex-1 flex items-center justify-between gap-2`}
            >
              <span className="truncate">Update {updateInfo.version}</span>
              <ExternalLink className="w-3 h-3 shrink-0 opacity-80" />
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenBothFolders}
          disabled={!canOpenBothFolders}
          title={
            canOpenBothFolders
              ? "Open both Movies & TV Shows folders"
              : "Set your Movies & TV Shows folders in Settings first"
          }
          className={`w-full h-[44px] flex items-center pl-[14px] pr-[10px] rounded-xl border border-transparent text-sm font-medium transition-colors ${
            !canOpenBothFolders
              ? "text-slate-600 cursor-not-allowed"
              : "text-[#D3C9FF] hover:text-white hover:bg-white/6"
          }`}
        >
          <Folders className="w-[20px] h-[20px] shrink-0" />
          <span className={`${labelTransition} ${labelState}`}>Open both folders</span>
        </button>

        <button
          type="button"
          onClick={onUndo}
          disabled={!hasUndo || undoBusy}
          title={hasUndo ? "Preview and undo last action" : "No recent action to undo"}
          className={`w-full h-[44px] flex items-center pl-[14px] pr-[10px] rounded-xl border border-transparent text-sm font-medium transition-colors ${
            !hasUndo || undoBusy
              ? "text-slate-600 cursor-not-allowed"
              : "text-amber-300 hover:bg-amber-400/10"
          }`}
        >
          <Undo2 className="w-[20px] h-[20px] shrink-0" />
          <span className={`${labelTransition} ${labelState}`}>
            {undoBusy ? "Undoing..." : "Undo Last"}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings"
          className="w-full h-[44px] flex items-center pl-[14px] pr-[10px] rounded-xl border border-transparent text-sm font-medium text-slate-300 hover:bg-white/6 transition-colors"
        >
          <Settings className="w-[20px] h-[20px] shrink-0" />
          <span className={`${labelTransition} ${labelState}`}>Settings</span>
        </button>
      </div>
    </aside>
  );
};
