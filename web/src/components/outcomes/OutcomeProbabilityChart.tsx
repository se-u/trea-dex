import { useState } from "react";

interface OutcomeProbabilityChartProps {
  title: string;
  yesPct: number;
  noPct: number;
  volumeUsd: number;
  openInterestUsd: number;
  selectedSide: "yes" | "no";
  onSelectSide: (side: "yes" | "no") => void;
}

export function OutcomeProbabilityChart({
  title,
  yesPct,
  noPct,
  volumeUsd,
  openInterestUsd,
  selectedSide,
  onSelectSide,
}: OutcomeProbabilityChartProps) {
  const [tf, setTf] = useState<"1D" | "1W" | "1M" | "All">("All");

  const points = 24;
  const yesSeries = Array.from({ length: points }, (_, i) => {
    const progress = i / (points - 1);
    const wave = Math.sin(i * 0.7) * 3.2 + Math.cos(i * 0.4) * 1.8;
    const base = yesPct - (1 - progress) * 8 + wave * (1 - progress * 0.5);
    return Math.max(2, Math.min(98, base));
  });
  yesSeries[points - 1] = yesPct;
  const noSeries = yesSeries.map((y) => Math.max(2, Math.min(98, 100 - y)));

  const toPath = (arr: number[]) =>
    arr
      .map((val, idx) => {
        const x = (idx / (arr.length - 1)) * 600;
        const y = 160 - (val / 100) * 150;
        return `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");

  const lastYesY = 160 - (yesPct / 100) * 150;
  const lastNoY = 160 - (noPct / 100) * 150;

  return (
    <div className="rounded-xl border border-border bg-panel p-5 space-y-4">
      <div className="flex items-center gap-4 text-xs font-medium">
        <span className="inline-flex items-center gap-1.5 text-ink">
          <span className="h-2 w-2 rounded-full bg-mint" />
          Yes {yesPct.toFixed(1)}%
        </span>
        <span className="inline-flex items-center gap-1.5 text-ink">
          <span className="h-2 w-2 rounded-full bg-red" />
          No {noPct.toFixed(1)}%
        </span>
      </div>

      <div className="relative w-full">
        <svg viewBox="0 0 620 175" className="w-full h-48 overflow-visible">
          {[0, 20, 40, 60, 80, 100].map((pct) => {
            const y = 160 - (pct / 100) * 150;
            return (
              <g key={pct}>
                <line
                  x1={0}
                  y1={y}
                  x2={600}
                  y2={y}
                  stroke="var(--border-subtle)"
                  strokeDasharray="2 4"
                />
                <text x={604} y={y + 3} fill="var(--text-muted)" fontSize="9" fontFamily="monospace">
                  {pct}%
                </text>
              </g>
            );
          })}
          <path d={toPath(yesSeries)} fill="none" stroke="var(--color-long)" strokeWidth="2" />
          <path d={toPath(noSeries)} fill="none" stroke="var(--color-short)" strokeWidth="2" />
          <circle cx={600} cy={lastYesY} r={3.5} fill="var(--color-long)" />
          <circle cx={600} cy={lastNoY} r={3.5} fill="var(--color-short)" />
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span className="font-mono">
          ${volumeUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} vol (24h) · $
          {openInterestUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} OI
        </span>
        <div className="flex items-center gap-2">
          {(["1D", "1W", "1M", "All"] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTf(item)}
              className={`cursor-pointer px-1.5 py-0.5 text-xs font-medium ${
                tf === item ? "text-mint" : "text-muted hover:text-ink"
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      <div className="border-t border-border pt-3">
        <div className="mb-2 flex items-center justify-between text-[11px] text-muted">
          <span>Outcome</span>
          <span>Chance</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-ink">
              <span className="h-2 w-2 rounded-full bg-mint shrink-0" />
              <span className="truncate">{title}</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-muted">
              ${volumeUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} vol (24h) · $
              {openInterestUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })} OI
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="font-mono text-sm font-semibold text-ink">{yesPct.toFixed(0)}%</span>
            <button
              type="button"
              onClick={() => onSelectSide("yes")}
              className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-bold transition-opacity ${
                selectedSide === "yes"
                  ? "bg-mint text-surface"
                  : "bg-mint/15 text-mint hover:bg-mint/25"
              }`}
            >
              Yes {yesPct.toFixed(2)}¢
            </button>
            <button
              type="button"
              onClick={() => onSelectSide("no")}
              className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-bold transition-opacity ${
                selectedSide === "no"
                  ? "bg-red text-surface"
                  : "bg-red/15 text-red hover:bg-red/25"
              }`}
            >
              No {noPct.toFixed(2)}¢
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
