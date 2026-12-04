import React from "react";

export type BadgeVariant =
  | "emerald"
  | "amber"
  | "rose"
  | "cyan"
  | "neutral"
  | "mint"
  | "red";

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  emerald: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  amber: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  rose: "border-rose-400/30 bg-rose-400/10 text-rose-300",
  cyan: "border-cyan-400/30 bg-cyan-400/10 text-cyan-300",
  neutral: "border-border bg-card text-muted",
  mint: "border-mint/30 bg-mint/10 text-mint",
  red: "border-red/30 bg-red/10 text-red",
};

export interface BadgeProps extends React.ComponentPropsWithoutRef<"span"> {
  variant?: BadgeVariant;
}

export function Badge({
  variant = "neutral",
  className = "",
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      data-ui="badge"
      data-variant={variant}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${VARIANT_CLASSES[variant]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </span>
  );
}

Badge.displayName = "Badge";
