import type { OpenPositionDetail } from "../../types";
import { Button } from "../ui";
import { ArrowRightIcon, TokenBadge } from "../ui/Icons";
import { TableSkeletonRows } from "./TableSkeletonRows";

interface WalletPositionsTabProps {
  loading: boolean;
  positions: OpenPositionDetail[];
  onOpenToken?: (symbol: string) => void;
  onSendPrompt: (prompt: string) => void;
}

export function WalletPositionsTab({
  loading,
  positions,
  onOpenToken,
  onSendPrompt,
}: WalletPositionsTabProps) {
  if (loading && positions.length === 0) {
    return <TableSkeletonRows cols={7} rows={4} />;
  }
  if (positions.length === 0) {
    return (
      <div data-section="wallet-positions" className="px-4 py-10 text-center text-[13px] text-muted">
        No open positions.
      </div>
    );
  }

  return (
    <div data-section="wallet-positions" className="w-full overflow-x-auto">
      <table className="w-full border-collapse text-left text-[13px] [&_thead_tr]:border-b [&_thead_tr]:border-border [&_th]:px-4 [&_th]:py-2.5 [&_th]:text-[11px] [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wider [&_th]:text-muted [&_tbody_tr]:border-b [&_tbody_tr]:border-border/70 [&_tbody_tr:last-child]:border-b-0 [&_td]:px-4 [&_td]:py-3 [&_td]:text-ink">
        <thead>
          <tr>
            <th>Asset</th>
            <th>Side</th>
            <th>Venue</th>
            <th>Size</th>
            <th>Entry / Mark</th>
            <th>Unrealized PnL</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {positions.map((pos) => {
            const mark = pos.markPrice ?? pos.entryPrice;
            const pnl = pos.unrealizedPnlUsd ?? 0;
            const pnlPct = pos.unrealizedPnlPercent ?? 0;
            const isPos = pnl >= 0;
            return (
              <tr
                key={pos.id}
                className="transition-colors hover:bg-hover/60"
                onClick={() => onOpenToken?.(pos.asset)}
                style={{ cursor: onOpenToken ? "pointer" : "default" }}
              >
                <td>
                  <div className="inline-flex items-center gap-2">
                    <span className="h-5 w-5 overflow-hidden rounded-full">
                      <TokenBadge symbol={pos.asset.toLowerCase()} />
                    </span>
                    <span className="font-mono font-medium">{pos.asset}</span>
                  </div>
                </td>
                <td>
                  {pos.side.toUpperCase()} ({pos.leverage}x)
                </td>
                <td>{pos.venue === "pacifica" ? "Pacifica (USDP)" : pos.venue}</td>
                <td className="font-mono">
                  ${pos.sizeUsd.toFixed(2)}
                  {pos.sizeAsset ? (
                    <span className="text-[11px] text-muted">
                      {" "}
                      ({pos.sizeAsset} {pos.asset})
                    </span>
                  ) : null}
                </td>
                <td className="font-mono">
                  ${pos.entryPrice.toLocaleString("en-US")}
                  {mark > 0 ? (
                    <span className="ml-1 inline-flex items-center gap-1 text-[11px] text-muted">
                      <ArrowRightIcon size={11} /> ${mark.toLocaleString("en-US")}
                    </span>
                  ) : null}
                </td>
                <td className={`font-mono ${isPos ? "text-mint" : "text-red"}`}>
                  {pnl >= 0 ? "+" : ""}${pnl.toFixed(2)} ({pnlPct >= 0 ? "+" : ""}
                  {pnlPct.toFixed(2)}%)
                </td>
                <td onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center gap-1.5">
                    {onOpenToken && (
                      <Button
                        variant="primary"
                        size="sm"
                        className="px-2.5 py-1"
                        onClick={() => onOpenToken(pos.asset)}
                      >
                        Chart
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      className="px-2.5 py-1 font-medium"
                      onClick={() => onSendPrompt(`close ${pos.asset} position`)}
                    >
                      Close
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

WalletPositionsTab.displayName = "WalletPositionsTab";
