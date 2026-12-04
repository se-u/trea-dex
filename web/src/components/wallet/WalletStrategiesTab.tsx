import { formatWillRunIn } from "../../hooks/useCountdown";
import { Badge, Button } from "../ui";
import { TableSkeletonRows } from "./TableSkeletonRows";
import type { BackendStrategy } from "./wallet.utils";

interface WalletStrategiesTabProps {
  loading: boolean;
  strategies: BackendStrategy[];
  nowMs: number;
  busyId: string | null;
  onToggleCron: (strategy: BackendStrategy) => void;
  onTickCron: (strategyId: string) => void;
}

export function WalletStrategiesTab({
  loading,
  strategies,
  nowMs,
  busyId,
  onToggleCron,
  onTickCron,
}: WalletStrategiesTabProps) {
  if (loading && strategies.length === 0) {
    return <TableSkeletonRows cols={7} rows={5} />;
  }
  if (strategies.length === 0) {
    return (
      <div data-section="wallet-strategies" className="px-4 py-10 text-center text-[13px] text-muted">
        No strategies registered yet.
      </div>
    );
  }

  return (
    <div data-section="wallet-strategies" className="w-full overflow-x-auto">
      <table className="w-full border-collapse text-left text-[13px] [&_thead_tr]:border-b [&_thead_tr]:border-border [&_th]:px-4 [&_th]:py-2.5 [&_th]:text-[11px] [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wider [&_th]:text-muted [&_tbody_tr]:border-b [&_tbody_tr]:border-border/70 [&_tbody_tr:last-child]:border-b-0 [&_td]:px-4 [&_td]:py-3 [&_td]:text-ink">
        <thead>
          <tr>
            <th>Strategy</th>
            <th>Entry Trigger</th>
            <th>Exit / Sell</th>
            <th>Action</th>
            <th>State</th>
            <th>Runs</th>
            <th>Controls</th>
          </tr>
        </thead>
        <tbody>
          {strategies.map((s) => {
            const entry = s.triggers?.[0];
            const exit = s.exitTriggers?.[0];
            const act = s.actions?.[0];
            const isActive = s.cronStatus === "active";
            const isFailed = s.cronStatus === "failed";
            const countdown = isActive ? formatWillRunIn(s.nextRunAt, nowMs) : null;
            return (
              <tr key={s.id} className="transition-colors hover:bg-hover/60">
                <td>
                  <div className="font-medium text-ink">{s.title}</div>
                  <div className="text-[11px] text-muted">
                    {act?.venue === "jupiter" ? "raydium" : act?.venue || "raydium"}
                  </div>
                </td>
                <td className="font-mono text-xs">
                  {entry ? `${entry.targetAsset} ${entry.type} ${entry.operator} ${entry.value}` : "-"}
                </td>
                <td className="font-mono text-xs">
                  {exit ? `${exit.type} ${exit.operator} ${exit.value}` : "-"}
                </td>
                <td className="font-mono text-xs">
                  {act ? `${act.type.toUpperCase()} $${act.amount}` : "-"}
                </td>
                <td>
                  <Badge variant={isFailed ? "red" : isActive ? "mint" : "neutral"}>
                    {s.cronStatus === "executing"
                      ? "Executing..."
                      : countdown
                        ? `Will run in ${countdown}`
                        : `${s.cronStatus || "paused"} · ${s.positionState || "idle"}`}
                  </Badge>
                </td>
                <td className="font-mono text-xs">
                  {s.executionCount || 0}
                  {s.maxExecutions ? ` / ${s.maxExecutions}` : ""}
                </td>
                <td>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="px-2.5 py-1 font-medium"
                      disabled={busyId === s.id}
                      onClick={() => onToggleCron(s)}
                    >
                      {isActive ? "Pause" : "Start"}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      className="px-2.5 py-1"
                      disabled={busyId === s.id}
                      onClick={() => onTickCron(s.id)}
                    >
                      Tick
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

WalletStrategiesTab.displayName = "WalletStrategiesTab";
