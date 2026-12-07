import React from "react";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost" | "warmGold";
export type ButtonSize = "sm" | "md" | "lg" | "pill";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "border border-[#063320]/80 bg-gradient-to-b from-mint via-mint to-mint-hover font-semibold text-surface shadow-[inset_0_1px_0_rgba(255,255,255,0.6),inset_0_-2px_0_rgba(0,0,0,0.28),0_1px_2px_rgba(0,0,0,0.45)] hover:brightness-105 active:translate-y-[0.5px] active:shadow-[inset_0_2px_3px_rgba(0,0,0,0.35)]",
  secondary:
    "border border-border-hover bg-gradient-to-b from-hover/80 to-card font-semibold text-ink shadow-[inset_0_1px_1px_rgba(255,255,255,0.08),inset_0_-1px_2px_rgba(0,0,0,0.65)] hover:border-mint/45 hover:brightness-110 active:scale-[0.98]",
  danger:
    "border border-red/40 bg-gradient-to-r from-[#281217] to-[#36181f] font-semibold text-red shadow-[inset_0_1px_1px_rgba(255,190,200,0.18),inset_0_-1px_2px_rgba(0,0,0,0.75)] hover:brightness-115 active:scale-[0.98]",
  ghost:
    "border border-transparent bg-transparent text-muted font-medium hover:border-border hover:bg-gradient-to-b hover:from-hover/60 hover:to-card hover:text-ink hover:shadow-[inset_0_1px_1px_rgba(255,255,255,0.06),inset_0_-1px_2px_rgba(0,0,0,0.5)] active:scale-[0.98]",
  warmGold:
    "border border-[#9945ff]/55 bg-gradient-to-b from-gold-bg-end to-gold-bg font-medium text-gold-ink shadow-[inset_0_1px_1px_rgba(216,180,254,0.32),inset_0_-1px_2px_rgba(0,0,0,0.82),0_1px_2px_rgba(0,0,0,0.45)] hover:brightness-110 active:translate-y-[0.5px] active:scale-[0.98]",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "rounded-lg px-3 py-1.5 text-xs",
  md: "rounded-lg px-4 py-2 text-xs",
  lg: "rounded-xl px-4 py-2.5 text-xs font-bold",
  pill: "rounded-full px-5 py-2 text-xs",
};

export interface ButtonProps extends React.ComponentPropsWithoutRef<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = "primary",
  size = "md",
  type = "button",
  className = "",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      data-ui="button"
      data-variant={variant}
      className={`inline-flex cursor-pointer items-center justify-center gap-2 transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}

Button.displayName = "Button";
