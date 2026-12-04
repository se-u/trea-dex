import { Badge } from "../ui";
import { CheckCircleIcon, ClockIcon, TokenBadge, XCircleIcon } from "../ui/Icons";
import { TableSkeletonRows } from "./TableSkeletonRows";
import { type CronLogItem, extractCronTicker, extractCronVenue } from "./wallet.utils";

interface WalletLogsTabProps {
  loading: boolean;
  cronLogs: CronLogItem[];
}

export function WalletLogsTab({ loading, cronLogs }: WalletLogsTabProps) {
  if (loading && cronLogs.length === 0) {
    return <TableSkeletonRows cols={5} rows={5} />;
  }
  if (cronLogs.length === 0) {
    return (
      <div data-section="wallet-logs" className="px-4 py-10 text-center text-[13px] text-muted">
        No cronjob ticks recorded yet.
      </div>
    );
  }

  return (
    <div data-section="wallet-logs" className="w-full overflow-x-auto">
      <table className="w-full border-collapse text-left text-[13px] [&_thead_tr]:border-b [&_thead_tr]:border-border [&_th]:px-4 [&_th]:py-2.5 [&_th]:text-[11px] [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wider [&_th]:text-muted [&_tbody_tr]:border-b [&_tbody_tr]:border-border/70 [&_tbody_tr:last-child]:border-b-0 [&_td]:px-4 [&_td]:py-3 [&_td]:text-ink">
        <thead>
          <tr>
            <th>Time</th>
            <th>Strategy</th>
            <th>Phase</th>
            <th>Observed vs Target</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {cronLogs.map((log, i) => {
            const isFailed = log.status === "failed" || Boolean(log.error);
            const isExecuted = log.status === "executed" || (log.triggered && !isFailed);
            const ticker = extractCronTicker(log);
            const venue = extractCronVenue(log);
            const resultText = log.error || log.actionTaken || (isExecuted ? "Executed" : "Waiting");
            const badgeVariant = isFailed ? "red" : isExecuted ? "mint" : "neutral";
            return (
              <tr key={`${log.strategyId}-${i}`} className="transition-colors hover:bg-hover/60">
                <td className="font-mono text-xs text-muted">
                  {new Date(log.timestamp).toLocaleTimeString()}
                </td>
                <td className="font-medium">{log.strategyTitle}</td>
                <td>
                  <span className="rounded-md border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-muted">
                    {log.phase.toUpperCase()}
                  </span>
                </td>
                <td className="font-mono text-xs">
                  {log.observedValue} / {log.targetValue} ({log.metric})
                </td>
                <td>
                  <div className="max-w-[340px]" title={resultText}>
                    <Badge variant={badgeVariant} className="max-w-full py-1 font-medium">
                      <span className="shrink-0">
                        {isFailed ? (
                          <XCircleIcon size={13} />
                        ) : isExecuted ? (
                          <CheckCircleIcon size={13} />
                        ) : (
                          <ClockIcon size={13} />
                        )}
                      </span>
                      {ticker && (
                        <span className="inline-flex shrink-0 items-center gap-1">
                          <span className="h-3.5 w-3.5 overflow-hidden rounded-full">
                            <TokenBadge symbol={ticker.toLowerCase()} />
                          </span>
                          <span className="font-mono">{ticker}</span>
                        </span>
                      )}
                      {venue && <span className="shrink-0 opacity-80">{venue}</span>}
                      <span className="truncate">{resultText}</span>
                    </Badge>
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

WalletLogsTab.displayName = "WalletLogsTab";
