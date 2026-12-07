import { BN } from "@anchor-lang/core";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import type { MarketAccount, PmAmmClient } from "@pm-amm/sdk";
import { describe, expect, it, vi } from "vitest";
import { buildAtomicPerpHedgeTx } from "../trea-hedge";
import { executePerpWithShield, ShieldExecutionError } from "../executePerpWithShield";

vi.mock("../pmAmmExec", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../pmAmmExec")>();
  return {
    ...actual,
    assertTradingAccountSolBalance: vi.fn().mockResolvedValue(undefined),
    buildPmAmmSwapPreIxs: vi.fn().mockResolvedValue([]),
  };
});

vi.mock("../stableBalance", () => ({
  planStableRouting: vi.fn().mockResolvedValue({
    usdtBalanceRaw: 100_000_000n,
    usdcBalanceRaw: 100_000_000n,
    swapFromUsdcRaw: 0n,
    swapToUsdcRaw: 0n,
    needsJupiterSwap: false,
    shortfallReason: null,
  }),
}));

vi.mock("../velocity-perps", () => ({
  buildOpenDriftPerpTx: vi.fn().mockResolvedValue({
    ixs: [
      SystemProgram.transfer({
        fromPubkey: Keypair.generate().publicKey,
        toPubkey: Keypair.generate().publicKey,
        lamports: 1,
      }),
    ],
    marketIndex: 0,
    baseAssetAmount: { toString: () => "1000" },
  }),
}));

const MOCK_BLOCKHASH = "11111111111111111111111111111111";
const Q48 = BigInt(2) ** BigInt(48);
const q = (rawUnits: number) => new BN(BigInt(Math.round(rawUnits)) * Q48);
const NOW = 1_800_000_000;
const HORIZON = 86_400;
const UNIT = 1_000_000;
const L_EFF = 1_000 * Math.sqrt(HORIZON);
const X0 = L_EFF * 0.3989422804014327;

function makeActiveMarket(overrides: Partial<Record<string, unknown>> = {}): MarketAccount {
  return {
    authority: Keypair.generate().publicKey,
    marketId: new BN(1),
    collateralMint: new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"),
    yesMint: Keypair.generate().publicKey,
    noMint: Keypair.generate().publicKey,
    vault: Keypair.generate().publicKey,
    startTs: new BN(NOW),
    endTs: new BN(NOW + HORIZON),
    lZero: q(1_000 * UNIT),
    reserveYes: q(X0 * UNIT),
    reserveNo: q(X0 * UNIT),
    lastAccrualTs: new BN(NOW),
    cumYesPerShare: new BN(0),
    cumNoPerShare: new BN(0),
    totalYesDistributed: new BN(0),
    totalNoDistributed: new BN(0),
    totalLpShares: new BN(0),
    resolved: false,
    winningSide: 0,
    bump: 255,
    name: [],
    initialPriceBps: 5000,
    group: Keypair.generate().publicKey,
    unclaimedExcessYes: new BN(0),
    unclaimedExcessNo: new BN(0),
    ...overrides,
  } as unknown as MarketAccount;
}

function makeMockConnection(nowSec = NOW): Connection {
  const clockData = Buffer.alloc(40);
  clockData.writeBigInt64LE(BigInt(nowSec), 32);

  return {
    getLatestBlockhash: vi.fn().mockResolvedValue({
      blockhash: MOCK_BLOCKHASH,
      lastValidBlockHeight: 100,
    }),
    getAccountInfo: vi.fn().mockResolvedValue({
      data: clockData,
      executable: false,
      lamports: 1_000_000,
      owner: PublicKey.default,
    }),
    getTokenAccountBalance: vi.fn().mockResolvedValue({
      value: { amount: "100000000", decimals: 6, uiAmount: 100 },
    }),
    simulateTransaction: vi.fn().mockResolvedValue({
      value: { err: null, logs: [] },
    }),
    sendRawTransaction: vi.fn(),
    confirmTransaction: vi.fn(),
  } as unknown as Connection;
}

function makeMockPmClient(market: MarketAccount, swapIx: TransactionInstruction): PmAmmClient {
  return {
    fetchMarket: vi.fn().mockResolvedValue(market),
    ix: {
      swap: vi.fn().mockResolvedValue(swapIx),
    },
  } as unknown as PmAmmClient;
}

