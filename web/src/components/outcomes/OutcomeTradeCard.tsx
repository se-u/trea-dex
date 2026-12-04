import { useState } from "react";
import { TokenBadge } from "../ui/Icons";

interface OutcomeTradeCardProps {
  title: string;
  badge: string;
  side: "yes" | "no";
  onChangeSide: (side: "yes" | "no") => void;
  yesPct: number;
  noPct: number;
  amountMusdc: number;
  onChangeAmountMusdc: (val: number) => void;
  availableMusdc: number;
  payoutUsd: number;
  isClosed: boolean;
  resolved: boolean;
  submitting: boolean;
  onSubmit: (opts?: {
    tradeTab: "buy" | "sell";
    orderType: "Market" | "Limit";
    limitCents?: number;
  }) => void;
}

export function OutcomeTradeCard({
  title,
  badge,
  side,
  onChangeSide,
  yesPct,
  noPct,
  amountMusdc,
  onChangeAmountMusdc,
  availableMusdc,
  payoutUsd,
  isClosed,
  resolved,
  submitting,
  onSubmit,
}: OutcomeTradeCardProps) {
  const [tradeTab, setTradeTab] = useState<"buy" | "sell">("buy");
  const [orderType, setOrderType] = useState<"Market" | "Limit">("Market");
  const [limitCents, setLimitCents] = useState(
    (side === "yes" ? yesPct : noPct).toFixed(2)
  );
  const [tif, setTif] = useState<"GTC" | "IOC">("GTC");

  const chancePct = side === "yes" ? yesPct : noPct;

  return (
    <div className="rounded-xl border border-border bg-panel p-5 space-y-4">
      <div className="flex items-center justify-between border-b border-border pb-2.5 text-xs font-semibold">
        <div className="flex gap-4">
          {(["buy", "sell"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTradeTab(t)}
              className={`cursor-pointer capitalize ${
                tradeTab === t ? "text-ink" : "text-muted hover:text-ink"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <select
          value={orderType}
          onChange={(e) => setOrderType(e.target.value as "Market" | "Limit")}
          className="cursor-pointer bg-transparent text-xs font-semibold text-ink outline-none"
        >
          <option value="Market" className="bg-panel text-ink">
            Market
          </option>
          <option value="Limit" className="bg-panel text-ink">
            Limit
          </option>
        </select>
      </div>

      <div className="flex items-center gap-2.5">
        <TokenBadge symbol={badge} size={22} />
        <div className="text-xs font-semibold text-ink line-clamp-2">{title}</div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onChangeSide("yes")}
          className={`cursor-pointer rounded-lg py-2 text-xs font-bold transition-colors ${
            side === "yes"
              ? "bg-mint text-surface"
              : "bg-card text-muted hover:text-ink border border-border"
          }`}
        >
          Yes {yesPct.toFixed(2)}¢
        </button>
        <button
          type="button"
          onClick={() => onChangeSide("no")}
          className={`cursor-pointer rounded-lg py-2 text-xs font-bold transition-colors ${
            side === "no"
              ? "bg-red text-surface"
              : "bg-card text-muted hover:text-ink border border-border"
          }`}
        >
          No {noPct.toFixed(2)}¢
        </button>
      </div>

      <div className="space-y-2.5">
        {orderType === "Limit" && (
          <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-xs">
            <span className="text-muted">Price (USDC)</span>
            <div className="flex items-center gap-1 font-mono">
              <input
                type="number"
                step="0.1"
                value={limitCents}
                onChange={(e) => setLimitCents(e.target.value)}
                className="w-20 bg-transparent text-right font-semibold text-ink outline-none"
              />
              <span className="text-muted">¢</span>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-xs">
          <span className="text-muted">Amount (mUSDC)</span>
          <input
            type="number"
            min={1}
            value={amountMusdc}
            onChange={(e) => onChangeAmountMusdc(Math.max(1, Number(e.target.value) || 1))}
            className="w-24 bg-transparent text-right font-mono font-semibold text-ink outline-none"
          />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-xs">
          <span className="text-muted">TIF</span>
          <select
            value={tif}
            onChange={(e) => setTif(e.target.value as "GTC" | "IOC")}
            className="cursor-pointer bg-transparent font-mono font-semibold text-ink outline-none"
          >
            <option value="GTC" className="bg-panel text-ink">
              GTC
            </option>
            <option value="IOC" className="bg-panel text-ink">
              IOC
            </option>
          </select>
        </div>
      </div>

      <div className="space-y-1.5 border-t border-border pt-3 text-xs">
        <div className="flex justify-between">
          <span className="text-muted">Available to Trade</span>
          <span className="font-mono text-ink">{availableMusdc.toFixed(2)} mUSDC</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted">Chance</span>
          <span className="font-mono text-ink">{chancePct.toFixed(1)}%</span>
        </div>
        <div className="flex items-center justify-between pt-1">
          <span className="text-muted">Payout if {side === "yes" ? "Yes" : "No"}</span>
          <span className="font-mono text-lg font-bold text-ink">${payoutUsd.toFixed(2)}</span>
        </div>
      </div>

      <button
        type="button"
        disabled={isClosed || submitting}
        onClick={() =>
          onSubmit({
            tradeTab,
            orderType,
            limitCents: orderType === "Limit" ? Number(limitCents) || undefined : undefined,
          })
        }
        className={`w-full cursor-pointer rounded-xl py-2.5 text-xs font-bold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 ${
          side === "yes" ? "bg-mint text-surface" : "bg-red text-surface"
        }`}
      >
        {isClosed
          ? resolved
            ? "Market Resolved"
            : "Market Expired"
          : submitting
          ? "Executing..."
          : `${tradeTab === "buy" ? "Buy" : "Sell"} ${side.toUpperCase()}`}
      </button>

      <p className="text-center text-[10.5px] text-muted">
        Estimates use midpoint prices, before fees and slippage.
      </p>
    </div>
  );
}
