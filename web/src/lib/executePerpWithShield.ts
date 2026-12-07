import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { randomU48, type MarketAccount, type PmAmmClient, type SwapDirection } from "@pm-amm/sdk";
import { getVelocityUsdtMint, PM_AMM_COLLATERAL_MINT } from "../config";
import { confirmSignature } from "./confirmTx";
import { checkJupiterAvailability, getJupiterSwapBuild, type JupiterSwapBuild } from "./jupiter";
import {
  assertTradingAccountSolBalance,
  buildPmAmmSwapPreIxs,
  createTradingKeypairPmClient,
  executePmAmmDepositLiquidityWithKeypair,
  signAndSendTxWithKeypair,
} from "./pmAmmExec";
import {
  fetchOnChainClockSeconds,
  isMarketTradeable,
  marketState,
  minOutput,
  quoteSwap,
} from "./predictive";
import { planStableRouting, type StableRoutingPlan } from "./stableBalance";
import { makeMilestones, patchMilestone, type TradeMilestone } from "./tradeMilestones";
import {
  buildCreateVelocityMarketTx,
  buildRegisterHedgePolicyTx,
  fetchMarketRulesMap,
  type VelocityRuleAsset,
} from "./trea-hedge";
import { buildOpenDriftPerpTx } from "./velocity-perps";

const MAX_TX_BYTES = 1232;
const COMBINED_CU = 1_400_000;
const SPLIT_CU = 600_000;
const PM_AMM_SPLIT_CU = 1_400_000;

type PerpParams = Omit<
  Parameters<typeof buildOpenDriftPerpTx>[0],
  "connection" | "walletPubkey" | "usdtAtaBalanceRawOverride"
>;

export interface ShieldHedgeParams {
  market: PublicKey;
  marketAccount: MarketAccount;
  direction: SwapDirection;
  amountInRaw: number;
  minOutputRaw: number;
  registerPolicy?: {
    isLong: boolean;
    hedgeIsYes: boolean;
    entryPriceUsd: number;
    liquidationPriceUsd: number;
  };
}

export interface ExecutePerpWithShieldParams {
  connection: Connection;
  signer: Keypair;
  perp: PerpParams;
  hedge?: ShieldHedgeParams;
  /** Total USDT already deposited in the Velocity margin account (matches perp builder's shortfall math). */
  existingVelocityUsdt: number;
  slippageBps?: number;
  velocityLookupTables?: AddressLookupTableAccount[];
  onStepUpdate?: (steps: TradeMilestone[]) => void;
}

export interface ShieldExecutionResult {
  signatures: string[];
  perpSig: string;
  finalSig: string;
  policyRegistered: boolean;
  atomic: boolean;
  swapped: boolean;
  marketIndex: number;
  baseAssetAmount: string;
}

export class ShieldExecutionError extends Error {
  readonly retry: (() => Promise<ShieldExecutionResult>) | null;
  readonly completedSignatures: string[];

  constructor(
    message: string,
    completedSignatures: string[],
    retry: (() => Promise<ShieldExecutionResult>) | null
  ) {
    super(message);
    this.name = "ShieldExecutionError";
    this.completedSignatures = completedSignatures;
    this.retry = retry;
  }
}

const isComputeBudget = (ix: TransactionInstruction) => ix.programId.equals(ComputeBudgetProgram.programId);

function cu(units: number): TransactionInstruction {
  return ComputeBudgetProgram.setComputeUnitLimit({ units });
}

function dedupeAlts(alts: AddressLookupTableAccount[]): AddressLookupTableAccount[] {
  const seen = new Map<string, AddressLookupTableAccount>();
  for (const a of alts) seen.set(a.key.toBase58(), a);
  return [...seen.values()];
}

async function compileV0(
  connection: Connection,
  payer: PublicKey,
  ixs: TransactionInstruction[],
  alts: AddressLookupTableAccount[]
): Promise<VersionedTransaction> {
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(
    dedupeAlts(alts)
  );
  return new VersionedTransaction(msg);
}

async function readRawBalance(connection: Connection, owner: PublicKey, mint: string): Promise<bigint> {
  const ata = getAssociatedTokenAddressSync(new PublicKey(mint), owner);
  const res = await connection.getTokenAccountBalance(ata, "confirmed").catch(() => null);
  return BigInt(res?.value?.amount ?? "0");
}

