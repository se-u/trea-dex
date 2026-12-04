import type { WalletTransferAsset } from "./WalletTransferModal";

export interface BackendStrategy {
  id: string;
  title: string;
  description: string;
  walletAddress: string;
  isLive: boolean;
  cronStatus?: "active" | "paused" | "completed" | "failed" | "executing";
  nextRunAt?: string;
  maxExecutions?: number;
  positionState?: "idle" | "entered";
  executionCount?: number;
  triggers: Array<{
    type: string;
    targetAsset: string;
    operator: string;
    value: number;
  }>;
  exitTriggers?: Array<{
    type: string;
    targetAsset: string;
    operator: string;
    value: number;
  }>;
  actions: Array<{
    type: string;
    amount: number;
    inputToken: string;
    outputToken: string;
    leverage: number;
    venue: string;
  }>;
}

export interface CronLogItem {
  timestamp: string;
  strategyId: string;
  strategyTitle: string;
  phase: string;
  metric: string;
  observedValue: number;
  targetValue: number;
  triggered: boolean;
  status?: string;
  actionTaken: string;
  error?: string;
}

export const DAILY_LIMIT_PRESETS = [50, 200, 500, 1000];
export const SLIPPAGE_PCT_PRESETS = [0.3, 0.5, 1.0, 2.0];

export const TRANSFER_ASSETS: Array<{
  symbol: WalletTransferAsset;
  badge: string;
  decimals: number;
}> = [
  { symbol: "SOL", badge: "sol", decimals: 4 },
  { symbol: "USDC", badge: "usdc", decimals: 2 },
  { symbol: "dUSDC", badge: "dusdc", decimals: 2 },
  { symbol: "dRAY", badge: "dray", decimals: 4 },
  { symbol: "USDP", badge: "usdp", decimals: 2 },
];

export const DEPOSIT_ASSETS: Array<{
  symbol: WalletTransferAsset;
  badge: string;
  tokenDecimals: number;
  presets: string[];
}> = [
  { symbol: "SOL", badge: "sol", tokenDecimals: 9, presets: ["0.1", "0.5", "1", "2"] },
  { symbol: "USDC", badge: "usdc", tokenDecimals: 6, presets: ["10", "50", "100", "250"] },
  { symbol: "dUSDC", badge: "dusdc", tokenDecimals: 6, presets: ["10", "50", "100", "250"] },
  { symbol: "dRAY", badge: "dray", tokenDecimals: 6, presets: ["1", "5", "10", "25"] },
];

export function toAtomicBaseUnits(
  rawAmount: string,
  decimals: number
): { atomic: string } | { error: string } {
  const trimmed = rawAmount.trim();
  if (!trimmed) {
    return { error: "Enter an amount to deposit." };
  }
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return { error: "Enter a valid positive numeric amount." };
  }
  const [whole, frac = ""] = trimmed.split(".");
  if (frac.length > decimals) {
    return { error: `Maximum ${decimals} decimal places allowed for this asset.` };
  }
  const paddedFrac = frac.padEnd(decimals, "0");
  const atomicBigInt = BigInt(`${whole}${paddedFrac}`);
  if (atomicBigInt <= BigInt(0)) {
    return { error: "Deposit amount must be greater than zero." };
  }
  return { atomic: atomicBigInt.toString() };
}

const CRON_KNOWN_TICKERS = [
  "dUSDC",
  "dRAY",
  "USDP",
  "USDC",
  "BTC",
  "SOL",
  "ETH",
  "HYPE",
  "AAVE",
  "BNB",
  "XRP",
  "DOGE",
  "SUI",
  "AVAX",
  "LINK",
  "TON",
  "UNI",
  "LTC",
  "ARB",
  "JUP",
  "NVDA",
  "AAPL",
  "GOOGL",
] as const;

export function extractCronTicker(log: CronLogItem): string | null {
  const haystack = `${log.actionTaken || ""} ${log.strategyTitle || ""} ${log.metric || ""}`;
  for (const sym of CRON_KNOWN_TICKERS) {
    const rx = new RegExp(`\\b${sym}\\b`, "i");
    if (rx.test(haystack)) return sym;
  }
  return null;
}

export function extractCronVenue(log: CronLogItem): "Pacifica" | "Raydium" | null {
  const lower = `${log.actionTaken || ""} ${log.strategyTitle || ""}`.toLowerCase();
  if (lower.includes("pacifica") || lower.includes("perp")) return "Pacifica";
  if (lower.includes("raydium") || lower.includes("swap") || lower.includes("clmm")) return "Raydium";
  return null;
}
