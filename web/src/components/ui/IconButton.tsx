import React from "react";

export type IconButtonVariant = "bordered" | "ghost";
export type IconButtonSize = "sm" | "md";

const VARIANT_CLASSES: Record<IconButtonVariant, string> = {
  bordered:
    "rounded-lg border border-border bg-card text-muted hover:border-mint/40 hover:bg-hover hover:text-ink",
  ghost:
    "rounded-md bg-transparent text-muted hover:bg-hover hover:text-ink",
};

const SIZE_CLASSES: Record<IconButtonSize, string> = {
  sm: "h-7 w-7",
  md: "h-8 w-8",
};

export interface IconButtonProps extends React.ComponentPropsWithoutRef<"button"> {
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  label?: string;
}

export function IconButton({
  variant = "bordered",
  size = "md",
  label,
  type = "button",
  className = "",
  children,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={rest["aria-label"] ?? label}
      data-ui="icon-button"
      data-variant={variant}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}

IconButton.displayName = "IconButton";
