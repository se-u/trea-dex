import React from "react";
import { Card } from "./Card";

export interface StatCardProps extends React.ComponentPropsWithoutRef<"div"> {
  label: string;
  value: React.ReactNode;
  subtext?: React.ReactNode;
  valueClassName?: string;
}

export function StatCard({
  label,
  value,
  subtext,
  valueClassName = "text-ink",
  className = "",
  ...rest
}: StatCardProps) {
  return (
    <Card
      variant="card"
      data-ui="stat-card"
      className={`p-4 ${className}`.trim()}
      {...rest}
    >
      <div className="text-[11px] font-medium uppercase tracking-wider text-muted">
        {label}
      </div>
      <div className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${valueClassName}`}>
        {value}
      </div>
      {subtext ? (
        <div className="mt-1 text-[11px] text-muted">{subtext}</div>
      ) : null}
    </Card>
  );
}

StatCard.displayName = "StatCard";
