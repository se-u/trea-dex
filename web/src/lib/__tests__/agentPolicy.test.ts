import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import {
  AGENT_MAX_COLLATERAL_USDC,
  AGENT_MAX_LEVERAGE,
  expectedHedgeDirection,
  validateAgentPrefill,
} from "../agentPolicy";

describe("AI agent TicketPrefill policy bounds", () => {
  it("accepts valid SOL long prefill with valid pmMarketPubkey", () => {
    const market = Keypair.generate().publicKey.toBase58();
    const res = validateAgentPrefill({
      asset: "SOL",
      side: "long",
      leverage: 5,
      collateralUsdc: 50,
      hedgeAmountMusdc: 10,
      pmMarketPubkey: market,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.prefill.pmMarketPubkey).toBe(market);
      expect(expectedHedgeDirection(res.prefill.side)).toBe("usdcToNo");
    }
  });

  it("maps short side to usdcToYes hedge direction", () => {
    expect(expectedHedgeDirection("short")).toBe("usdcToYes");
    expect(expectedHedgeDirection("long")).toBe("usdcToNo");
  });

  it("rejects leverage above AGENT_MAX_LEVERAGE or <= 0", () => {
    const over = validateAgentPrefill({
      asset: "BTC",
      side: "long",
      leverage: AGENT_MAX_LEVERAGE + 1,
      collateralUsdc: 25,
    });
    expect(over.ok).toBe(false);

    const zero = validateAgentPrefill({
      asset: "ETH",
      side: "short",
      leverage: 0,
      collateralUsdc: 25,
    });
    expect(zero.ok).toBe(false);
  });

  it("rejects collateral outside policy bounds", () => {
    const res = validateAgentPrefill({
      asset: "SOL",
      side: "long",
      leverage: 5,
      collateralUsdc: AGENT_MAX_COLLATERAL_USDC + 500,
    });
    expect(res.ok).toBe(false);
  });

  it("rejects malformed pmMarketPubkey", () => {
    const res = validateAgentPrefill({
      asset: "SOL",
      side: "long",
      leverage: 5,
      collateralUsdc: 25,
      pmMarketPubkey: "not-a-valid-solana-pubkey",
    });
    expect(res.ok).toBe(false);
  });
});
