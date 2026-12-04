import type { PaperTrade } from "../../types";
import { TokenBadge } from "../ui/Icons";
import { TableSkeletonRows } from "./TableSkeletonRows";

interface WalletActivityTabProps {
  loading: boolean;
  activityTrades: PaperTrade[];
}

export function WalletActivityTab({ loading, activityTrades }: WalletActivityTabProps) {
  if (loading && activityTrades.length === 0) {
    return <TableSkeletonRows cols={7} rows={5} />;
  }
  if (activityTrades.length === 0) {
    return (
      <div data-section="wallet-activity" className="px-4 py-10 text-center text-[13px] text-muted">
        No executed trades recorded yet.
      </div>
    );
  }

  return (
    <div data-section="wallet-activity" className="w-full overflow-x-auto">
      <table className="w-full border-collapse text-left text-[13px] [&_thead_tr]:border-b [&_thead_tr]:border-border [&_th]:px-4 [&_th]:py-2.5 [&_th]:text-[11px] [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wider [&_th]:text-muted [&_tbody_tr]:border-b [&_tbody_tr]:border-border/70 [&_tbody_tr:last-child]:border-b-0 [&_td]:px-4 [&_td]:py-3 [&_td]:text-ink">
        <thead>
          <tr>
            <th>Time</th>
            <th>Asset</th>
            <th>Type</th>
            <th>Venue</th>
            <th>Price</th>
            <th>Size</th>
            <th>PnL</th>
          </tr>
        </thead>
        <tbody>
          {activityTrades.map((t) => (
            <tr key={t.id} className="transition-colors hover:bg-hover/60">
              <td className="font-mono text-xs text-muted">{t.timestamp}</td>
              <td>
                <div className="inline-flex items-center gap-2">
                  <span className="h-5 w-5 overflow-hidden rounded-full">
                    <TokenBadge symbol={t.pair.toLowerCase().includes("btc") ? "btc" : "sol"} />
                  </span>
                  <span className="font-mono font-medium">{t.pair}</span>
                </div>
              </td>
              <td>{t.type}</td>
              <td>{t.venue}</td>
              <td className="font-mono">${t.price}</td>
              <td className="font-mono">${t.amount}</td>
              <td className={`font-mono ${t.pnlUsd >= 0 ? "text-mint" : "text-red"}`}>
                {t.pnlUsd >= 0 ? "+" : ""}${t.pnlUsd.toFixed(2)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

WalletActivityTab.displayName = "WalletActivityTab";
