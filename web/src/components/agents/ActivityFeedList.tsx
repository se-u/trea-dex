import React from "react";
import { ClockIcon, TextWithArrows, TokenBadge } from "../ui/Icons";

export interface ActivityFeedEntry {
  id: string;
  tokenSymbol: "sol" | "btc" | "usdc" | "dusdc" | "dray" | "usdp" | "eth" | "schedule";
  venue: "pacifica" | "raydium" | "jupiter" | "solana";
  title: string;
  actor: string;
  statusLabel?: string;
  statusTone?: "open" | "failed" | "muted";
  timeLabel: string;
  subtitle?: string;
  valueText?: string;
  pnlText?: string;
  pnlPositive?: boolean;
}

interface ActivityFeedListProps {
  entries: ActivityFeedEntry[];
  emptyText?: string;
  loading?: boolean;
  skeletonCount?: number;
}

export function formatRelativeTime(isoOrClock: string): string {
  const parsed = Date.parse(isoOrClock);
  if (!Number.isNaN(parsed)) {
    const diffSec = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
    if (diffSec < 45) return "just now";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
  }
  return isoOrClock || "just now";
}

function VenueMiniBadge({ venue }: { venue: ActivityFeedEntry["venue"] }) {
  if (venue === "raydium") {
    return (
      <span
        className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-surface border border-border flex items-center justify-center overflow-hidden"
        aria-hidden="true"
      >
        <img src="/raydium.png" alt="" className="w-full h-full object-cover" />
      </span>
    );
  }
  if (venue === "pacifica") {
    return (
      <span
        className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-surface border border-border flex items-center justify-center overflow-hidden"
        aria-hidden="true"
      >
        <img src="/pacifica.webp" alt="" className="w-full h-full object-cover" />
      </span>
    );
  }
  const letter = venue === "jupiter" ? "J" : "S";
  return (
    <span
      className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-card border border-border flex items-center justify-center text-[9px] font-bold text-mint"
      aria-hidden="true"
    >
      {letter}
    </span>
  );
}

export function ActivityFeedList({
  entries,
  emptyText = "No execution logs or trades recorded yet.",
  loading = false,
  skeletonCount = 6,
}: ActivityFeedListProps) {
  if (loading && entries.length === 0) {
    return (
      <div
        className="bg-panel border border-border rounded-xl divide-y divide-border overflow-hidden"
        aria-hidden="true"
      >
        {Array.from({ length: skeletonCount }).map((_, idx) => (
          <div key={`feed-skel-${idx}`} className="flex items-center gap-3.5 px-4 py-3">
            <div className="relative shrink-0">
              <span className="block w-9 h-9 rounded-full animate-pulse bg-border" />
            </div>
            <div className="flex-1 min-w-0">
              <span
                className={`block h-3.5 animate-pulse bg-border rounded ${
                  idx % 2 === 0 ? "w-3/5" : "w-2/5"
                }`}
              />
              <span className="block w-1/3 h-2.5 mt-1.5 animate-pulse bg-border rounded" />
            </div>
            <div className="shrink-0 flex flex-col items-end">
              <span className="block w-14 h-3.5 animate-pulse bg-border rounded" />
              <span className="block w-10 h-2.5 mt-1.5 animate-pulse bg-border rounded" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className="bg-panel border border-border rounded-xl overflow-hidden">
        <div className="py-10 px-4 text-center text-sm text-muted">{emptyText}</div>
      </div>
    );
  }

  return (
    <div className="bg-panel border border-border rounded-xl divide-y divide-border overflow-hidden">
      {entries.map((entry) => (
        <div
          key={entry.id}
          className={`flex items-center gap-3.5 px-4 py-3 hover:bg-hover/60 transition-colors ${
            entry.statusTone === "failed" ? "bg-red/5" : ""
          }`}
        >
          <div className="relative shrink-0">
            <div className="w-9 h-9 rounded-full bg-card border border-border flex items-center justify-center">
              {entry.tokenSymbol === "schedule" ? (
                <span className="text-mint flex items-center justify-center" aria-hidden="true">
                  <ClockIcon size={15} />
                </span>
              ) : (
                <TokenBadge symbol={entry.tokenSymbol} />
              )}
            </div>
            <VenueMiniBadge venue={entry.venue} />
          </div>

          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-ink truncate" title={entry.title}>
              <TextWithArrows text={entry.title} />
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
              <span className="text-ink/80 font-medium">{entry.actor}</span>
              {entry.statusLabel && (
                <>
                  <span>·</span>
                  <span
                    className={`font-medium ${
                      entry.statusTone === "open"
                        ? "text-mint"
                        : entry.statusTone === "failed"
                          ? "text-red"
                          : "text-muted"
                    }`}
                  >
                    {entry.statusLabel}
                  </span>
                </>
              )}
              <span>·</span>
              <span>{entry.timeLabel}</span>
              {entry.subtitle && (
                <>
                  <span>·</span>
                  <span className="truncate max-w-[220px]" title={entry.subtitle}>
                    {entry.subtitle}
                  </span>
                </>
              )}
            </div>
          </div>

          {(entry.valueText || entry.pnlText) && (
            <div className="shrink-0 text-right font-mono tabular-nums">
              {entry.valueText && (
                <div className="text-sm font-medium text-ink">{entry.valueText}</div>
              )}
              {entry.pnlText && (
                <div
                  className={`text-xs font-medium ${
                    entry.pnlPositive ? "text-mint" : "text-red"
                  }`}
                >
                  {entry.pnlText}
                </div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
