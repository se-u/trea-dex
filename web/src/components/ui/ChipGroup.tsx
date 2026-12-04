import React from "react";

export interface ChipOption<T extends string | number = string> {
  value: T;
  label: React.ReactNode;
  disabled?: boolean;
}

export type ChipGroupSize = "sm" | "md";

export interface ChipGroupProps<T extends string | number = string>
  extends Omit<React.ComponentPropsWithoutRef<"div">, "onChange"> {
  options: ChipOption<T>[];
  value?: T;
  onChange: (value: T) => void;
  size?: ChipGroupSize;
}

export function ChipGroup<T extends string | number = string>({
  options,
  value,
  onChange,
  size = "sm",
  className = "",
  ...rest
}: ChipGroupProps<T>) {
  const sizeClass =
    size === "md"
      ? "rounded-lg px-2.5 py-1 text-xs"
      : "rounded-md px-2 py-0.5 text-[11px]";

  return (
    <div
      data-ui="chip-group"
      className={`flex flex-wrap items-center gap-1.5 ${className}`.trim()}
      {...rest}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            className={`cursor-pointer border font-mono font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${sizeClass} ${
              active
                ? "border-mint/50 bg-mint/15 text-mint"
                : "border-border bg-card text-muted hover:border-border-hover hover:text-ink"
            }`.trim()}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

ChipGroup.displayName = "ChipGroup";
