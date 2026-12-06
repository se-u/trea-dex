export type StableSymbol = "USDC" | "USDT";

export type StableRoutingPlan =
  | { case: 1; swap: null }
  | {
      case: 2 | 3 | 4;
      swap: { from: StableSymbol; to: StableSymbol; outUsd: number; deficitUsd: number };
    }
  | { case: "insufficient"; swap: null; message: string };

const EPS = 1e-6;

/**
 * Decides how to cover `requiredUsdt` (Perps margin) and `requiredUsdc` (pm-AMM shield)
 * from the trading account's USDT/USDC balances, swapping only the deficit.
 * All amounts are in USD (both stables are 6-dp, ~1:1).
 */
export function planStableRouting(params: {
  usdt: number;
  usdc: number;
  requiredUsdt: number;
  requiredUsdc: number;
  bufferBps?: number;
}): StableRoutingPlan {
  const { usdt, usdc, requiredUsdt, requiredUsdc } = params;
  const buf = 1 + (params.bufferBps ?? 10) / 10_000;
  const usdtDeficit = Math.max(0, requiredUsdt - usdt);
  const usdcDeficit = Math.max(0, requiredUsdc - usdc);

  const insufficient = (): StableRoutingPlan => ({
    case: "insufficient",
    swap: null,
    message: `Insufficient Unified USD Balance: need ${(requiredUsdt + requiredUsdc).toFixed(2)} USD (${requiredUsdt.toFixed(2)} USDT + ${requiredUsdc.toFixed(2)} USDC), have ${(usdt + usdc).toFixed(2)} USD (${usdt.toFixed(2)} USDT + ${usdc.toFixed(2)} USDC).`,
  });

  if (usdtDeficit <= EPS && usdcDeficit <= EPS) return { case: 1, swap: null };
  if (usdt + usdc + EPS < requiredUsdt + requiredUsdc) return insufficient();
  if (usdtDeficit > EPS && usdcDeficit > EPS) return insufficient();

  if (usdtDeficit > EPS) {
    const surplus = usdc - requiredUsdc;
    const outUsd = Math.min(usdtDeficit * buf, surplus);
    if (outUsd + EPS < usdtDeficit) return insufficient();
    return { case: usdt <= EPS ? 2 : 4, swap: { from: "USDC", to: "USDT", outUsd, deficitUsd: usdtDeficit } };
  }

  const surplus = usdt - requiredUsdt;
  const outUsd = Math.min(usdcDeficit * buf, surplus);
  if (outUsd + EPS < usdcDeficit) return insufficient();
  return { case: usdc <= EPS ? 3 : 4, swap: { from: "USDT", to: "USDC", outUsd, deficitUsd: usdcDeficit } };
}
