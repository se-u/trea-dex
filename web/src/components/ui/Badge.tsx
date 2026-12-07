import React from "react";

export type BadgeVariant =
  | "emerald"
  | "amber"
  | "rose"
  | "cyan"
  | "neutral"
  | "mint"
  | "red";

const MINT_SKEUOMORPH =
  "border-[#9945ff]/55 bg-gradient-to-b from-gold-bg-end to-gold-bg text-gold-ink shadow-[inset_0_1px_1px_rgba(216,180,254,0.28),inset_0_-1px_2px_rgba(0,0,0,0.75)]";
const ROSE_SKEUOMORPH =
  "border-short/35 bg-gradient-to-r from-[#281217] to-[#36181f] text-short shadow-[inset_0_1px_1px_rgba(255,190,200,0.18),inset_0_-1px_2px_rgba(0,0,0,0.75)]";

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  emerald: MINT_SKEUOMORPH,
  amber:
    "border-amber/35 bg-gradient-to-r from-[#261d0d] to-[#332611] text-amber shadow-[inset_0_1px_1px_rgba(255,220,150,0.2),inset_0_-1px_2px_rgba(0,0,0,0.75)]",
  rose: ROSE_SKEUOMORPH,
  cyan: MINT_SKEUOMORPH,
  neutral:
    "border-border-hover bg-gradient-to-b from-hover/80 to-card text-muted shadow-[inset_0_1px_1px_rgba(255,255,255,0.08),inset_0_-1px_2px_rgba(0,0,0,0.65)]",
  mint: MINT_SKEUOMORPH,
  red: ROSE_SKEUOMORPH,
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
