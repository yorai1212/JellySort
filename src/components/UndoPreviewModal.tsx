import React, { useState } from "react";
import { X, Undo2, FolderMinus, ArrowRight, FileVideo, Check } from "lucide-react";
import { UndoLog } from "../types";

interface UndoPreviewModalProps {
  log: UndoLog;
  busy: boolean;
  onConfirm: (selectedMoveIndices: number[], selectedDirIndices: number[]) => void;
  onClose: () => void;
}

function baseName(p: string): string {
  const idx = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
  return idx >= 0 ? p.slice(idx + 1) : p;
}

export const UndoPreviewModal: React.FC<UndoPreviewModalProps> = ({
  log,
  busy,
  onConfirm,
  onClose,
}) => {
  const [selectedMoves, setSelectedMoves] = useState<Set<number>>(
    () => new Set(log.moves.map((_, i) => i))
  );
  const [selectedDirs, setSelectedDirs] = useState<Set<number>>(
    () => new Set(log.created_dirs.map((_, i) => i))
  );

  const toggleMove = (idx: number) => {
    setSelectedMoves((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const toggleDir = (idx: number) => {
    setSelectedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const totalSelected = selectedMoves.size + selectedDirs.size;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm fin-backdrop-in">
      <div className="w-full max-w-xl rounded-2xl p-5 shadow-2xl fin-glass-dark text-slate-100 fin-modal-in">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-500/15">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
              <Undo2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold leading-tight">Preview Undo Last Action</h3>
              <p className="text-xs mt-0.5 text-slate-400">
                Check only the files and folders you want to undo. Unchecked items stay as they are.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/8 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="py-4 max-h-80 overflow-y-auto fin-scroll space-y-4 pr-1">
          {log.moves.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                  Files to Rename Back ({selectedMoves.size}/{log.moves.length})
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSelectedMoves(new Set(log.moves.map((_, i) => i)))}
                    className="text-sky-400 hover:underline"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedMoves(new Set())}
                    className="text-slate-400 hover:underline"
                  >
                    None
                  </button>
                </div>
              </div>
              {log.moves.map((m, i) => {
                const checked = selectedMoves.has(i);
                return (
                  <button
                    key={`${m.destination}-${i}`}
                    type="button"
                    onClick={() => toggleMove(i)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs text-left transition-colors ${
                      checked
                        ? "bg-white/5 border-white/12 text-slate-200"
                        : "bg-white/2 border-white/6 text-slate-500 opacity-60"
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded shrink-0 flex items-center justify-center border ${
                        checked
                          ? "bg-amber-500 border-amber-400 text-white"
                          : "border-slate-500 bg-transparent"
                      }`}
                    >
                      {checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    <FileVideo className="w-3.5 h-3.5 shrink-0 text-sky-400" />
                    <span className="font-mono truncate flex-1" title={m.destination}>
                      {baseName(m.destination)}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                    <span className="font-mono truncate flex-1 text-emerald-400" title={m.source}>
                      {baseName(m.source)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {log.created_dirs.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">
                  Empty Folders to Remove ({selectedDirs.size}/{log.created_dirs.length})
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSelectedDirs(new Set(log.created_dirs.map((_, i) => i)))}
                    className="text-amber-400 hover:underline"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDirs(new Set())}
                    className="text-slate-400 hover:underline"
                  >
                    None
                  </button>
                </div>
              </div>
              {log.created_dirs.map((d, i) => {
                const checked = selectedDirs.has(i);
                return (
                  <button
                    key={`${d}-${i}`}
                    type="button"
                    onClick={() => toggleDir(i)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs text-left transition-colors ${
                      checked
                        ? "bg-amber-500/10 border-amber-400/25 text-amber-200"
                        : "bg-white/2 border-white/6 text-slate-500 opacity-60"
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded shrink-0 flex items-center justify-center border ${
                        checked
                          ? "bg-amber-500 border-amber-400 text-white"
                          : "border-slate-500 bg-transparent"
                      }`}
                    >
                      {checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    <FolderMinus className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                    <span className="font-mono truncate" title={d}>
                      {d}
                    </span>
                  </button>
                );
              })}
              <p className="text-[11px] text-slate-400">
                Folders are only removed if they are completely empty.
              </p>
            </div>
          )}

          {log.moves.length === 0 && log.created_dirs.length === 0 && (
            <div className="py-6 text-center text-xs text-slate-400">
              No changes recorded in the last action.
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-500/15">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-white/8 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() =>
              onConfirm(Array.from(selectedMoves), Array.from(selectedDirs))
            }
            disabled={busy || totalSelected === 0}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 shadow-md shadow-amber-500/20 transition-all disabled:opacity-50"
          >
            {busy ? "Undoing..." : `Undo Selected (${totalSelected})`}
          </button>
        </div>
      </div>
    </div>
  );
};
