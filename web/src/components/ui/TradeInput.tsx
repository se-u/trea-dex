import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, ChevronDownIcon } from "./Icons";

export interface TradeInputOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
}

export interface TradeInputProps<T extends string = string> {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  options?: readonly TradeInputOption<T>[];
  selectedOption?: T;
  onSelectOption?: (value: T) => void;
  unitLabel?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  disabled?: boolean;
  readOnly?: boolean;
  accent?: "default" | "mint" | "red";
  className?: string;
}

interface MenuPosition {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
}

export function TradeInput<T extends string = string>({
  label,
  value,
  onChange,
  options = [],
  selectedOption,
  onSelectOption,
  unitLabel,
  inputMode = "decimal",
  disabled = false,
  readOnly = false,
  accent = "default",
  className = "",
}: TradeInputProps<T>) {
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pos, setPos] = useState<MenuPosition | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const currentOpt =
    options.find((o) => o.value === selectedOption) || options[0];

  const isFloating =
    focused || (value !== undefined && String(value).length > 0);

  useLayoutEffect(() => {
    if (!open || !containerRef.current) return;

    const updatePosition = () => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const measuredHeight =
        menuRef.current?.offsetHeight ?? Math.min(options.length * 56 + 12, 240);
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const openUpward = spaceBelow < measuredHeight + 10 && spaceAbove > spaceBelow;

      setPos({
        top: openUpward ? undefined : rect.bottom + 6,
        bottom: openUpward ? window.innerHeight - rect.top + 6 : undefined,
        left: Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - rect.width - 8)),
        width: rect.width,
      });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const borderCls = focused
    ? accent === "red"
      ? "border-red/70"
      : "border-mint/70"
    : open
    ? "border-mint/50"
    : "border-border hover:border-border/80";

  const valueColorCls =
    accent === "mint"
      ? "text-mint"
      : accent === "red"
      ? "text-red"
      : "text-ink";

  return (
    <div ref={containerRef} className={`relative w-full select-none ${className}`.trim()}>
      <div
        onClick={() => {
          if (!disabled && !readOnly) inputRef.current?.focus();
        }}
        className={`flex h-12 cursor-text items-center justify-between rounded-xl border bg-surface px-3 transition-colors ${borderCls} ${
          disabled ? "cursor-not-allowed opacity-50" : ""
        }`}
      >
        <div className="relative flex h-full min-w-0 flex-1 items-center">
          <label
            className={`pointer-events-none absolute left-0 transition-all duration-150 ${
              isFloating
                ? "top-1.5 text-[10px] font-medium text-muted"
                : "top-1/2 -translate-y-1/2 text-xs font-medium text-muted"
            }`}
          >
            {label}
          </label>

          <input
            ref={inputRef}
            type="text"
            inputMode={inputMode}
            value={value}
            disabled={disabled}
            readOnly={readOnly}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(e) => onChange(e.target.value)}
            className={`w-full bg-transparent pt-3.5 font-mono text-xs font-semibold outline-none ${valueColorCls}`}
          />
        </div>

        {options.length > 0 ? (
          <button
            type="button"
            disabled={disabled}
            aria-expanded={open}
            aria-controls={listboxId}
            aria-haspopup="listbox"
            onClick={(e) => {
              e.stopPropagation();
              if (!disabled) setOpen((prev) => !prev);
            }}
            className="ml-2 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold text-ink/90 transition-colors hover:bg-card hover:text-ink"
          >
            <span>{currentOpt?.label}</span>
            <span
              className={`text-muted transition-transform duration-150 ${
                open ? "rotate-180 text-mint" : ""
              }`}
            >
              <ChevronDownIcon size={12} />
            </span>
          </button>
        ) : unitLabel ? (
          <span className="ml-2 shrink-0 text-[11px] font-semibold text-muted">
            {unitLabel}
          </span>
        ) : null}
      </div>

      {open &&
        options.length > 0 &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            style={{
              position: "fixed",
              top: pos?.top,
              bottom: pos?.bottom,
              left: pos?.left,
              width: pos?.width,
            }}
            className="z-[200] rounded-xl border border-border bg-panel p-1 shadow-[0_14px_36px_rgba(0,0,0,0.45)] backdrop-blur-md"
          >
            {options.map((opt) => {
              const isSelected = opt.value === currentOpt?.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onSelectOption?.(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition-colors ${
                    isSelected ? "bg-mint/12" : "hover:bg-card"
                  }`}
                >
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-medium ${
                        isSelected ? "text-mint" : "text-ink"
                      }`}
                    >
                      {opt.label}
                    </p>
                    {opt.description && (
                      <p className="mt-0.5 text-[10.5px] leading-snug text-muted">
                        {opt.description}
                      </p>
                    )}
                  </div>

                  {isSelected && (
                    <span className="shrink-0 text-mint">
                      <CheckIcon size={13} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}

TradeInput.displayName = "TradeInput";
