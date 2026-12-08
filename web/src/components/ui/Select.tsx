import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, ChevronDownIcon } from "./Icons";

export interface SelectOption<T extends string | number = string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export interface SelectProps<T extends string | number = string> {
  value: T;
  onChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  placeholder?: string;
  disabled?: boolean;
  error?: boolean | string;
  size?: "sm" | "md";
  variant?: "default" | "ghost";
  align?: "left" | "right";
  menuMinWidth?: number;
  icon?: React.ReactNode;
  className?: string;
  menuClassName?: string;
  "aria-label"?: string;
}

interface MenuPosition {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  minWidth: number;
}

export function Select<T extends string | number = string>({
  value,
  onChange,
  options,
  placeholder = "Select...",
  disabled = false,
  error,
  size = "md",
  variant = "default",
  align = "left",
  menuMinWidth,
  icon,
  className = "",
  menuClassName = "",
  "aria-label": ariaLabel,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [pos, setPos] = useState<MenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const hasError = Boolean(error);

  const selectedOption = options.find((opt) => opt.value === value);

  const findNextEnabledIndex = (start: number, step: 1 | -1): number => {
    if (options.length === 0) return -1;
    let idx = start;
    for (let i = 0; i < options.length; i++) {
      idx = (idx + step + options.length) % options.length;
      if (!options[idx]?.disabled) return idx;
    }
    return -1;
  };

  const openMenu = () => {
    if (disabled) return;
    const selectedIdx = options.findIndex((o) => o.value === value && !o.disabled);
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : findNextEnabledIndex(-1, 1));
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const measuredHeight = menuRef.current?.offsetHeight ?? Math.min(options.length * 34 + 12, 240);
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const openUpward = spaceBelow < measuredHeight + 10 && spaceAbove > spaceBelow;
      const minWidth = Math.max(rect.width, menuMinWidth ?? 0);

      const nextPos: MenuPosition = { minWidth };
      if (openUpward) {
        nextPos.bottom = window.innerHeight - rect.top + 6;
      } else {
        nextPos.top = rect.bottom + 6;
      }

      if (align === "right") {
        const rightOffset = Math.max(8, window.innerWidth - rect.right);
        nextPos.right = Math.min(rightOffset, window.innerWidth - minWidth - 8);
      } else {
        const maxLeft = Math.max(8, window.innerWidth - minWidth - 8);
        nextPos.left = Math.min(Math.max(8, rect.left), maxLeft);
      }

      setPos(nextPos);
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, options.length, align, menuMinWidth]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Tab") {
        setOpen(false);
        if (e.key === "Escape") triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) => findNextEnabledIndex(prev, 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) => findNextEnabledIndex(prev < 0 ? 0 : prev, -1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const opt = options[highlightedIndex];
      if (opt && !opt.disabled) {
        onChange(opt.value);
        setOpen(false);
      }
    }
  };

  const sizeCls =
    size === "sm"
      ? "gap-1 rounded-md px-2 py-1 text-[11px]"
      : "gap-2 rounded-lg px-2.5 py-1.5 text-xs";

  const variantCls =
    variant === "ghost"
      ? "border border-transparent bg-transparent hover:bg-white/5"
      : hasError
      ? "border border-red/60 bg-surface focus-visible:border-red"
      : open
      ? "border border-mint bg-surface"
      : "border border-border bg-surface hover:border-border/80 focus-visible:border-mint";

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-haspopup="listbox"
        disabled={disabled}
        data-ui="select"
        data-error={hasError ? "true" : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={`inline-flex cursor-pointer items-center justify-between text-ink outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${sizeCls} ${variantCls} ${className}`.trim()}
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {(selectedOption?.icon ?? icon) && (
            <span className="shrink-0 text-muted">{selectedOption?.icon ?? icon}</span>
          )}
          <span className="truncate">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <span
          className={`shrink-0 text-muted transition-transform duration-150 ${
            open ? "rotate-180 text-mint" : ""
          }`}
        >
          <ChevronDownIcon size={size === "sm" ? 12 : 14} />
        </span>
      </button>

      {open &&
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
              right: pos?.right,
              minWidth: pos?.minWidth,
            }}
            className={`z-[200] max-h-60 overflow-y-auto rounded-xl border border-border bg-panel p-1 shadow-[0_14px_36px_rgba(0,0,0,0.45)] ${menuClassName}`.trim()}
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightedIndex;
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={opt.disabled}
                  onMouseEnter={() => !opt.disabled && setHighlightedIndex(idx)}
                  onClick={() => {
                    if (opt.disabled) return;
                    onChange(opt.value);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    isSelected
                      ? "bg-mint/15 font-semibold text-mint"
                      : isHighlighted
                      ? "bg-card text-ink"
                      : "text-ink/90 hover:bg-card"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2 truncate">
                    {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                    <span className="truncate">{opt.label}</span>
                  </span>
                  {isSelected && (
                    <span className="shrink-0 text-mint">
                      <CheckIcon size={12} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}

Select.displayName = "Select";