describe("atomic Perp + Wick Shield transaction builder", () => {
  it("rejects pre-versioned perpTx in buildAtomicPerpHedgeTx", async () => {
    const payer = Keypair.generate().publicKey;
    const msg = new TransactionMessage({
      payerKey: payer,
      recentBlockhash: MOCK_BLOCKHASH,
      instructions: [],
    }).compileToV0Message();
    const vTx = new VersionedTransaction(msg);

    const res = await buildAtomicPerpHedgeTx({
      connection: makeMockConnection(),
      payer,
      perpTx: vTx,
      pmClient: makeMockPmClient(
        makeActiveMarket(),
        new TransactionInstruction({ keys: [], programId: SystemProgram.programId, data: Buffer.alloc(0) })
      ),
      pmMarket: Keypair.generate().publicKey,
      direction: "usdcToNo",
      amountInRaw: 1_000_000,
      minOutputRaw: 500_000,
    });

    expect(res.atomicReady).toBe(false);
    if (!res.atomicReady) {
      expect(res.reason).toBe("build_failed");
    }
  });

  it("rejects expired pm-AMM markets before building atomic tx", async () => {
    const payer = Keypair.generate().publicKey;
    const expiredMarket = makeActiveMarket({ endTs: new BN(NOW - 60) });
    const perpTx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: payer, toPubkey: Keypair.generate().publicKey, lamports: 1 })
    );

    const res = await buildAtomicPerpHedgeTx({
      connection: makeMockConnection(NOW),
      payer,
      perpTx,
      pmClient: makeMockPmClient(
        expiredMarket,
        new TransactionInstruction({ keys: [], programId: SystemProgram.programId, data: Buffer.alloc(0) })
      ),
      pmMarket: Keypair.generate().publicKey,
      direction: "usdcToNo",
      amountInRaw: 1_000_000,
      minOutputRaw: 500_000,
    });

    expect(res.atomicReady).toBe(false);
    if (!res.atomicReady) {
      expect(res.reason).toBe("build_failed");
    }
  });

  it("builds a valid atomic VersionedTransaction within Solana 1232-byte limit", async () => {
    const payer = Keypair.generate().publicKey;
    const perpTx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: payer, toPubkey: Keypair.generate().publicKey, lamports: 1 })
    );
    const swapIx = new TransactionInstruction({
      keys: [{ pubkey: payer, isSigner: true, isWritable: true }],
      programId: SystemProgram.programId,
      data: Buffer.from([1, 2, 3, 4]),
    });

    const res = await buildAtomicPerpHedgeTx({
      connection: makeMockConnection(),
      payer,
      perpTx,
      pmClient: makeMockPmClient(makeActiveMarket(), swapIx),
      pmMarket: Keypair.generate().publicKey,
      direction: "usdcToNo",
      amountInRaw: 1_000_000,
      minOutputRaw: 500_000,
    });

    expect(res.atomicReady).toBe(true);
    if (res.atomicReady) {
      expect(res.tx).toBeInstanceOf(VersionedTransaction);
      expect(res.serializedBytes).toBeGreaterThan(0);
      expect(res.serializedBytes).toBeLessThanOrEqual(1232);
      expect(res.usedAlt).toBe(false);
    }
  });

  it("returns exceeds_1232_bytes when combined instructions overflow packet limit", async () => {
    const payer = Keypair.generate().publicKey;
    const perpTx = new Transaction();
    for (let i = 0; i < 6; i++) {
      perpTx.add(
        SystemProgram.transfer({
          fromPubkey: payer,
          toPubkey: Keypair.generate().publicKey,
          lamports: 1,
        })
      );
    }
    const swapIx = new TransactionInstruction({
      keys: [{ pubkey: payer, isSigner: true, isWritable: true }],
      programId: SystemProgram.programId,
      data: Buffer.alloc(1050),
    });

    const res = await buildAtomicPerpHedgeTx({
      connection: makeMockConnection(),
      payer,
      perpTx,
      pmClient: makeMockPmClient(makeActiveMarket(), swapIx),
      pmMarket: Keypair.generate().publicKey,
      direction: "usdcToNo",
      amountInRaw: 1_000_000,
      minOutputRaw: 500_000,
    });

    expect(res.atomicReady).toBe(false);
    if (!res.atomicReady) {
      expect(res.reason).toBe("exceeds_1232_bytes");
    }
    expect(res.serializedBytes).toBeGreaterThan(1232);
  });

  it("fails fast on simulation error without calling sendRawTransaction", async () => {
    const signer = Keypair.generate();
    const connection = makeMockConnection();
    (connection.simulateTransaction as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      value: {
        err: { InstructionError: [0, { Custom: 6001 }] },
        logs: ["Program log: AnchorError caused by account: market. Error Code: MarketExpired."],
      },
    });

    await expect(
      executePerpWithShield({
        connection,
        signer,
        perp: {
          asset: "SOL",
          side: "long",
          notionalUsd: 50,
          entryPriceUsd: 150,
          collateralUsdc: 10,
        },
        existingVelocityUsdt: 0,
      })
    ).rejects.toThrow(ShieldExecutionError);

    expect(connection.sendRawTransaction).not.toHaveBeenCalled();
  });
});
