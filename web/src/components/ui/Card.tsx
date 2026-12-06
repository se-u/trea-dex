import React from "react";

export type CardVariant = "panel" | "card" | "glass";

const VARIANT_CLASSES: Record<CardVariant, string> = {
  panel: "border-border bg-panel",
  card: "border-border bg-card shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]",
  glass: "border-white/10 bg-surface/90",
};

export interface CardProps extends React.ComponentPropsWithoutRef<"div"> {
  variant?: CardVariant;
}

export function Card({
  variant = "panel",
  className = "",
  children,
  ...rest
}: CardProps) {
  return (
    <div
      data-ui="card"
      data-variant={variant}
      className={`rounded-xl border ${VARIANT_CLASSES[variant]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}

Card.displayName = "Card";

export interface TokenBadgeCardProps extends React.ComponentPropsWithoutRef<"div"> {}

export function TokenBadgeCard({
  children,
  className = "",
  ...rest
}: TokenBadgeCardProps) {
  return (
    <div
      data-ui="token-badge-card"
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-card ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}

TokenBadgeCard.displayName = "TokenBadgeCard";
