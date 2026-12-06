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
  emerald: "border-long/30 bg-long/10 text-long",
  amber: "border-amber/30 bg-amber/10 text-amber",
  rose: "border-short/30 bg-short/10 text-short",
  cyan: "border-mint/30 bg-mint/10 text-mint",
  neutral: "border-border bg-card text-muted",
  mint: "border-mint/30 bg-mint/10 text-mint",
  red: "border-short/30 bg-short/10 text-short",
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
