import React from "react";

export type AlertBannerVariant = "error" | "success" | "warning" | "info";

const VARIANT_CLASSES: Record<AlertBannerVariant, string> = {
  error:
    "border-red/35 bg-gradient-to-br from-red/20 via-red/10 to-red/[0.03] text-red shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_4px_16px_rgba(0,0,0,0.22)]",
  success:
    "border-mint/35 bg-gradient-to-br from-mint/20 via-mint/10 to-mint/[0.03] text-mint shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_4px_16px_rgba(0,0,0,0.22)]",
  warning:
    "border-amber/35 bg-gradient-to-br from-amber/20 via-amber/10 to-amber/[0.03] text-amber shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_4px_16px_rgba(0,0,0,0.22)]",
  info:
    "border-white/15 bg-gradient-to-br from-white/10 via-white/[0.05] to-transparent text-muted shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_4px_16px_rgba(0,0,0,0.22)]",
};

export interface AlertBannerProps extends React.ComponentPropsWithoutRef<"div"> {
  variant?: AlertBannerVariant;
}

export function AlertBanner({
  variant = "info",
  role,
  className = "",
  children,
  ...rest
}: AlertBannerProps) {
  const resolvedRole = role ?? (variant === "error" ? "alert" : "status");

  return (
    <div
      data-ui="alert-banner"
      data-variant={variant}
      role={resolvedRole}
      className={`rounded-xl border px-3 py-2 text-xs backdrop-blur-md ${VARIANT_CLASSES[variant]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}

AlertBanner.displayName = "AlertBanner";
