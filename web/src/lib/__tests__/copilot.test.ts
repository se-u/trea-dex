import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { validateAgentPrefill } from "../agentPolicy";
import { sendChatMessage } from "../api";
import {
  buildArtifactFromSnapshot,
  parseCopilotIntent,
  runDeterministicCopilot,
  type CopilotOnChainContext,
} from "../copilot";

const SAMPLE_MARKET_PUBKEY = Keypair.generate().publicKey.toBase58();

const SAMPLE_CTX: CopilotOnChainContext = {
  oraclePrices: { SOL: 150, BTC: 95000, ETH: 3200 },
  pmMarkets: [
    {
      pubkey: SAMPLE_MARKET_PUBKEY,
      name: "SOL >= $135 by Fri",
      yesPrice: 0.72,
      noPrice: 0.28,
      secondsLeft: 7200,
      resolved: false,
    },
  ],
};

describe("Copilot intent parser & artifact builder", () => {
  it("parses leverage without confusing it for USD collateral", () => {
    const withAmount = parseCopilotIntent("SOL 5x long $200");
    expect(withAmount.asset).toBe("SOL");
    expect(withAmount.side).toBe("long");
    expect(withAmount.leverage).toBe(5);
    expect(withAmount.collateralUsdc).toBe(200);
    expect(withAmount.artifactType).toBe("hedge_payoff");

    const withoutAmount = parseCopilotIntent("BTC 10x short");
    expect(withoutAmount.asset).toBe("BTC");
    expect(withoutAmount.side).toBe("short");
    expect(withoutAmount.leverage).toBe(10);
    expect(withoutAmount.collateralUsdc).toBe(50);
  });

  it("routes prompts to edge_finder, catalyst_matrix, and instrument_verdict", () => {
    expect(parseCopilotIntent("Show SOL pm-AMM pool odds and strike").artifactType).toBe("edge_finder");
    expect(parseCopilotIntent("What catalyst events expire soon?").artifactType).toBe("catalyst_matrix");
    expect(parseCopilotIntent("Compare ETH perps vs pm-AMM ROI").artifactType).toBe("instrument_verdict");
  });

  it("builds valid hedge_payoff, instrument_verdict, edge_finder, and catalyst_matrix artifacts with policy-compliant prefills", () => {
    const types = ["hedge_payoff", "instrument_verdict", "edge_finder", "catalyst_matrix"] as const;
    for (const t of types) {
      const artifact = buildArtifactFromSnapshot(
        t,
        { asset: "SOL", side: "long", leverage: 5, collateralUsdc: 100, hedgeStakeMusdc: 10 },
        SAMPLE_CTX
      );
      expect(artifact.type).toBe(t);
      expect(artifact.prefill).toBeDefined();
      const checked = validateAgentPrefill(artifact.prefill!);
      expect(checked.ok).toBe(true);
    }

    const payoff = buildArtifactFromSnapshot(
      "hedge_payoff",
      { asset: "SOL", side: "long", leverage: 5, collateralUsdc: 100, hedgeStakeMusdc: 10 },
      SAMPLE_CTX
    );
    if (payoff.type === "hedge_payoff") {
      expect(payoff.scenarios).toHaveLength(3);
      expect(payoff.scenarios[0].hedgedPnlUsd).toBeGreaterThan(payoff.scenarios[0].unhedgedPnlUsd);
    }
  });

  it("runs deterministic copilot offline and via sendChatMessage deterministic-mcp mode", async () => {
    const direct = runDeterministicCopilot("ETH 4x short 150 usdc", SAMPLE_CTX);
    expect(direct.reply).toContain("ETH");
    expect(direct.artifact.prefill?.side).toBe("short");
    expect(direct.artifact.prefill?.collateralUsdc).toBe(150);

    const res = await sendChatMessage({
      message: "SOL 5x long $100",
      history: [],
      walletAddress: "",
      model: "deterministic-mcp",
      executionMode: "ask",
      onChainContext: SAMPLE_CTX as unknown as Record<string, unknown>,
    });
    expect(res.ok).toBe(true);
    expect(res.status).toBe(200);
    expect(res.data.artifact.type).toBe("hedge_payoff");
    expect(res.data.artifact.prefill.collateralUsdc).toBe(100);
  });

  it("audits open perp positions and balances for Audit My Risk", () => {
    const withPosition = runDeterministicCopilot(
      "Audit my open perp positions, balances, and liquidation risk",
      {
        ...SAMPLE_CTX,
        balances: { sol: 1.5, usdc: 250 },
        perpPositions: [
          {
            kind: "perp",
            asset: "BTC",
            marketIndex: 1,
            side: "short",
            sizeUnits: 0.01,
            entryNotionalUsd: 950,
          },
        ],
      }
    );
    expect(withPosition.reply).toContain("1 open perp position(s)");
    expect(withPosition.reply).toContain("BTC SHORT");
    expect(withPosition.artifact.prefill?.asset).toBe("BTC");
    expect(withPosition.artifact.prefill?.side).toBe("short");

    const noPositions = runDeterministicCopilot("Audit my risk", {
      ...SAMPLE_CTX,
      balances: { sol: 0.5, usdc: 100 },
      perpPositions: [],
    });
    expect(noPositions.reply).toContain("No open perp positions");
    expect(noPositions.artifact.prefill?.asset).toBe("SOL");
  });
});
