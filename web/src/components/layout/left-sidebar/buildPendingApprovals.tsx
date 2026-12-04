import { TokenBadge, FlowArrowBadge } from "../../ui/Icons";
import { FloatingApprovalItem } from "../FloatingApprovalDock";
import { ChatMessage, PendingTradeAction, StrategyPreview } from "../../../types";

interface BuildPendingApprovalsParams {
  messages: ChatMessage[];
  extraApprovals: FloatingApprovalItem[];
  onApproveAction?: (messageId: string, action: PendingTradeAction) => void;
  onCancelAction?: (messageId: string, actionId: string) => void;
  onConfirmStrategy?: (messageId: string, strategy: StrategyPreview) => void;
  onCancelStrategy?: (messageId: string) => void;
  onOpenStrategyDrawer?: (
    strategy: StrategyPreview,
    messageId: string,
    status?: "pending" | "confirmed" | "cancelled"
  ) => void;
}

function TokenPill({ symbol, amount }: { symbol: string; amount?: string }) {
  return (
    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-panel border border-border text-[11px]">
      {amount !== undefined && <span className="font-mono text-ink">{amount}</span>}
      <span className="inline-flex items-center">
        <TokenBadge symbol={symbol.toLowerCase()} />
      </span>
      <span className="text-muted font-medium">{symbol}</span>
    </span>
  );
}

