export interface OrderHistoryItem {
  id: string;
  asset: string;
  side: "long" | "short";
  orderType: string;
  filledAmount: number;
  totalAmount: number;
  avgPrice: number | null;
  limitPrice: number | null;
  reduceOnly: boolean;
  status: "Filled" | "Cancelled" | "Expired";
  timestamp: string;
}

export function PerpOrderHistoryCard({ item }: { item: OrderHistoryItem }) {
  const isLong = item.side === "long";
  return (
    <div className="rounded-xl border border-border bg-card p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <strong className="text-ink">{item.asset}USD Perpetual</strong>
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
              isLong ? "bg-mint/15 text-mint" : "bg-red/15 text-red"
            }`}
          >
            {isLong ? "Buy/Long" : "Sell/Short"}
          </span>
          <span className="text-[11px] font-medium text-mint">{item.orderType}</span>
        </div>
        <span className="font-mono text-[10.5px] text-muted">{item.timestamp}</span>
      </div>

      <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
        <div className="space-y-1 flex-1">
          <div className="grid grid-cols-[90px_1fr]">
            <span className="text-muted">Amount</span>
            <span className="text-ink">
              {item.filledAmount.toFixed(4)} / {item.totalAmount.toFixed(4)}
            </span>
          </div>
          <div className="grid grid-cols-[90px_1fr]">
            <span className="text-muted">Price</span>
            <span className="text-ink">
              {item.avgPrice !== null ? item.avgPrice.toFixed(2) : "-"} /{" "}
              {item.limitPrice !== null ? item.limitPrice.toFixed(2) : "Market"}
            </span>
          </div>
          <div className="grid grid-cols-[90px_1fr]">
            <span className="text-muted">Reduce Only</span>
            <span className="text-ink">{item.reduceOnly ? "True" : "False"}</span>
          </div>
        </div>
        <span className="rounded border border-border bg-panel px-2.5 py-1 text-[11px] font-medium text-ink shrink-0">
          {item.status}
        </span>
      </div>
    </div>
  );
}
