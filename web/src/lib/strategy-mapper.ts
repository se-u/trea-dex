import type { AgentItem, PaperTrade } from "../types";

export function formatStrategyActionLabel(
  action: any,
  fallback: string,
  includeDollarPrefix = false
): string {
  if (!action) return fallback;
  if (action.type === "rebalance") {
    const keys =
      action.targetWeights && typeof action.targetWeights === "object"
        ? Object.keys(action.targetWeights).filter(Boolean)
        : [];
    const pair =
      keys.length > 0
        ? keys.join("/")
        : `${action.inputToken || "SOL"}/${action.outputToken || "dUSDC"}`;
    return `REBALANCE: ${pair}`;
  }
  if (action.type === "spl_transfer") {
    const token = action.inputToken || action.outputToken || "USDC";
    return `PAYOUT: ${action.amount} ${token}`;
  }
  const prefix = includeDollarPrefix ? "$" : "";
  return `${String(action.type || "TRADE").toUpperCase()}: ${prefix}${action.amount} ${action.inputToken} -> ${action.outputToken}`;
}

export function formatStrategyVenueLabel(action: any, defaultRaydiumLabel: string): string {
  if (action?.venue === "pacifica") return "Pacifica Perpetuals";
  if (action?.venue === "spl" || action?.type === "spl_transfer") return "Solana SPL";
  return defaultRaydiumLabel;
}

export function mapStrategyToAgent(strat: any, index: number): AgentItem {
  const trigger = strat.triggers?.[0];
  const action = strat.actions?.[0];
  const venue = formatStrategyVenueLabel(action, "Raydium CLMM DEX");
  const themes: AgentItem["theme"][] = ["amber", "teal", "blue", "green", "purple", "olive"];
  const theme = strat.theme || themes[index % themes.length];
  const category: "treasol" | "community" = strat.category === "community" ? "community" : "treasol";

  const triggerStr = trigger
    ? trigger.type === "schedule"
      ? `Every ${strat.intervalSeconds || 60}s${strat.maxExecutions ? ` (max ${strat.maxExecutions}x)` : ""}`
      : `${trigger.targetAsset} ${trigger.type.replace(/_/g, " ")} ${trigger.operator} ${trigger.value}${trigger.type === "funding_rate" ? "%" : " USD"}`
    : "SOL funding rate <= 0.05%";

  const actionStr = formatStrategyActionLabel(action, "PERP LONG 15 USDP", true);

  const tokenList = Array.from(
    new Set(
      [action?.outputToken?.toLowerCase(), action?.inputToken?.toLowerCase()].filter(
        (t): t is string => Boolean(t && t !== "usdp")
      )
    )
  );

  return {
    id: strat.id,
    title: strat.title || `Strategy #${index + 1}`,
    description: strat.description || "Automated algorithmic trading strategy",
    author:
      strat.author ||
      (strat.walletAddress
        ? `@${strat.walletAddress.slice(0, 4)}...${strat.walletAddress.slice(-4)}`
        : "@treasol"),
    category,
    theme,
    tokens: tokenList.length > 0 ? tokenList : ["sol"],
    paperBalance: 500,
    returnUsd: 0,
    returnPercent: 0,
    thesis: strat.description,
    strategyParams: {
      venue,
      trigger: triggerStr,
      action: actionStr,
      leverage: `${action?.leverage || 1}x`,
      maxSlippage: `${((action?.maxSlippageBps || 50) / 100).toFixed(2)}%`,
      budget: `$${strat.riskLimits?.maxDailyBudgetUsd || 250} / day`,
    },
    cronStatus: strat.cronStatus,
    nextRunAt: strat.nextRunAt,
    executionCount: strat.executionCount,
    maxExecutions: strat.maxExecutions,
    sparklineData: [500, 502, 504, 503, 508, 512, 515],
  };
}

export function mapBackendTrade(t: any): PaperTrade {
  const cleanType = String(t.type || "TRADE").toUpperCase().replace(/_/g, " ");
  const assetSym = String(t.asset || "SOL");
  return {
    id: t.id || `trade-${t.timestamp}`,
    timestamp: new Date(t.timestamp).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
    type: cleanType,
    pair: t.venue === "pacifica" ? `${assetSym}-PERP` : assetSym,
    price: Number(t.entryPrice ?? 0),
    amount: Number(t.amount ?? 0),
    venue: t.venue === "jupiter" ? "raydium" : t.venue || "raydium",
    pnlUsd: Number(t.pnlUsd ?? 0),
    pnlPercent: Number(t.pnlPercent ?? 0),
  };
}
