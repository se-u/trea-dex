import React, { useEffect, useRef, useState } from "react";
import { MetalFx } from "metal-fx";
import { ChevronLeftIcon, ChevronRightIcon, ShieldIcon, SparklesIcon, TextWithArrows } from "../ui/Icons";
import { QuoteComparisonResult, TxShieldReport } from "../../types";

export interface FloatingApprovalRow {
  label: string;
  value: string;
  node?: React.ReactNode;
  highlight?: boolean;
  mono?: boolean;
}

export interface FloatingApprovalItem {
  id: string;
  kind: "execute" | "strategy" | string;
  badge: string;
  meta?: string;
  status: "pending" | "executing" | "failed";
  rows: FloatingApprovalRow[];
  shieldReport?: TxShieldReport;
  quoteComparison?: QuoteComparisonResult;
  error?: string;
  confirmLabel: string;
  executingLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  onInspect?: () => void;
  inspectLabel?: string;
}

interface FloatingApprovalDockProps {
  items: FloatingApprovalItem[];
  globalBusy?: boolean;
}

function shortenPubkeys(text: string): string {
  return text.replace(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g, (addr) => `${addr.slice(0, 4)}...${addr.slice(-4)}`);
}

function getRiskLabel(level: "low" | "medium" | "high"): string {
  if (level === "high") return "High Risk";
  if (level === "medium") return "Medium Risk";
  return "Low Risk";
}

export function FloatingApprovalDock({ items, globalBusy = false }: FloatingApprovalDockProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const prevCountRef = useRef(0);

  useEffect(() => {
    if (items.length === 0) {
      setActiveIndex(0);
    } else if (items.length > prevCountRef.current) {
      setActiveIndex(items.length - 1);
    } else if (activeIndex >= items.length) {
      setActiveIndex(items.length - 1);
    }
    prevCountRef.current = items.length;
  }, [items.length, activeIndex]);

  if (items.length === 0) return null;

  const safeIndex = Math.min(activeIndex, items.length - 1);
  const item = items[safeIndex];
  const isBusy = item.status === "executing" || globalBusy;

  return (
    <div
      className="mb-2 w-full"
      role="region"
      aria-label="Pending execution and strategy approvals"
    >
      <div
        className={`rounded-xl bg-card border p-3 shadow-xl space-y-2.5 ${
          item.status === "failed"
            ? "border-red/50"
            : item.kind === "strategy"
              ? "border-mint/40"
              : "border-border"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                item.status === "failed"
                  ? "bg-red/15 text-red"
                  : "bg-mint/15 text-mint"
              }`}
            >
              {item.kind === "strategy" ? <SparklesIcon size={12} /> : <ShieldIcon size={12} />}
              <span>{item.badge}</span>
            </span>
            {item.meta && (
              <span className="text-[11px] text-muted font-mono truncate">{item.meta}</span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {item.onInspect && (
              <button
                type="button"
                className="text-[11px] font-medium text-mint hover:underline cursor-pointer"
                onClick={item.onInspect}
              >
                {item.inspectLabel || "Inspect ↗"}
              </button>
            )}
            {items.length > 1 && (
              <div className="inline-flex items-center gap-1 rounded-md bg-panel border border-border px-1 py-0.5">
                <button
                  type="button"
                  className="p-0.5 text-muted hover:text-ink cursor-pointer"
                  onClick={() => setActiveIndex((prev) => (prev - 1 + items.length) % items.length)}
                  aria-label="Previous approval item"
                >
                  <ChevronLeftIcon size={12} />
                </button>
                <span className="text-[10px] text-muted font-mono px-0.5">
                  {safeIndex + 1}/{items.length}
                </span>
                <button
                  type="button"
                  className="p-0.5 text-muted hover:text-ink cursor-pointer"
                  onClick={() => setActiveIndex((prev) => (prev + 1) % items.length)}
                  aria-label="Next approval item"
                >
                  <ChevronRightIcon size={12} />
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          {item.rows.map((row, idx) => (
            <div key={idx} className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted shrink-0">{row.label}</span>
              {row.node ? (
                <div className="min-w-0 flex justify-end" title={row.value}>
                  {row.node}
                </div>
              ) : (
                <span
                  className={`truncate text-right ${
                    row.highlight ? "text-mint font-medium" : "text-ink"
                  } ${row.mono ? "font-mono" : ""}`}
                  title={row.value}
                >
                  <TextWithArrows text={row.value} />
                </span>
              )}
            </div>
          ))}
        </div>

        {item.quoteComparison && (
          <div
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-panel border border-border text-[11px] text-muted font-mono"
            title={item.quoteComparison.recommendedReason}
          >
            <span className="text-ink">Route: {item.quoteComparison.bestVenue}</span>
            <span className="text-border" aria-hidden="true">
              |
            </span>
            <span className="text-mint">
              Delta: {Number(item.quoteComparison.priceDeltaPct.toFixed(2))}%
            </span>
          </div>
        )}

        {item.shieldReport && (
          <div
            className={`rounded-lg border px-2.5 py-2 text-xs space-y-1 ${
              item.shieldReport.riskLevel === "high"
                ? "bg-red/10 border-red/40"
                : item.shieldReport.riskLevel === "medium"
                  ? "bg-amber-500/10 border-amber-500/40"
                  : "bg-mint/10 border-mint/30"
            }`}
          >
            <div
              className={`text-[11px] font-semibold uppercase tracking-wide ${
                item.shieldReport.riskLevel === "high"
                  ? "text-red"
                  : item.shieldReport.riskLevel === "medium"
                    ? "text-amber-300"
                    : "text-mint"
              }`}
            >
              {getRiskLabel(item.shieldReport.riskLevel)}
            </div>
            {item.shieldReport.warnings.length > 0 ? (
              <div className="space-y-0.5">
                {item.shieldReport.warnings.map((warn, idx) => (
                  <p key={`${warn.code}-${idx}`} className="text-[11px] text-ink/90 leading-snug">
                    <TextWithArrows text={shortenPubkeys(warn.message)} />
                  </p>
                ))}
              </div>
            ) : (
              item.shieldReport.simulationSummary.summary && (
                <p className="text-[11px] text-ink/90 leading-snug">
                  {shortenPubkeys(item.shieldReport.simulationSummary.summary)}
                </p>
              )
            )}
          </div>
        )}

        {item.error && (
          <div className="px-2.5 py-1.5 rounded-lg bg-red/15 border border-red/40 text-xs text-red">
            {item.error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-border bg-panel text-muted hover:text-ink hover:bg-hover disabled:opacity-50 transition-colors cursor-pointer"
            onClick={item.onCancel}
            disabled={item.status === "executing"}
          >
            {item.cancelLabel || "Cancel"}
          </button>
          <MetalFx
            preset="chromatic"
            theme="dark"
            strength={0.9}
            borderRadius={8}
            className="inline-flex"
          >
            <button
              type="button"
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-mint text-white hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
              onClick={item.onConfirm}
              disabled={isBusy}
            >
              {item.status === "executing"
                ? item.executingLabel || "Executing..."
                : item.confirmLabel}
            </button>
          </MetalFx>
        </div>
      </div>
    </div>
  );
}
