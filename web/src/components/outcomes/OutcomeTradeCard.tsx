import { useState } from "react";
import { useTradingSessionGate } from "../../hooks/useTradingSessionGate";
import { Select } from "../ui";
import { TokenBadge } from "../ui/Icons";

interface OutcomeTradeCardProps {
  title: string;
  badge: string;
  side: "yes" | "no";
  onChangeSide: (side: "yes" | "no") => void;
  yesPct: number;
  noPct: number;
  tradeTab?: "buy" | "sell";
  onChangeTradeTab?: (tab: "buy" | "sell") => void;
  amountMusdc: number;
  onChangeAmountMusdc: (val: number) => void;
  availableMusdc: number;
  availableYesShares?: number;
  availableNoShares?: number;
  payoutUsd: number;
  priceImpactPct?: number | null;
  slippageBps?: number;
  onChangeSlippageBps?: (bps: number) => void;
  isClosed: boolean;
  resolved: boolean;
  submitting: boolean;
  solWarning?: {
    message: string;
    onTopUpSol: () => void;
    toppingUp?: boolean;
    ctaLabel?: string;
  } | null;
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
  tradeTab: controlledTradeTab,
  onChangeTradeTab,
  amountMusdc,
  onChangeAmountMusdc,
  availableMusdc,
  availableYesShares = 0,
  availableNoShares = 0,
  payoutUsd,
  priceImpactPct = null,
  slippageBps = 500,
  onChangeSlippageBps,
  isClosed,
  resolved,
  submitting,
  solWarning,
  onSubmit,
}: OutcomeTradeCardProps) {
  const [internalTradeTab, setInternalTradeTab] = useState<"buy" | "sell">("buy");
  const tradeTab = controlledTradeTab ?? internalTradeTab;
  const setTradeTab = (next: "buy" | "sell") => {
    setInternalTradeTab(next);
    onChangeTradeTab?.(next);
  };
  const [orderType, setOrderType] = useState<"Market" | "Limit">("Market");
  const { gateState, openConnectWallet, openEstablishModal } = useTradingSessionGate();
  const [limitCents, setLimitCents] = useState(
    (side === "yes" ? yesPct : noPct).toFixed(2)
  );

  const chancePct = side === "yes" ? yesPct : noPct;
  const availableShares = side === "yes" ? availableYesShares : availableNoShares;
  const insufficientShares = tradeTab === "sell" && !resolved && (availableShares <= 0 || amountMusdc > availableShares);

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
        <Select
          value={orderType}
          onChange={setOrderType}
          size="sm"
          variant="ghost"
          align="right"
          menuMinWidth={110}
          options={[
            { value: "Market", label: "Market" },
            { value: "Limit", label: "Limit" },
          ]}
          className="px-1.5 py-0.5 text-xs font-semibold text-ink"
        />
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
          <span className="text-muted">
            {tradeTab === "sell" ? `Shares (${side.toUpperCase()})` : "Amount (USDC)"}
          </span>
          <input
            type="number"
            min={tradeTab === "sell" ? 0.01 : 1}
            step="any"
            value={amountMusdc}
            onChange={(e) => {
              const v = Number(e.target.value);
              onChangeAmountMusdc(Number.isFinite(v) && v >= 0 ? v : 0);
            }}
            className="w-24 bg-transparent text-right font-mono font-semibold text-ink outline-none"
          />
        </div>

        {tradeTab === "sell" && availableShares > 0 && (
          <div className="flex items-center justify-end gap-1.5">
            {[
              { label: "25%", frac: 0.25 },
              { label: "50%", frac: 0.5 },
              { label: "MAX", frac: 1 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() =>
                  onChangeAmountMusdc(Number((availableShares * p.frac).toFixed(4)))
                }
                className="cursor-pointer rounded border border-border bg-card px-2 py-0.5 font-mono text-[10.5px] font-semibold text-muted hover:text-ink"
              >
                {p.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-xs">
          <span className="text-muted">Slippage</span>
          <div className="flex items-center gap-1">
            {[
              { bps: 100, label: "1%" },
              { bps: 500, label: "5%" },
              { bps: 1000, label: "10%" },
            ].map((opt) => (
              <button
                key={opt.bps}
                type="button"
                onClick={() => onChangeSlippageBps?.(opt.bps)}
                className={`cursor-pointer rounded px-2 py-0.5 font-mono text-[11px] font-semibold transition-colors ${
                  slippageBps === opt.bps
                    ? "bg-mint/20 text-mint"
                    : "text-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-1.5 border-t border-border pt-3 text-xs">
        <div className="flex justify-between">
          <span className="text-muted">
            {tradeTab === "sell" ? `Available ${side.toUpperCase()}` : "Available to Trade"}
          </span>
          <span className="font-mono text-ink">
            {tradeTab === "sell"
              ? `${availableShares.toFixed(2)} ${side.toUpperCase()}`
              : `${availableMusdc.toFixed(2)} USDC`}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted">Chance</span>
          <span className="font-mono text-ink">{chancePct.toFixed(1)}%</span>
        </div>
        {priceImpactPct !== null && (
          <div className="flex justify-between">
            <span className="text-muted">Est. Price Impact</span>
            <span
              className={`font-mono font-semibold ${
                priceImpactPct > 5 ? "text-amber-400" : "text-ink"
              }`}
            >
              {priceImpactPct.toFixed(2)}%
            </span>
          </div>
        )}
        <div className="flex items-center justify-between pt-1">
          <span className="text-muted">
            {tradeTab === "sell" ? "Est. USDC Received" : `Payout if ${side === "yes" ? "Yes" : "No"}`}
          </span>
          <span className="font-mono text-lg font-bold text-ink">${payoutUsd.toFixed(2)}</span>
        </div>
        {priceImpactPct !== null && priceImpactPct > 5 && (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            High price impact ({priceImpactPct.toFixed(1)}%) due to pool depth. Consider a smaller amount or higher slippage.
          </p>
        )}
      </div>

      {solWarning && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs space-y-2">
          <p className="text-amber-200 leading-snug">{solWarning.message}</p>
          <button
            type="button"
            disabled={solWarning.toppingUp}
            onClick={solWarning.onTopUpSol}
            className="w-full cursor-pointer rounded-lg bg-amber-500/20 border border-amber-400/50 px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-50"
          >
            {solWarning.toppingUp ? "Topping up SOL..." : (solWarning.ctaLabel ?? "Top Up 0.05 SOL from Main Wallet")}
          </button>
        </div>
      )}

      {gateState === "disconnected" ? (
        <button
          type="button"
          onClick={openConnectWallet}
          className="w-full cursor-pointer rounded-xl bg-mint py-2.5 text-xs font-bold text-surface transition-opacity hover:opacity-90"
        >
          Connect Wallet
        </button>
      ) : gateState === "locked" ? (
        <button
          type="button"
          onClick={openEstablishModal}
          className="w-full cursor-pointer rounded-xl bg-gold py-2.5 text-xs font-bold text-surface transition-opacity hover:opacity-90"
        >
          Establish Connection
        </button>
      ) : (
        <button
          type="button"
          disabled={isClosed || submitting || insufficientShares || amountMusdc <= 0}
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
            : insufficientShares
            ? `Insufficient ${side.toUpperCase()} Shares`
            : `${tradeTab === "buy" ? "Buy" : "Sell"} ${side.toUpperCase()}`}
        </button>
      )}

      <p className="text-center text-[10.5px] text-muted">
        Estimates use midpoint prices, before fees and slippage.
      </p>
    </div>
  );
}
