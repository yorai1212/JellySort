import React from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

interface ScrollExpandBarProps {
  expanded: boolean;
  disabled: boolean;
  totalCount: number;
  progress: number; // 0..100 controlled by parent card's wheel handler
  variant?: "primary" | "blush";
  onToggle: () => void;
}

export const ScrollExpandBar: React.FC<ScrollExpandBarProps> = ({
  expanded,
  disabled,
  totalCount,
  progress,
  variant = "primary",
  onToggle,
}) => {
  const baseCls = disabled
    ? "bg-white/4 border-white/10 text-slate-500 opacity-45 cursor-not-allowed"
    : variant === "blush"
    ? "bg-[#FFE1FD]/12 hover:bg-[#FFE1FD]/20 border-[#FFE1FD]/28 text-[#FFE1FD]"
    : "bg-[#92A0FF]/16 hover:bg-[#92A0FF]/26 border-[#92A0FF]/30 text-[#FFE1FD]";

  const fillCls =
    variant === "blush"
      ? "bg-gradient-to-r from-[#D3C9FF]/50 to-[#FFE1FD]/60"
      : "bg-gradient-to-r from-[#7276FF]/60 via-[#92A0FF]/60 to-[#FFE1FD]/50";

  return (
    <button
      type="button"
      onClick={() => {
        if (disabled) return;
        onToggle();
      }}
      // Deliberately block wheel-expand when hovered directly over the bar itself!
      onWheel={(e) => {
        e.stopPropagation();
      }}
      disabled={disabled}
      title={
        disabled
          ? "All items are already visible"
          : expanded
          ? `Click (or scroll up inside the box) to collapse (${totalCount} total)`
          : `Click (or scroll down inside the box) to expand (${totalCount} total)`
      }
      className={`relative mt-3 w-full py-1.5 rounded-xl overflow-hidden flex items-center justify-center border transition-all duration-200 ${baseCls}`}
    >
      {/* Smooth 2-tick scroll-wheel progress fill */}
      {!disabled && progress > 0 && (
        <span
          className={`absolute inset-y-0 left-0 ${fillCls} transition-[width] duration-150 ease-out pointer-events-none`}
          style={{ width: `${progress}%` }}
        />
      )}
      <span className="relative z-10 flex items-center justify-center">
        {expanded ? (
          <ChevronUp className="w-4 h-4 transition-transform duration-200" />
        ) : (
          <ChevronDown className="w-4 h-4 transition-transform duration-200" />
        )}
      </span>
    </button>
  );
};