function canMarketFillSwap(
  account: MarketAccount,
  direction: SwapDirection,
  amountInRaw: number,
  onChainNow: number
): { ok: true; minOut: number } | { ok: false; reason: string } {
  const st = marketState(account, onChainNow);
  if (st.resolved) return { ok: false, reason: "Market already resolved" };
  if (st.expired) return { ok: false, reason: "Market expired on-chain" };
  if (st.lEff <= 0 || st.x <= 1_000_000 || st.y <= 1_000_000) {
    return { ok: false, reason: "Market pool has zero or insufficient liquidity (L_eff)" };
  }
  try {
    const q = quoteSwap(account, direction, amountInRaw, onChainNow);
    const targetReserve = direction === "usdcToYes" ? st.x : st.y;
    if (q.out <= 0 || q.out >= targetReserve * 0.98) {
      return { ok: false, reason: "Swap output exceeds available pool reserve" };
    }
    return { ok: true, minOut: Math.max(1, minOutput(q, 500)) };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : "Quote failed" };
  }
}

async function resolveAndBuildHedgeIxs(params: {
  connection: Connection;
  signer: Keypair;
  pmClient: PmAmmClient;
  perp: PerpParams;
  perpMarketIndex: number;
  hedge: ShieldHedgeParams;
  checkLiveUsdc: boolean;
}): Promise<{
  ixs: TransactionInstruction[];
  policyRegistered: boolean;
  market: PublicKey;
}> {
  const { connection, signer, pmClient, perp, perpMarketIndex, hedge } = params;
  const payer = signer.publicKey;
  const onChainNow = await fetchOnChainClockSeconds(connection);

  let targetMarket = hedge.market;
  let marketAccount = await pmClient.fetchMarket(targetMarket).catch(() => null);
  let effectiveAmountInRaw = hedge.amountInRaw;

  if (params.checkLiveUsdc) {
    const collateralMint = marketAccount?.collateralMint ?? hedge.marketAccount.collateralMint;
    const liveUsdcRaw = await readRawBalance(connection, payer, collateralMint.toBase58());
    if (liveUsdcRaw < 1_000_000n) {
      throw new Error(
        `Insufficient USDC in Trading Account (${(Number(liveUsdcRaw) / 1e6).toFixed(2)} USDC available) for pm-AMM Wick Shield.`
      );
    }
    if (liveUsdcRaw < BigInt(effectiveAmountInRaw)) {
      effectiveAmountInRaw = Number(liveUsdcRaw);
    }
  }

  let check = marketAccount
    ? canMarketFillSwap(marketAccount, hedge.direction, effectiveAmountInRaw, onChainNow)
    : ({ ok: false, reason: "Market account not found" } as const);

  // If the chosen market expired on-chain or lacks liquidity, find another active funded market
  if (!check.ok) {
    const [allMarkets, rulesMap] = await Promise.all([
      pmClient.fetchAllMarkets().catch(() => []),
      fetchMarketRulesMap(connection).catch(() => new Map()),
    ]);
    const candidates = allMarkets
      .filter((m) => isMarketTradeable(m.account, onChainNow))
      .sort((a, b) => {
        const ra = rulesMap.get(a.publicKey.toBase58());
        const rb = rulesMap.get(b.publicKey.toBase58());
        const aMatch = ra?.asset === perp.asset ? 1 : 0;
        const bMatch = rb?.asset === perp.asset ? 1 : 0;
        if (aMatch !== bMatch) return bMatch - aMatch;
        return marketState(b.account, onChainNow).lEff - marketState(a.account, onChainNow).lEff;
      });

    for (const c of candidates) {
      const cCheck = canMarketFillSwap(c.account, hedge.direction, effectiveAmountInRaw, onChainNow);
      if (cCheck.ok) {
        targetMarket = c.publicKey;
        marketAccount = c.account;
        check = cCheck;
        break;
      }
    }
  }

  // If no active funded market exists on-chain, try creating & seeding a fresh +24h Velocity market
  if (!check.ok) {
    const collateralMint = new PublicKey(PM_AMM_COLLATERAL_MINT);
    const [solLamports, usdcRaw] = await Promise.all([
      connection.getBalance(payer, "confirmed"),
      readRawBalance(connection, payer, collateralMint.toBase58()),
    ]);
    const surplusUsdc = Math.floor((Number(usdcRaw) - effectiveAmountInRaw) / 1_000_000);
    const velocityAsset: VelocityRuleAsset | null =
      perp.asset === "SOL" || perp.asset === "BTC" || perp.asset === "ETH" ? perp.asset : null;

    if (velocityAsset && solLamports >= 70_000_000 && surplusUsdc >= 20) {
      const seedUsdc = Math.min(100, surplusUsdc);
      const isLong = perp.side === "long";
      const targetPriceUsd = Number(
        (hedge.registerPolicy?.liquidationPriceUsd ?? perp.entryPriceUsd * (isLong ? 0.9 : 1.1)).toFixed(2)
      );
      const created = await buildCreateVelocityMarketTx({
        connection,
        payer,
        collateralMint,
        marketId: randomU48(),
        expiry: onChainNow + 86_400,
        name: `${velocityAsset} ${!isLong ? ">=" : "<"} $${targetPriceUsd} (24H)`.slice(0, 64),
        initialPriceBps: 5000,
        asset: velocityAsset,
        targetPriceUsd,
        isGreaterOrEqual: !isLong,
        initialLiquidityUsdc: seedUsdc,
      });
      await signAndSendTxWithKeypair(connection, created.tx, signer);
      await executePmAmmDepositLiquidityWithKeypair({
        connection,
        signer,
        market: created.marketPda,
        amountUsdc: seedUsdc,
        collateralMint,
      });
      targetMarket = created.marketPda;
      marketAccount = await pmClient.fetchMarket(targetMarket);
      if (marketAccount) {
        check = canMarketFillSwap(marketAccount, hedge.direction, effectiveAmountInRaw, onChainNow);
      }
    }
  }

  if (!marketAccount || !check.ok) {
    throw new Error(
      `pm-AMM Shield unavailable (${!check.ok ? check.reason : "market missing"}). Ensure an active non-expired market with sufficient USDC liquidity exists.`
    );
  }

  const pre = await buildPmAmmSwapPreIxs(connection, payer, targetMarket, marketAccount);
  const swapIx = await pmClient.ix.swap({
    signer: payer,
    market: targetMarket,
    direction: hedge.direction,
    amountIn: effectiveAmountInRaw,
    minOutput: check.minOut,
    creatorAuthority: marketAccount.authority,
    collateralMint: marketAccount.collateralMint,
  });

  let policyIxs: TransactionInstruction[] = [];
  let policyRegistered = false;
  if (hedge.registerPolicy) {
    const policy = await buildRegisterHedgePolicyTx({
      connection,
      user: payer,
      pmMarket: targetMarket,
      perpMarketIndex,
      isLong: hedge.registerPolicy.isLong,
      hedgeIsYes: hedge.registerPolicy.hedgeIsYes,
      entryPriceUsd: hedge.registerPolicy.entryPriceUsd,
      liquidationPriceUsd: hedge.registerPolicy.liquidationPriceUsd,
      hedgeStakeRaw: BigInt(effectiveAmountInRaw),
    }).catch(() => null);
    if (policy) {
      policyIxs = policy.tx.instructions;
      policyRegistered = true;
    }
  }

  return {
    ixs: [...pre, swapIx, ...policyIxs],
    policyRegistered,
    market: targetMarket,
  };
}

