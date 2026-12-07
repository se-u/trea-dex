import { PublicKey } from "@solana/web3.js";
import type { TicketPrefill } from "../types";

export const AGENT_MAX_LEVERAGE = 20;
export const AGENT_MIN_COLLATERAL_USDC = 1;
export const AGENT_MAX_COLLATERAL_USDC = 10_000;
export const AGENT_MAX_HEDGE_USDC = 5_000;

const ALLOWED_ASSETS = new Set<TicketPrefill["asset"]>(["SOL", "BTC", "ETH"]);

export type AgentPrefillValidation =
  | { ok: true; prefill: TicketPrefill }
  | { ok: false; reason: string };

export function expectedHedgeDirection(side: TicketPrefill["side"]): "usdcToNo" | "usdcToYes" {
  return side === "long" ? "usdcToNo" : "usdcToYes";
}

/**
 * Validates AI agent TicketPrefill suggestions against strict risk bounds before
 * hydrating the Order Ticket. Never trusts unvalidated LLM/edge-function parameters.
 */
export function validateAgentPrefill(raw: TicketPrefill): AgentPrefillValidation {
  if (!ALLOWED_ASSETS.has(raw.asset)) {
    return { ok: false, reason: `Unsupported asset: ${String(raw.asset)}` };
  }
  if (raw.side !== "long" && raw.side !== "short") {
    return { ok: false, reason: `Invalid perp side: ${String(raw.side)}` };
  }

  const leverage = raw.leverage ?? 5;
  if (!Number.isFinite(leverage) || leverage < 1 || leverage > AGENT_MAX_LEVERAGE) {
    return {
      ok: false,
      reason: `Leverage ${leverage}x outside safe agent policy bounds (1x-${AGENT_MAX_LEVERAGE}x)`,
    };
  }

  const collateralUsdc = raw.collateralUsdc ?? 25;
  if (
    !Number.isFinite(collateralUsdc) ||
    collateralUsdc < AGENT_MIN_COLLATERAL_USDC ||
    collateralUsdc > AGENT_MAX_COLLATERAL_USDC
  ) {
    return {
      ok: false,
      reason: `Collateral $${collateralUsdc} outside policy bounds ($${AGENT_MIN_COLLATERAL_USDC}-$${AGENT_MAX_COLLATERAL_USDC})`,
    };
  }

  let hedgeAmountMusdc = raw.hedgeAmountMusdc;
  if (hedgeAmountMusdc !== undefined) {
    if (!Number.isFinite(hedgeAmountMusdc) || hedgeAmountMusdc < 0 || hedgeAmountMusdc > AGENT_MAX_HEDGE_USDC) {
      return {
        ok: false,
        reason: `Hedge stake $${hedgeAmountMusdc} outside policy bounds ($0-$${AGENT_MAX_HEDGE_USDC})`,
      };
    }
    hedgeAmountMusdc = Math.round(hedgeAmountMusdc * 100) / 100;
  }

  let pmMarketPubkey = raw.pmMarketPubkey;
  if (pmMarketPubkey !== undefined) {
    try {
      pmMarketPubkey = new PublicKey(pmMarketPubkey).toBase58();
    } catch {
      return { ok: false, reason: "Malformed pmMarketPubkey in agent prefill" };
    }
  }

  return {
    ok: true,
    prefill: {
      asset: raw.asset,
      side: raw.side,
      leverage: Math.round(leverage * 10) / 10,
      collateralUsdc: Math.round(collateralUsdc * 100) / 100,
      hedgeAmountMusdc,
      pmMarketPubkey,
    },
  };
}
