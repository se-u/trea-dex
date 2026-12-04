import React from "react";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost" | "warmGold";
export type ButtonSize = "sm" | "md" | "lg" | "pill";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-mint text-surface font-semibold hover:bg-mint-hover",
  secondary:
    "border border-border bg-card text-ink font-semibold hover:border-mint/60 hover:bg-hover",
  danger:
    "border border-red/40 bg-red/10 text-red font-semibold hover:bg-red/20",
  ghost:
    "bg-transparent text-muted font-medium hover:bg-hover hover:text-ink",
  warmGold:
    "border border-gold/35 bg-gradient-to-r from-gold-bg to-gold-bg-end font-medium text-gold-ink shadow-[inset_0_1px_1px_rgba(255,225,185,0.25),inset_0_-1px_2px_rgba(0,0,0,0.8)] hover:brightness-110 active:scale-[0.98]",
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
      className={`inline-flex cursor-pointer items-center justify-center gap-2 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}

Button.displayName = "Button";
