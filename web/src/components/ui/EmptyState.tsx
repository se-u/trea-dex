import React from "react";

export interface EmptyStateProps extends React.ComponentPropsWithoutRef<"div"> {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  className = "",
  ...rest
}: EmptyStateProps) {
  return (
    <div
      data-ui="empty-state"
      className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-border-hover bg-card/80 px-6 py-10 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] ${className}`.trim()}
      {...rest}
    >
      {icon ? <div className="mb-3 text-muted">{icon}</div> : null}
      <div className="text-sm font-semibold text-ink">{title}</div>
      {description ? (
        <p className="mt-1 max-w-sm text-xs text-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

EmptyState.displayName = "EmptyState";