function stepLabels(opts: { swap: boolean; hedge: boolean; split: boolean }): string[] {
  if (opts.swap || opts.split) {
    return [
      ...(opts.swap ? ["Swapping Stablecoin via Jupiter"] : []),
      "Opening Velocity Perps Position",
      ...(opts.hedge ? ["Activating pm-AMM Wick Shield"] : []),
    ];
  }
  return opts.hedge
    ? ["Building Atomic Bundle", "Confirming Perps + Shield On-Chain"]
    : ["Building Perps Order", "Confirming Perps On-Chain"];
}

/**
 * Opens a Velocity perp with an optional pm-AMM shield, auto-converting USDC<->USDT through Jupiter
 * when one side is short. Everything is signed in RAM by `signer`; never touches the wallet adapter.
 */
export async function executePerpWithShield(params: ExecutePerpWithShieldParams): Promise<ShieldExecutionResult> {
  const { connection, signer, hedge, onStepUpdate } = params;
  const payer = signer.publicKey;
  const completed: string[] = [];
  let steps: TradeMilestone[] = [];
  let activeIdx = 0;

  const emit = (next: TradeMilestone[]) => {
    steps = next;
    onStepUpdate?.(steps);
  };
  const markDone = (index: number, sig?: string) => {
    emit(patchMilestone(steps, index, { status: "done", txSignature: sig }, true));
    activeIdx = Math.min(index + 1, steps.length - 1);
  };

  const fail = (err: unknown, retry: (() => Promise<ShieldExecutionResult>) | null): never => {
    const message = err instanceof Error ? err.message : String(err);
    if (steps.length > 0) emit(patchMilestone(steps, activeIdx, { status: "error", error: message }));
    throw new ShieldExecutionError(message, [...completed], retry);
  };

  const retryAll = () => executePerpWithShield(params);

  let plan: StableRoutingPlan;
  let usdtRaw = 0n;
  let usdcRaw = 0n;
  try {
    await assertTradingAccountSolBalance(connection, payer, 10_000_000);
    [usdtRaw, usdcRaw] = await Promise.all([
      readRawBalance(connection, payer, getVelocityUsdtMint()),
      readRawBalance(connection, payer, PM_AMM_COLLATERAL_MINT),
    ]);
    const requiredCollateral = Math.max(params.perp.collateralUsdc ?? 0, params.perp.notionalUsd * 0.2);
    const desiredUsdt = Math.max(5, requiredCollateral * 1.15);
    const requiredUsdt = Math.max(0, desiredUsdt - params.existingVelocityUsdt);
    const requiredUsdc = hedge ? hedge.amountInRaw / 1_000_000 : 0;
    plan = planStableRouting({
      usdt: Number(usdtRaw) / 1e6,
      usdc: Number(usdcRaw) / 1e6,
      requiredUsdt,
      requiredUsdc,
    });
    if (plan.case === "insufficient") throw new Error(plan.message);
  } catch (err) {
    return fail(err, retryAll);
  }

  const needsSwap = plan.swap !== null;
  emit(makeMilestones(stepLabels({ swap: needsSwap, hedge: Boolean(hedge), split: false })));

  let jupiter: JupiterSwapBuild | null = null;
  let perpIxs: TransactionInstruction[] = [];
  let marketIndex = 0;
  let baseAssetAmount = "0";
  let hedgeIxs: TransactionInstruction[] = [];
  let policyRegistered = false;

  try {
    let usdtOverride = usdtRaw;
    if (plan.swap) {
      const avail = await checkJupiterAvailability(connection);
      if (!avail.available) throw new Error(avail.reason);
      const inputMint = plan.swap.from === "USDC" ? PM_AMM_COLLATERAL_MINT : getVelocityUsdtMint();
      const outputMint = plan.swap.to === "USDC" ? PM_AMM_COLLATERAL_MINT : getVelocityUsdtMint();
      const outRaw = BigInt(Math.ceil(plan.swap.outUsd * 1_000_000));
      jupiter = await getJupiterSwapBuild({
        connection,
        inputMint,
        outputMint,
        amountRaw: outRaw,
        takerPubkey: payer,
        slippageBps: params.slippageBps ?? 50,
      });
      const sourceBal = plan.swap.from === "USDC" ? usdcRaw : usdtRaw;
      const sourceReserved =
        plan.swap.from === "USDC" && hedge ? BigInt(hedge.amountInRaw) : 0n;
      if (jupiter.inAmountMax > sourceBal - sourceReserved && plan.swap.from === "USDC") {
        throw new Error(
          `Insufficient Unified USD Balance: Jupiter needs up to ${(Number(jupiter.inAmountMax) / 1e6).toFixed(2)} USDC after slippage.`
        );
      }
      if (plan.swap.to === "USDT") usdtOverride = usdtRaw + jupiter.outAmount;
    }

    const built = await buildOpenDriftPerpTx({
      ...params.perp,
      connection,
      walletPubkey: payer,
      usdtAtaBalanceRawOverride: usdtOverride,
    });
    perpIxs = built.tx.instructions.filter((ix) => !isComputeBudget(ix));
    marketIndex = built.marketIndex;
    baseAssetAmount = built.baseAssetAmount;

    if (hedge) {
      const pmClient = createTradingKeypairPmClient(connection, signer);
      const builtHedge = await resolveAndBuildHedgeIxs({
        connection,
        signer,
        pmClient,
        perp: params.perp,
        perpMarketIndex: built.marketIndex,
        hedge,
        checkLiveUsdc: plan.swap === null,
      });
      hedgeIxs = builtHedge.ixs;
      policyRegistered = builtHedge.policyRegistered;
    }
  } catch (err) {
    return fail(err, retryAll);
  }

  const jupIxs = jupiter?.ixs ?? [];
  const jupAlts = jupiter?.alts ?? [];
  const velAlts = params.velocityLookupTables ?? [];
  const combinedAlts = dedupeAlts([...jupAlts, ...velAlts]);

  const result = (perpSig: string, finalSig: string, atomic: boolean): ShieldExecutionResult => ({
    signatures: [...completed],
    perpSig,
    finalSig,
    policyRegistered,
    atomic,
    swapped: needsSwap,
    marketIndex,
    baseAssetAmount,
  });

  let combinedTx: VersionedTransaction | null = null;
  try {
    combinedTx = await compileV0(
      connection,
      payer,
      [cu(COMBINED_CU), ...jupIxs, ...perpIxs, ...hedgeIxs],
      combinedAlts
    );
    if (combinedTx.serialize().length > MAX_TX_BYTES) combinedTx = null;
  } catch {
    combinedTx = null;
  }

  if (combinedTx) {
    try {
      combinedTx.sign([signer]);
      const sim = await connection.simulateTransaction(combinedTx, { sigVerify: false });
      if (sim.value.err) {
        const { parseSolanaTxError } = await import("./solanaErrors");
        throw new Error(parseSolanaTxError(sim.value.err, sim.value.logs ?? []));
      }
      const sig = await connection.sendRawTransaction(combinedTx.serialize());
      await confirmSignature(connection, sig, "confirmed");
      completed.push(sig);
      const lastIdx = steps.length - 1;
      for (let i = 0; i < steps.length; i++) markDone(i, i === lastIdx ? sig : undefined);
      return result(sig, sig, true);
    } catch (err) {
      return fail(err, retryAll);
    }
  }

  // Sequential split fallback:
  // Tx 1 (if swap): Jupiter Swap + ALT
  // Tx 2: Velocity Perps Deposit & Open Order
  // Tx 3 (if hedge): pm-AMM Swap + optional register_hedge_policy
  const labels = stepLabels({ swap: needsSwap, hedge: Boolean(hedge), split: true });
  emit(
    labels.map((label, i) => ({
      id: `step-${i}`,
      label,
      status: i === 0 ? ("active" as const) : ("pending" as const),
    }))
  );
  activeIdx = 0;

  const swapIdx = needsSwap ? 0 : -1;
  const perpIdx = needsSwap ? 1 : 0;
  const hedgeIdx = hedge ? (needsSwap ? 2 : 1) : -1;

  let perpSig = "";
  let swapSettled = false;

  const runStep3Hedge = async (): Promise<ShieldExecutionResult> => {
    activeIdx = hedgeIdx;
    emit(patchMilestone(steps, hedgeIdx, { status: "active", error: undefined }));
    try {
      if (!hedge) throw new Error("Missing hedge configuration.");
      const pmClient = createTradingKeypairPmClient(connection, signer);
      const freshHedge = await resolveAndBuildHedgeIxs({
        connection,
        signer,
        pmClient,
        perp: params.perp,
        perpMarketIndex: marketIndex,
        hedge,
        checkLiveUsdc: true,
      });
      policyRegistered = freshHedge.policyRegistered;

      const hedgeTx = await compileV0(connection, payer, [cu(PM_AMM_SPLIT_CU), ...freshHedge.ixs], []);
      if (hedgeTx.serialize().length > MAX_TX_BYTES) {
        throw new Error("pm-AMM Shield bundle exceeds Solana's 1232-byte limit.");
      }

      hedgeTx.sign([signer]);
      const sim = await connection.simulateTransaction(hedgeTx, { sigVerify: false }).catch(() => null);
      if (sim?.value?.err) {
        console.error(
          "[executePerpWithShield] Tx 3 simulation failed (up to 45 logs):",
          (sim.value.logs ?? []).slice(0, 45)
        );
        throw new Error(
          `pm-AMM Wick Shield simulation failed: ${JSON.stringify(sim.value.err)}`
        );
      }

      const hedgeSig = await signAndSendTxWithKeypair(connection, hedgeTx, signer);
      completed.push(hedgeSig);
      markDone(hedgeIdx, hedgeSig);
      return result(perpSig, hedgeSig, false);
    } catch (err) {
      return fail(err, runStep3Hedge);
    }
  };

  const runStep2Perp = async (): Promise<ShieldExecutionResult> => {
    activeIdx = perpIdx;
    emit(patchMilestone(steps, perpIdx, { status: "active", error: undefined }));
    try {
      // If Jupiter swap just confirmed on-chain, rebuild Perps tx against the live ATA balance
      let stepPerpIxs = perpIxs;
      if (swapSettled) {
        const freshBuilt = await buildOpenDriftPerpTx({
          ...params.perp,
          connection,
          walletPubkey: payer,
        });
        stepPerpIxs = freshBuilt.tx.instructions.filter((ix) => !isComputeBudget(ix));
        marketIndex = freshBuilt.marketIndex;
        baseAssetAmount = freshBuilt.baseAssetAmount;
      }

      const perpTx = await compileV0(connection, payer, [cu(SPLIT_CU), ...stepPerpIxs], velAlts);
      if (perpTx.serialize().length > MAX_TX_BYTES) {
        throw new Error("Velocity Perps order bundle exceeds Solana's 1232-byte limit.");
      }
      perpSig = await signAndSendTxWithKeypair(connection, perpTx, signer);
      completed.push(perpSig);
      markDone(perpIdx, perpSig);
    } catch (err) {
      return fail(err, runStep2Perp);
    }

    if (!hedge) return result(perpSig, perpSig, false);
    return runStep3Hedge();
  };

  let swapAttempts = 0;
  const runStep1Swap = async (): Promise<ShieldExecutionResult> => {
    activeIdx = swapIdx;
    emit(patchMilestone(steps, swapIdx, { status: "active", error: undefined }));
    try {
      let currentJupIxs = jupIxs;
      let currentJupAlts = jupAlts;
      if (swapAttempts > 0 && plan.swap) {
        const inputMint = plan.swap.from === "USDC" ? PM_AMM_COLLATERAL_MINT : getVelocityUsdtMint();
        const outputMint = plan.swap.to === "USDC" ? PM_AMM_COLLATERAL_MINT : getVelocityUsdtMint();
        const outRaw = BigInt(Math.ceil(plan.swap.outUsd * 1_000_000));
        const refreshed = await getJupiterSwapBuild({
          connection,
          inputMint,
          outputMint,
          amountRaw: outRaw,
          takerPubkey: payer,
          slippageBps: params.slippageBps ?? 50,
        });
        currentJupIxs = refreshed.ixs;
        currentJupAlts = refreshed.alts;
      }
      swapAttempts++;

      const swapTx = await compileV0(connection, payer, [cu(SPLIT_CU), ...currentJupIxs], currentJupAlts);
      if (swapTx.serialize().length > MAX_TX_BYTES) {
        throw new Error(
          "Jupiter swap route exceeds Solana's 1232-byte limit. Try a smaller amount or retry for a shorter route."
        );
      }
      const swapSig = await signAndSendTxWithKeypair(connection, swapTx, signer);
      swapSettled = true;
      completed.push(swapSig);
      markDone(swapIdx, swapSig);
    } catch (err) {
      return fail(err, runStep1Swap);
    }

    return runStep2Perp();
  };

  if (needsSwap) {
    return runStep1Swap();
  }
  return runStep2Perp();
}
