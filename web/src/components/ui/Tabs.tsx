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
      ? "inline-flex items-center gap-1 rounded-xl border border-border bg-surface p-1"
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
            ? `flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? "bg-card text-mint shadow-xs"
                  : "text-muted hover:text-ink"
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
