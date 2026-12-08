import { useNavigate } from "react-router-dom";
import { DecisionArtifact, TicketPrefill } from "../../../types";
import { useAppStore } from "../../../store/useAppStore";
import { useToastStore } from "../../../store/useToastStore";
import { Button } from "../../ui";
import { ArrowRightIcon, ShieldIcon, TokenBadge } from "../../ui/Icons";
import { ROUTES } from "../../../router";
import { validateAgentPrefill } from "../../../lib/agentPolicy";

interface DecisionArtifactCardProps {
  artifact: DecisionArtifact;
}

function formatSignedUsd(v: number): string {
  const abs = Math.abs(v).toFixed(2);
  return v >= 0 ? `+$${abs}` : `-$${abs}`;
}

export function DecisionArtifactCard({ artifact }: DecisionArtifactCardProps) {
  const navigate = useNavigate();
  const setTicketPrefill = useAppStore((s) => s.setTicketPrefill);
  const showToast = useToastStore((s) => s.showToast);

  const handlePrefill = (prefill: TicketPrefill) => {
    const checked = validateAgentPrefill(prefill);
    if (!checked.ok) {
      showToast({
        variant: "error",
        title: "Agent Prefill Rejected",
        message: checked.reason,
      });
      return;
    }
    setTicketPrefill(checked.prefill);
    navigate(`${ROUTES.trade}/${checked.prefill.asset}`);
    showToast({
      variant: "success",
      title: "Order Ticket Prefilled",
      message: `${checked.prefill.side.toUpperCase()} ${checked.prefill.asset} ${checked.prefill.leverage ?? 5}x loaded into ticket (not executed).`,
    });
  };

  return (
    <div className="w-full max-w-[95%] rounded-xl border border-border-hover bg-card p-3 text-xs text-ink space-y-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_4px_16px_rgba(0,0,0,0.35)]">
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-mint shrink-0">
            <ShieldIcon size={13} />
          </span>
          <span className="font-semibold text-ink truncate">{artifact.title}</span>
        </div>
        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-panel border border-border text-muted shrink-0">
          {artifact.type.replace(/_/g, " ")}
        </span>
      </div>

      {artifact.type === "instrument_verdict" && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div
              className={`rounded-lg border p-2 ${
                artifact.recommended === "perps" || artifact.recommended === "hybrid"
                  ? "border-mint/40 bg-mint/5"
                  : "border-border bg-panel/60"
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-semibold">
                <span>Velocity Perps</span>
                <span className="font-mono text-mint">+{artifact.perps.roiPct}%</span>
              </div>
              <div className="mt-1 text-[10px] text-muted space-y-0.5">
                <div>Fee: {artifact.perps.feePct}%</div>
                <div>Liq: {artifact.perps.liquidationRisk}</div>
              </div>
            </div>

            <div
              className={`rounded-lg border p-2 ${
                artifact.recommended === "pm_amm" || artifact.recommended === "hybrid"
                  ? "border-mint/40 bg-mint/5"
                  : "border-border bg-panel/60"
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-semibold">
                <span>PM-AMM</span>
                <span className="font-mono text-mint">+{artifact.pmAmm.roiPct}%</span>
              </div>
              <div className="mt-1 text-[10px] text-muted space-y-0.5">
                <div>Fee: {artifact.pmAmm.feePct}%</div>
                <div>Liq: {artifact.pmAmm.liquidationRisk}</div>
              </div>
            </div>
          </div>
          <div className="text-[11px] text-muted">
            Spot: <span className="font-mono text-ink">${artifact.spotPriceUsd.toFixed(2)}</span> ·{" "}
            Verdict:{" "}
            <span className="font-semibold text-mint uppercase">{artifact.recommended}</span>
          </div>
        </div>
      )}

      {artifact.type === "hedge_payoff" && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1">
              <span>Margin:</span>
              <TokenBadge symbol="usdt" size={14} />
              <span className="font-mono text-ink">{artifact.collateralUsdc} USDT</span>
              <span>· {artifact.leverage}x</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span>Shield:</span>
              <TokenBadge symbol="usdc" size={14} />
              <span className="font-mono text-mint">{artifact.hedgeStakeMusdc} USDC</span>
            </span>
          </div>
          <div className="space-y-1.5">
            {artifact.scenarios.map((sc) => {
              const maxAbs = Math.max(
                1,
                ...artifact.scenarios.flatMap((s) => [
                  Math.abs(s.unhedgedPnlUsd),
                  Math.abs(s.hedgedPnlUsd),
                ])
              );
              const unhedgedPct = Math.min(100, Math.round((Math.abs(sc.unhedgedPnlUsd) / maxAbs) * 100));
              const hedgedPct = Math.min(100, Math.round((Math.abs(sc.hedgedPnlUsd) / maxAbs) * 100));

              return (
                <div key={sc.label} className="rounded-lg border border-border bg-surface/80 p-2 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-ink">{sc.label}</span>
                    <span className="font-mono text-muted">
                      ${sc.targetPriceUsd.toFixed(2)} ({sc.priceMovePct >= 0 ? "+" : ""}
                      {sc.priceMovePct}%)
                    </span>
                  </div>
                  <div className="space-y-1 text-[10px] font-mono">
                    <div className="flex items-center gap-2">
                      <span className="w-16 text-muted shrink-0">Unhedged</span>
                      <div className="flex-1 h-1.5 rounded-full bg-border overflow-hidden">
                        <div
                          className={`h-full rounded-full ${sc.unhedgedPnlUsd >= 0 ? "bg-mint/70" : "bg-red/80"}`}
                          style={{ width: `${unhedgedPct}%` }}
                        />
                      </div>
                      <span className={`w-16 text-right ${sc.unhedgedPnlUsd >= 0 ? "text-mint" : "text-red"}`}>
                        {formatSignedUsd(sc.unhedgedPnlUsd)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-16 text-ink shrink-0">Protected</span>
                      <div className="flex-1 h-1.5 rounded-full bg-border overflow-hidden">
                        <div
                          className={`h-full rounded-full ${sc.hedgedPnlUsd >= 0 ? "bg-mint" : "bg-amber"}`}
                          style={{ width: `${hedgedPct}%` }}
                        />
                      </div>
                      <span className={`w-16 text-right ${sc.hedgedPnlUsd >= 0 ? "text-mint" : "text-red"}`}>
                        {formatSignedUsd(sc.hedgedPnlUsd)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {artifact.type === "edge_finder" && (
        <div className="space-y-1.5">
          {artifact.markets.length === 0 ? (
            <div className="text-[11px] text-muted py-1">No active PM-AMM pools found.</div>
          ) : (
            artifact.markets.map((m) => (
              <div
                key={m.pubkey}
                className="rounded-lg border border-border bg-surface/80 p-2 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[11px] text-ink truncate">{m.name}</span>
                  <span className="font-mono text-[10px] text-mint shrink-0">
                    {m.payoutMultiplier.toFixed(2)}x
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-muted">
                  <span>
                    YES {m.yesOddsPct.toFixed(1)}% / NO {m.noOddsPct.toFixed(1)}%
                  </span>
                  <span>
                    {m.distancePct !== null
                      ? `Dist ${m.distancePct >= 0 ? "+" : ""}${m.distancePct}%`
                      : "Event Market"}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {artifact.type === "catalyst_matrix" && (
        <div className="space-y-1.5">
          {artifact.events.length === 0 ? (
            <div className="text-[11px] text-muted py-1">No active catalyst events found.</div>
          ) : (
            artifact.events.map((ev) => (
              <div
                key={ev.pubkey}
                className="rounded-lg border border-border bg-surface/80 p-2 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[11px] text-ink truncate">{ev.name}</span>
                  <span className="font-mono text-[10px] text-amber shrink-0">{ev.expiryLabel}</span>
                </div>
                <div className="flex items-center justify-between text-[10px] text-muted">
                  <span className="font-mono">
                    YES {ev.yesOddsPct.toFixed(1)}% · NO {ev.noOddsPct.toFixed(1)}%
                  </span>
                  <span className="text-ink truncate max-w-[55%]">{ev.strategyOption}</span>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {artifact.prefill && (
        <Button
          variant="primary"
          size="sm"
          onClick={() => handlePrefill(artifact.prefill!)}
          className="w-full"
        >
          <span>Prefill Order Ticket</span>
          <ArrowRightIcon size={12} />
        </Button>
      )}
    </div>
  );
}
