import React, { useEffect, useState } from "react";
import { Scissors, Copy, ClipboardPaste, FileText } from "lucide-react";

interface MenuState {
  x: number;
  y: number;
  target: HTMLInputElement | HTMLTextAreaElement | null;
  hasSelection: boolean;
}

export const ContextMenu: React.FC = () => {
  const [menu, setMenu] = useState<MenuState | null>(null);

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

      // Only show our minimal menu if there's an editable input or selected text
      if (!isEditable && !selText) {
        setMenu(null);
        return;
      }

      const menuW = 260;
      const menuH = isEditable ? 204 : 62;
      const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
      const y = Math.min(e.clientY, window.innerHeight - menuH - 8);

      setMenu({
        x: Math.max(8, x),
        y: Math.max(8, y),
        target: isEditable ? el : null,
        hasSelection: hasInputSelection || selText.length > 0,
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

  const itemCls =
    "w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs text-slate-100 hover:bg-[#6367FF]/28 transition-colors text-left disabled:opacity-40 disabled:hover:bg-transparent";

  return (
    <div
      style={{
        left: menu.x,
        top: menu.y,
        backdropFilter: "blur(24px)",
      }}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-[100] w-[260px] rounded-xl p-1.5 bg-[#121327]/95 border border-[#8494FF]/28 shadow-2xl shadow-black/60"
    >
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
      <button
        type="button"
        onClick={handleCopy}
        disabled={!menu.hasSelection}
        className={itemCls}
      >
        <Copy className="w-3.5 h-3.5 text-[#C9BEFF]" />
        Copy
      </button>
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