export function buildPendingApprovals({
  messages,
  extraApprovals,
  onApproveAction,
  onCancelAction,
  onConfirmStrategy,
  onCancelStrategy,
  onOpenStrategyDrawer,
}: BuildPendingApprovalsParams): FloatingApprovalItem[] {
  const pendingApprovals: FloatingApprovalItem[] = [];

  for (const msg of messages) {
    if (msg.pendingActions && msg.pendingActions.length > 0) {
      for (const act of msg.pendingActions) {
        const st = act.status || "pending";
        if (st !== "pending" && st !== "executing" && st !== "failed") continue;

        const isCreditPurchase = act.tool === "buy_ai_credits";
        const isTransfer = act.tool === "transfer_token";
        const isSpotTrade = act.tool === "execute_spot_trade";
        const isUsdpMint = act.tool === "mint_testnet_usdp";
        const mintUsdpAmount = Number(act.args?.amountUsdp || 500);
        const creditAssetLabel =
          act.args?.paymentAsset === "USDC" ||
          act.args?.paymentAsset === "dUSDC" ||
          act.args?.paymentAsset === "SOL"
            ? act.args.paymentAsset
            : act.inputToken === "USDC" || act.inputToken === "dUSDC"
              ? act.inputToken
              : "SOL";

        const transferQtyText = act.args?.sendAll
          ? "ALL"
          : String(act.args?.amountToken ?? act.amountLabel.split(" ")[0] ?? "");
        const transferAsset = String(act.args?.asset || act.inputToken || "SOL");
        const fullDest = String(act.args?.destinationAddress || "");
        const shortDest =
          act.outputToken && act.outputToken.includes("(")
            ? act.outputToken
            : fullDest.length > 10
              ? `${fullDest.slice(0, 4)}...${fullDest.slice(-4)}`
              : act.outputToken;

        const creditQty = Number(act.args?.credits || 50);
        const creditCostQty =
          creditAssetLabel === "SOL"
            ? String(act.args?.amountSol ?? Number((creditQty * 0.0002).toFixed(4)))
            : String(Number((creditQty * 0.02).toFixed(2)));
        const creditSourceLabel =
          act.args?.paymentSource === "main_wallet" ? "Main Wallet" : "Agent Wallet";

        const rows: FloatingApprovalItem["rows"] = isTransfer
          ? [
              {
                label: "Transfer",
                value: `${transferQtyText} ${transferAsset} -> ${shortDest}`,
                node: (
                  <span className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                    <TokenPill symbol={transferAsset} amount={transferQtyText} />
                    <FlowArrowBadge />
                    <span
                      className="px-1.5 py-0.5 rounded-md bg-panel border border-border text-[11px] text-ink font-mono"
                      title={fullDest || shortDest}
                    >
                      {shortDest}
                    </span>
                  </span>
                ),
              },
            ]
          : isSpotTrade
            ? [
                {
                  label: "Swap",
                  value: `${act.amountLabel} -> ${act.outputToken}`,
                  node: (
                    <span className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                      <TokenPill symbol={act.inputToken} amount={act.amountLabel} />
                      <FlowArrowBadge />
                      <TokenPill symbol={act.outputToken} />
                    </span>
                  ),
                },
              ]
            : isCreditPurchase
              ? [
                  {
                    label: "Top Up",
                    value: `${creditCostQty} ${creditAssetLabel} -> +${creditQty} Credits`,
                    node: (
                      <span className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                        <TokenPill symbol={creditAssetLabel} amount={creditCostQty} />
                        <FlowArrowBadge />
                        <span className="px-1.5 py-0.5 rounded-md bg-panel border border-border text-[11px] text-mint font-mono">
                          +{creditQty} Credits
                        </span>
                      </span>
                    ),
                  },
                ]
              : isUsdpMint
                ? [
                    {
                      label: "Mint",
                      value: `Testnet Faucet -> +${mintUsdpAmount} USDP`,
                      node: (
                        <span className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-panel border border-border text-[11px]">
                            <span className="inline-flex items-center">
                              <TokenBadge symbol="pacifica" />
                            </span>
                            <span className="text-muted font-medium">Pacifica Testnet</span>
                          </span>
                          <FlowArrowBadge />
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-panel border border-border text-[11px]">
                            <span className="font-mono text-ink">+{mintUsdpAmount}</span>
                            <span className="inline-flex items-center">
                              <TokenBadge symbol="usdp" />
                            </span>
                            <span className="text-muted font-medium">USDP Margin</span>
                          </span>
                        </span>
                      ),
                    },
                  ]
                : [
                    { label: "Order", value: act.summary, highlight: true, mono: true },
                    {
                      label: "Pair",
                      value: `${act.inputToken} -> ${act.outputToken} (${act.amountLabel})`,
                      mono: true,
                      node: (
                        <span className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                          <TokenPill symbol={act.inputToken} />
                          <FlowArrowBadge />
                          <TokenPill symbol={act.outputToken} />
                          <span className="px-1.5 py-0.5 rounded-md bg-panel border border-border text-[11px] text-ink font-mono">
                            ({act.amountLabel})
                          </span>
                        </span>
                      ),
                    },
                  ];

        pendingApprovals.push({
          id: `exec-${msg.id}-${act.id}`,
          kind: "execute",
          badge:
            st === "executing"
              ? isCreditPurchase
                ? `Processing ${creditAssetLabel} Payment...`
                : "Executing Order..."
              : st === "failed"
                ? isCreditPurchase
                  ? "Payment Failed"
                  : "Execution Failed"
                : isCreditPurchase
                  ? "Pay AI Credits"
                  : "Approve Execution",
          meta: isCreditPurchase
            ? creditSourceLabel
            : isTransfer || act.slippageBps <= 0
              ? undefined
              : `${(act.slippageBps / 100).toFixed(2)}% slip`,
          status: st,
          rows,
          shieldReport: act.shieldReport,
          quoteComparison: act.quoteComparison,
          error: act.error,
          confirmLabel:
            st === "failed"
              ? isCreditPurchase
                ? `Retry ${creditAssetLabel} Payment`
                : "Retry & Execute"
              : isCreditPurchase
                ? `Approve & Pay ${creditAssetLabel}`
                : "Approve & Execute",
          executingLabel: isCreditPurchase ? `Paying ${creditAssetLabel}...` : "Executing...",
          onConfirm: () => onApproveAction && onApproveAction(msg.id, act),
          onCancel: () => onCancelAction && onCancelAction(msg.id, act.id),
        });
      }
    }

    if (msg.strategy && (msg.strategyStatus || "pending") === "pending") {
      const strat = msg.strategy;
      const rows = [
        { label: "Entry", value: strat.trigger, highlight: true },
        ...(strat.exitTrigger ? [{ label: "Exit", value: strat.exitTrigger, highlight: true }] : []),
        { label: "Action", value: strat.action },
        { label: "Venue", value: `${strat.venue} · ${strat.dailyBudget}` },
      ];
      pendingApprovals.push({
        id: `strat-${msg.id}-${strat.id}`,
        kind: "strategy",
        badge: "Confirm Strategy",
        meta: strat.leverage,
        status: "pending",
        rows,
        confirmLabel: "Confirm & Save",
        executingLabel: "Saving...",
        onConfirm: () => onConfirmStrategy && onConfirmStrategy(msg.id, strat),
        onCancel: () => onCancelStrategy && onCancelStrategy(msg.id),
        onInspect: onOpenStrategyDrawer
          ? () => onOpenStrategyDrawer(strat, msg.id, "pending")
          : undefined,
        inspectLabel: "Inspect ↗",
      });
    }
  }

  for (const extra of extraApprovals) {
    pendingApprovals.push(extra);
  }

  return pendingApprovals;
}
