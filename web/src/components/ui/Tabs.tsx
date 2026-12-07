import React from "react";

export type TabsVariant = "underline" | "segmented";

export interface TabItem<T extends string = string> {
  value: T;
  label: React.ReactNode;
  disabled?: boolean;
}

export interface TabsProps<T extends string = string>
  extends Omit<React.ComponentPropsWithoutRef<"div">, "onChange"> {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  variant?: TabsVariant;
  fullWidth?: boolean;
}

export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  variant = "underline",
  fullWidth = false,
  className = "",
  ...rest
}: TabsProps<T>) {
  const containerClass =
    variant === "segmented"
      ? "inline-flex items-center gap-1 rounded-xl border border-border bg-surface p-1 shadow-[inset_0_1px_2px_rgba(0,0,0,0.65)]"
      : "flex items-center gap-4 border-b border-border";

  return (
    <div
      role="tablist"
      data-ui="tabs"
      data-variant={variant}
      className={`${containerClass} ${fullWidth && variant === "segmented" ? "grid w-full" : ""} ${className}`.trim()}
      style={
        fullWidth && variant === "segmented"
          ? { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }
          : undefined
      }
      {...rest}
    >
      {items.map((item) => {
        const active = item.value === value;
        const tabClass =
          variant === "segmented"
            ? `flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.98] ${
                active
                  ? "border-[#9945ff]/55 bg-gradient-to-b from-gold-bg-end to-gold-bg text-gold-ink shadow-[inset_0_1px_1px_rgba(216,180,254,0.32),inset_0_-1px_2px_rgba(0,0,0,0.8)]"
                  : "border-transparent text-muted hover:text-ink"
              }`
            : `cursor-pointer border-b-2 bg-transparent pb-2 text-xs font-semibold transition-colors ${
                fullWidth ? "flex-1 text-center" : ""
              } ${
                active
                  ? "border-mint text-mint"
                  : "border-transparent text-muted hover:text-ink"
              }`;

        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={item.disabled}
            onClick={() => onChange(item.value)}
            className={`cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${tabClass}`.trim()}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

Tabs.displayName = "Tabs";
