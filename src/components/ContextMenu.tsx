import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Scissors,
  Copy,
  ClipboardPaste,
  FileText,
  FolderOpen,
  Download,
  Trash2,
} from "lucide-react";

interface ContextMenuProps {
  onSaveImage?: (url: string, suggestedName: string) => void;
  onRevealFile?: (path: string) => void;
  onTrashFile?: (path: string, name: string) => void;
  onOpenChange?: (open: boolean) => void;
}

interface MenuState {
  x: number;
  y: number;
  target: HTMLInputElement | HTMLTextAreaElement | null;
  hasSelection: boolean;
  folderPath: string | null;
  filePath: string | null;
  fileName: string | null;
  saveImageUrl: string | null;
  saveImageName: string | null;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({
  onSaveImage,
  onRevealFile,
  onTrashFile,
  onOpenChange,
}) => {
  const [menu, setMenu] = useState<MenuState | null>(null);

  useEffect(() => {
    onOpenChange?.(Boolean(menu));
  }, [menu, onOpenChange]);

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      // Completely block the default WebView2 right-click menu everywhere
      e.preventDefault();

      const el = e.target as HTMLElement | null;
      const isEditable =
        el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
      const selText = window.getSelection()?.toString() ?? "";
      const hasInputSelection =
        isEditable &&
        el.selectionStart !== null &&
        el.selectionEnd !== null &&
        el.selectionEnd > el.selectionStart;

      const folderEl = el?.closest<HTMLElement>("[data-open-folder-path]");
      const folderPath = folderEl?.dataset.openFolderPath || null;

      const fileEl = el?.closest<HTMLElement>("[data-file-path]");
      const filePath = fileEl?.dataset.filePath || null;
      const fileName = fileEl?.dataset.fileName || null;

      const saveImgEl = el?.closest<HTMLElement>("[data-save-image-url]");
      const saveImageUrl = saveImgEl?.dataset.saveImageUrl || null;
      const saveImageName = saveImgEl?.dataset.saveImageName || null;

      // Only show our minimal menu if there's an editable input, selected text, library card folder, media file row, or enlarged poster
      if (!isEditable && !selText && !folderPath && !filePath && !saveImageUrl) {
        setMenu(null);
        return;
      }

      const menuW = 260;
      const menuH =
        (isEditable ? 204 : selText ? 62 : 0) +
        (folderPath ? 52 : 0) +
        (filePath ? 98 : 0) +
        (saveImageUrl ? 52 : 0);
      const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
      const y = Math.min(e.clientY, window.innerHeight - menuH - 8);

      setMenu({
        x: Math.max(8, x),
        y: Math.max(8, y),
        target: isEditable ? el : null,
        hasSelection: hasInputSelection || selText.length > 0,
        folderPath,
        filePath,
        fileName,
        saveImageUrl,
        saveImageName,
      });
    };

    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };

    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("mousedown", close);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("mousedown", close);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  if (!menu) return null;

  const setInputValue = (el: HTMLInputElement | HTMLTextAreaElement, nextVal: string, caret: number) => {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, nextVal);
    else el.value = nextVal;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.focus();
    el.setSelectionRange(caret, caret);
  };

  const handleCut = async () => {
    const el = menu.target;
    if (!el || el.selectionStart === null || el.selectionEnd === null) return;
    const selected = el.value.slice(el.selectionStart, el.selectionEnd);
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(selected);
    } catch {
      document.execCommand("cut");
      setMenu(null);
      return;
    }
    const start = el.selectionStart;
    const next = el.value.slice(0, start) + el.value.slice(el.selectionEnd);
    setInputValue(el, next, start);
    setMenu(null);
  };

  const handleCopy = async () => {
    const el = menu.target;
    const text =
      el && el.selectionStart !== null && el.selectionEnd !== null
        ? el.value.slice(el.selectionStart, el.selectionEnd)
        : window.getSelection()?.toString() ?? "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      document.execCommand("copy");
    }
    setMenu(null);
  };

  const handlePaste = async (plainTextOnly: boolean) => {
    const el = menu.target;
    if (!el) return;
    try {
      const clip = await navigator.clipboard.readText();
      const text = plainTextOnly ? clip.replace(/[\r\n\t]+/g, " ") : clip;
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      const next = el.value.slice(0, start) + text + el.value.slice(end);
      setInputValue(el, next, start + text.length);
    } catch {
      el.focus();
      document.execCommand("paste");
    }
    setMenu(null);
  };

  const handleOpenFolder = async () => {
    if (!menu.folderPath) return;
    const targetPath = menu.folderPath;
    setMenu(null);
    try {
      await invoke("cmd_open_in_explorer", { path: targetPath });
    } catch {
      // ignore if folder no longer exists
    }
  };

  const handleSaveImage = () => {
    if (!menu.saveImageUrl) return;
    const url = menu.saveImageUrl;
    const name = menu.saveImageName || "poster.jpg";
    setMenu(null);
    onSaveImage?.(url, name);
  };

  const handleRevealFile = () => {
    if (!menu.filePath) return;
    const targetPath = menu.filePath;
    setMenu(null);
    onRevealFile?.(targetPath);
  };

  const handleTrashFile = () => {
    if (!menu.filePath) return;
    const targetPath = menu.filePath;
    const targetName = menu.fileName || "file";
    setMenu(null);
    onTrashFile?.(targetPath, targetName);
  };

  const itemCls =
    "w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs text-slate-100 hover:bg-[#6367FF]/28 transition-colors text-left disabled:opacity-40 disabled:hover:bg-transparent";

  const showTextItems = Boolean(menu.target || menu.hasSelection);

  return (
    <div
      key={`${menu.x}-${menu.y}`}
      style={{
        left: menu.x,
        top: menu.y,
        backdropFilter: "blur(24px)",
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      className="fixed z-[110] w-[260px] rounded-xl p-1.5 bg-[#121327]/95 border border-[#8494FF]/28 shadow-2xl shadow-black/60 fin-menu-in"
    >
      {menu.saveImageUrl && (
        <button
          type="button"
          onClick={handleSaveImage}
          className={itemCls}
        >
          <Download className="w-3.5 h-3.5 text-[#FFE1FD]" />
          Save image to...
        </button>
      )}
      {menu.saveImageUrl && (menu.filePath || menu.folderPath || showTextItems) && (
        <div className="my-1 border-t border-white/10" />
      )}
      {menu.filePath && (
        <>
          <button
            type="button"
            onClick={handleRevealFile}
            className={itemCls}
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#92A0FF]" />
            View in folder
          </button>
          <div className="my-1 border-t border-white/10" />
          <button
            type="button"
            onClick={handleTrashFile}
            title="Moves file to Recycle Bin / Trash (not permanently deleted)"
            className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-xs text-rose-300 hover:bg-rose-500/20 hover:text-rose-100 transition-colors text-left"
          >
            <span className="flex items-center gap-2.5">
              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
              Delete file
            </span>
            <span className="text-[10px] text-rose-300/70">Trash</span>
          </button>
        </>
      )}
      {menu.filePath && (menu.folderPath || showTextItems) && (
        <div className="my-1 border-t border-white/10" />
      )}
      {menu.folderPath && (
        <button
          type="button"
          onClick={handleOpenFolder}
          className={itemCls}
        >
          <FolderOpen className="w-3.5 h-3.5 text-[#92A0FF]" />
          Open folder
        </button>
      )}
      {menu.folderPath && showTextItems && (
        <div className="my-1 border-t border-white/10" />
      )}
      {menu.target && (
        <button
          type="button"
          onClick={handleCut}
          disabled={!menu.hasSelection}
          className={itemCls}
        >
          <Scissors className="w-3.5 h-3.5 text-[#C9BEFF]" />
          Cut
        </button>
      )}
      {showTextItems && (
        <button
          type="button"
          onClick={handleCopy}
          disabled={!menu.hasSelection}
          className={itemCls}
        >
          <Copy className="w-3.5 h-3.5 text-[#C9BEFF]" />
          Copy
        </button>
      )}
      {menu.target && (
        <>
          <button
            type="button"
            onClick={() => handlePaste(false)}
            className={itemCls}
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-[#8494FF]" />
            Paste
          </button>
          <button
            type="button"
            onClick={() => handlePaste(true)}
            className={itemCls}
          >
            <FileText className="w-3.5 h-3.5 text-[#FFDBFD]" />
            Paste as plain text
          </button>
        </>
      )}
    </div>
  );
};
