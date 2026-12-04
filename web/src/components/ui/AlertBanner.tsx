import React from "react";

export type AlertBannerVariant = "error" | "success" | "warning" | "info";

const VARIANT_CLASSES: Record<AlertBannerVariant, string> = {
  error: "border-red/40 bg-red/10 text-red",
  success: "border-mint/35 bg-mint/10 text-mint",
  warning: "border-amber/40 bg-amber/10 text-amber",
  info: "border-border bg-card text-muted",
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
      className={`rounded-xl border px-3 py-2 text-xs ${VARIANT_CLASSES[variant]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}

AlertBanner.displayName = "AlertBanner";
