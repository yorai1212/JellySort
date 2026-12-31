import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronUp, Pin, Check, Search, GripVertical } from "lucide-react";
import { SUBTITLE_LANGUAGES, getLanguageName } from "../languages";

interface LanguageDropdownProps {
  selectedLang: string;
  pinnedLangs: string[];
  onSelect: (code: string) => void;
  onTogglePin: (code: string) => void;
  onReorderPinned: (nextPinned: string[]) => void;
  theme: "dark" | "light";
}

export const LanguageDropdown: React.FC<LanguageDropdownProps> = ({
  selectedLang,
  pinnedLangs,
  onSelect,
  onTogglePin,
  onReorderPinned,
}) => {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  // Commit pinned language pointer reorder on pointerup
  useEffect(() => {
    if (dragIdx === null) return;
    const onUp = () => {
      if (overIdx !== null && overIdx !== dragIdx) {
        const next = [...pinnedLangs];
        const [moved] = next.splice(dragIdx, 1);
        next.splice(overIdx, 0, moved);
        onReorderPinned(next);
      }
      setDragIdx(null);
      setOverIdx(null);
    };
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [dragIdx, overIdx, pinnedLangs, onReorderPinned]);

  const { pinned, others } = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const pinSet = new Set(pinnedLangs);
    // Preserve exact user-defined order for pinned languages
    const pinnedOrdered = pinnedLangs
      .map((code) => ({ code, name: getLanguageName(code) }))
      .filter(
        (l) => !q || l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q)
      );
    const othersList = SUBTITLE_LANGUAGES.filter(
      (l) =>
        !pinSet.has(l.code) &&
        (!q || l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q))
    );
    return {
      pinned: pinnedOrdered,
      others: othersList,
    };
  }, [filter, pinnedLangs]);

  const renderRow = (
    code: string,
    name: string,
    isPinned: boolean,
    pinnedPosition?: number
  ) => {
    const active = selectedLang === code;
    const isDragging = isPinned && dragIdx === pinnedPosition;
    const isOver = isPinned && dragIdx !== null && overIdx === pinnedPosition && overIdx !== dragIdx;
    const canDrag = isPinned && !filter.trim() && pinnedPosition !== undefined;

    return (
      <div
        key={code}
        onPointerEnter={() => {
          if (canDrag && dragIdx !== null) setOverIdx(pinnedPosition);
        }}
        className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-colors select-none ${
          isDragging
            ? "bg-[#6367FF]/35 ring-1 ring-white/50 text-white"
            : isOver
            ? "bg-[#8494FF]/25 border-t-2 border-t-[#FFDBFD] text-white"
            : active
            ? "bg-[#6367FF]/24 text-white"
            : "hover:bg-white/8 text-slate-200"
        }`}
        onClick={() => {
          if (dragIdx !== null) return;
          onSelect(code);
          setOpen(false);
          setFilter("");
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {canDrag && (
            <span
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragIdx(pinnedPosition);
                setOverIdx(pinnedPosition);
              }}
              onClick={(e) => e.stopPropagation()}
              title="Drag to reorder pinned languages"
              className="p-0.5 cursor-grab active:cursor-grabbing text-slate-400 hover:text-white touch-none"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </span>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin(code);
            }}
            title={isPinned ? "Unpin language" : "Pin language to top (max 5)"}
            className={`p-1 rounded-md transition-colors ${
              isPinned
                ? "text-[#FFDBFD] hover:bg-[#FFDBFD]/15"
                : "text-slate-500 hover:text-slate-200 hover:bg-white/8"
            }`}
          >
            <Pin className="w-3.5 h-3.5" fill={isPinned ? "currentColor" : "none"} />
          </button>
          <span className="text-sm truncate">{name}</span>
          <span className="text-[11px] font-mono text-slate-400">({code})</span>
        </div>
        {active && <Check className="w-3.5 h-3.5 shrink-0 text-[#C9BEFF]" />}
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      className="relative"
      title="English (en) is pinned by default. You can unpin it, pin up to 5 languages, and drag pinned languages to reorder them."
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium transition-all border bg-white/5 border-[#C9BEFF]/25 text-slate-100 hover:bg-white/10"
      >
        <span className="text-slate-400 text-xs">Subtitle:</span>
        <span>
          {getLanguageName(selectedLang)} ({selectedLang})
        </span>
        <ChevronUp
          className={`w-4 h-4 transition-transform text-slate-400 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          className="absolute bottom-full left-0 mb-2 w-72 rounded-2xl p-2 shadow-2xl z-50 bg-[#181432]/95 border border-[#C9BEFF]/25 fin-dropdown-up-in"
          style={{ backdropFilter: "blur(24px)" }}
        >
          <div className="relative mb-2">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter language..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg outline-none border bg-white/6 border-white/12 text-slate-100 placeholder-slate-400 focus:border-[#8494FF]/70"
            />
          </div>

          <div className="max-h-60 overflow-y-auto fin-scroll space-y-0.5 pr-1">
            {pinned.length > 0 && (
              <>
                <div className="px-2 pt-1 pb-1 text-[10px] font-semibold tracking-wider uppercase text-[#C9BEFF] flex items-center justify-between">
                  <span>Pinned ({pinnedLangs.length}/5)</span>
                  <span className="font-normal normal-case text-slate-400">drag to reorder</span>
                </div>
                {pinned.map((l, idx) => renderRow(l.code, l.name, true, idx))}
                <div className="my-1.5 border-t border-slate-500/15" />
              </>
            )}
            {others.map((l) => renderRow(l.code, l.name, false))}
            {pinned.length === 0 && others.length === 0 && (
              <div className="py-4 text-center text-xs text-slate-400">No matches</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
