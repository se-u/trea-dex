import crypto from "crypto";
import { AnchorProvider, type Wallet } from "@coral-xyz/anchor";
import {
  Connection,
  Ed25519Program,
  Keypair,
  PublicKey,
  sendAndConfirmTransaction,
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { createMint, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient, mapAnchorError, randomU48 } from "@pm-amm/sdk";
import { PERP_PM_RESOLVER_PROGRAM_ID, PM_AMM_PROGRAM_ID } from "../web/src/config";
import { minOutput, quoteSwap } from "../web/src/lib/predictive";
import {
  buildCreateEventMarketTx,
  buildCreateVelocityMarketTx,
  buildRegisterHedgePolicyTx,
  deriveMarketRulePda,
  deriveResolverAuthorityPda,
  fetchMarketRulesMap,
} from "../web/src/lib/trea-hedge";
import { buildOpenDriftPerpTx } from "../web/src/lib/velocity-perps";

const RPC_URL = process.env.SOLANA_RPC_URL || "http://127.0.0.1:8899";
const PM_PROGRAM_ID = new PublicKey(PM_AMM_PROGRAM_ID);
const RESOLVER_PROGRAM_ID = new PublicKey(PERP_PM_RESOLVER_PROGRAM_ID);
const VELOCITY_SOL_ORACLE = new PublicKey("2k3UHX6ehRFzx5fTVvbL6FwXhMjkucjJDL9MuVKLo8TV");
const USDT_MINT = new PublicKey("Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB");

function makeWallet(kp: Keypair): Wallet {
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T extends { partialSign?: (...args: unknown[]) => void; sign?: (...args: unknown[]) => void }>(
      tx: T
    ) => {
      if ("version" in tx && typeof tx.sign === "function") tx.sign([kp]);
      else if (typeof tx.partialSign === "function") tx.partialSign(kp);
      return tx;
    },
    signAllTransactions: async <T extends { partialSign?: (...args: unknown[]) => void; sign?: (...args: unknown[]) => void }>(
      txs: T[]
    ) => {
      for (const tx of txs) {
        if ("version" in tx && typeof tx.sign === "function") tx.sign([kp]);
        else if (typeof tx.partialSign === "function") tx.partialSign(kp);
      }
      return txs;
    },
  };
}

function makePmClient(conn: Connection, kp: Keypair, mint: PublicKey): PmAmmClient {
  const provider = new AnchorProvider(conn, makeWallet(kp), { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, PM_PROGRAM_ID, mint, { commitment: "confirmed" });
}

async function fundSol(conn: Connection, kp: Keypair, lamports: number) {
  const sig = await conn.requestAirdrop(kp.publicKey, lamports);
  await conn.confirmTransaction(sig, "confirmed");
}

async function fundToken(kp: Keypair, mint: PublicKey, amountRaw: number) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "surfnet_setTokenAccount",
      params: [kp.publicKey.toBase58(), mint.toBase58(), { amount: amountRaw, state: "initialized" }],
    }),
  });
  const json = (await res.json()) as { error?: unknown };
  if (json.error) throw new Error(`surfnet_setTokenAccount failed: ${JSON.stringify(json.error)}`);
}

async function getChainNow(conn: Connection): Promise<number> {
  const info = await conn.getAccountInfo(SYSVAR_CLOCK_PUBKEY, "confirmed");
  if (info?.data && info.data.length >= 40) {
    return Number(Buffer.from(info.data).readBigInt64LE(32));
  }
  const slot = await conn.getSlot("confirmed");
  return (await conn.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000);
}

async function timeTravelTo(unixSecs: number) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "surfnet_timeTravel",
      params: [{ absoluteTimestamp: unixSecs * 1000 }],
    }),
  });
  const json = (await res.json()) as { error?: unknown };
  if (json.error) throw new Error(`surfnet_timeTravel failed: ${JSON.stringify(json.error)}`);
}

async function setVelocityOracle(conn: Connection, oraclePk: PublicKey, priceUsd: number, publishTimeSec: number) {
  const info = await conn.getAccountInfo(oraclePk, "confirmed");
  if (!info?.data) throw new Error(`Velocity oracle ${oraclePk.toBase58()} not found on Surfpool`);
  const slot = await conn.getSlot("confirmed");
  const buf = Buffer.from(info.data);
  buf.writeBigInt64LE(BigInt(Math.round(priceUsd * 1e8)), 8);
  buf.writeBigInt64LE(BigInt(publishTimeSec), 16);
  if (buf.length >= 32) buf.writeBigUInt64LE(BigInt(slot + 2), 24);

  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "surfnet_setAccount",
      params: [
        oraclePk.toBase58(),
        { lamports: info.lamports, data: buf.toString("hex"), owner: info.owner.toBase58(), executable: false },
      ],
    }),
  });
  const json = (await res.json()) as { error?: unknown };
  if (json.error) throw new Error(`surfnet_setAccount(oracle) failed: ${JSON.stringify(json.error)}`);
}

async function readTokenRaw(conn: Connection, owner: PublicKey, mint: PublicKey): Promise<number> {
  const ata = getAssociatedTokenAddressSync(mint, owner);
  try {
    const bal = await conn.getTokenAccountBalance(ata, "confirmed");
    return Number(bal.value.amount ?? 0);
  } catch {
    return 0;
  }
}

function disc(name: string): Buffer {
  return crypto.createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

function buildResolveVelocityIx(marketPk: PublicKey, oraclePk: PublicKey): TransactionInstruction {
  const rulePda = deriveMarketRulePda(marketPk);
  const authPda = deriveResolverAuthorityPda(marketPk);
  return new TransactionInstruction({
    programId: RESOLVER_PROGRAM_ID,
    keys: [
      { pubkey: rulePda, isSigner: false, isWritable: true },
      { pubkey: authPda, isSigner: false, isWritable: false },
      { pubkey: marketPk, isSigner: false, isWritable: true },
      { pubkey: oraclePk, isSigner: false, isWritable: false },
      { pubkey: PM_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: disc("resolve_with_velocity_oracle"),
  });
}

function buildResolveZkTlsIx(params: {
  marketPk: PublicKey;
  reclaimVerifier: PublicKey;
  claimInfoHash: Buffer;
  proofSignature: Buffer;
  proofPayload: Buffer;
  conditionMatched: boolean;
}): TransactionInstruction {
  const rulePda = deriveMarketRulePda(params.marketPk);
  const authPda = deriveResolverAuthorityPda(params.marketPk);
  const d = disc("resolve_with_zktls");
  const data = Buffer.alloc(8 + 32 + 64 + 4 + params.proofPayload.length + 1);
  let o = 0;
  d.copy(data, o); o += 8;
  params.claimInfoHash.copy(data, o); o += 32;
  params.proofSignature.copy(data, o); o += 64;
  data.writeUInt32LE(params.proofPayload.length, o); o += 4;
  params.proofPayload.copy(data, o); o += params.proofPayload.length;
  data[o] = params.conditionMatched ? 1 : 0;

  return new TransactionInstruction({
    programId: RESOLVER_PROGRAM_ID,
    keys: [
      { pubkey: rulePda, isSigner: false, isWritable: true },
      { pubkey: authPda, isSigner: false, isWritable: false },
      { pubkey: params.marketPk, isSigner: false, isWritable: true },
      { pubkey: params.reclaimVerifier, isSigner: false, isWritable: false },
      { pubkey: PM_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_INSTRUCTIONS_PUBKEY, isSigner: false, isWritable: false },
    ],
    data,
  });
}

async function assertSimFail(conn: Connection, label: string, tx: Transaction, signer: Keypair, expectedSubstr?: string) {
  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = signer.publicKey;
  tx.sign(signer);
  const sim = await conn.simulateTransaction(tx);
  if (!sim.value.err) {
    throw new Error(`[FAIL] ${label}: expected simulation to fail, but it succeeded`);
  }
  const logs = (sim.value.logs || []).join(" ");
  const mapped = mapAnchorError(logs);
  const summary = mapped ? `${mapped.name} (${mapped.code})` : logs;
  if (expectedSubstr && !logs.includes(expectedSubstr) && !summary.includes(expectedSubstr)) {
    throw new Error(`[FAIL] ${label}: expected error containing "${expectedSubstr}", got ${summary}`);
  }
  console.log(`[PASS] ${label} -> rejected as expected (${mapped ? `${mapped.name} (${mapped.code})` : expectedSubstr ?? "err"})`);
}

async function main() {
  const conn = new Connection(RPC_URL, "confirmed");
  const creatorKp = Keypair.generate();
  const traderKp = Keypair.generate();
  const adminKp = Keypair.generate();

  await Promise.all([
    fundSol(conn, creatorKp, 1_000_000_000),
    fundSol(conn, traderKp, 500_000_000),
    fundSol(conn, adminKp, 200_000_000),
  ]);
  const musdcMint = await createMint(conn, creatorKp, creatorKp.publicKey, null, 6);
  await Promise.all([
    fundToken(creatorKp, musdcMint, 2_000_000_000),
    fundToken(traderKp, musdcMint, 500_000_000),
    fundToken(traderKp, USDT_MINT, 500_000_000),
  ]);
  const creatorPm = makePmClient(conn, creatorKp, musdcMint);
  const traderPm = makePmClient(conn, traderKp, musdcMint);
  const adminPm = makePmClient(conn, adminKp, musdcMint);

  // =========================================================================
  // TEST CASE 1: Permissionless Velocity Price Market Creation & Trustless Resolution
  // =========================================================================
  const now1 = await getChainNow(conn);
  const expiry1 = now1 + 3600;
  const built1 = await buildCreateVelocityMarketTx({
    connection: conn,
    payer: creatorKp.publicKey,
    collateralMint: musdcMint,
    marketId: randomU48(),
    expiry: expiry1,
    name: "SOL >= $150",
    initialPriceBps: 5000,
    asset: "SOL",
    targetPriceUsd: 150,
    isGreaterOrEqual: true,
    initialLiquidityUsdc: 200,
  });
  await sendAndConfirmTransaction(conn, built1.tx, [creatorKp], { commitment: "confirmed" });
  await creatorPm.send.depositLiquidity(built1.marketPda, 200);

  const mkt1 = await creatorPm.accounts.market.fetch(built1.marketPda);
  const expectedAuth1 = deriveResolverAuthorityPda(built1.marketPda);
  if (!mkt1.authority.equals(expectedAuth1)) {
    throw new Error(`[FAIL] 1a. expected authority ${expectedAuth1.toBase58()}, got ${mkt1.authority.toBase58()}`);
  }
  console.log(`[PASS] 1a. create_velocity_market ("SOL >= $150") locked authority to PDA ${expectedAuth1.toBase58()}`);

  // Trader buys NO tokens on "SOL >= $150"
  const q1 = quoteSwap(mkt1, "usdcToNo", 10_000_000, await getChainNow(conn));
  await traderPm.send.swap(built1.marketPda, "usdcToNo", 10_000_000, minOutput(q1, 200));
  const noMint1 = creatorPm.noMint(built1.marketPda);
  const traderNo1 = await readTokenRaw(conn, traderKp.publicKey, noMint1);
  if (traderNo1 <= 0) throw new Error("[FAIL] 1b. trader did not receive NO tokens");

  // Time-travel past expiry1, then verify creator & admin CANNOT manually resolve_market
  await timeTravelTo(expiry1 + 3);
  const creatorManualIx = await creatorPm.ix.resolveMarket({ signer: creatorKp.publicKey, market: built1.marketPda, side: "yes" });
  await assertSimFail(conn, "1b. creator_manual_resolve_blocked", new Transaction().add(creatorManualIx), creatorKp, "Unauthorized");
  const adminManualIx = await adminPm.ix.resolveMarket({ signer: adminKp.publicKey, market: built1.marketPda, side: "yes" });
  await assertSimFail(conn, "1c. admin_manual_resolve_blocked", new Transaction().add(adminManualIx), adminKp, "Unauthorized");

  // Set Velocity SOL oracle to $140 after expiry, then resolve_with_velocity_oracle -> NO wins!
  await setVelocityOracle(conn, VELOCITY_SOL_ORACLE, 140, expiry1 + 2);
  await sendAndConfirmTransaction(conn, new Transaction().add(buildResolveVelocityIx(built1.marketPda, VELOCITY_SOL_ORACLE)), [traderKp], { commitment: "confirmed" });

  const resolved1 = await creatorPm.accounts.market.fetch(built1.marketPda);
  if (!resolved1.resolved || resolved1.winningSide !== 2) {
    throw new Error(`[FAIL] 1d. expected NO wins (winningSide=2), got resolved=${resolved1.resolved}, side=${resolved1.winningSide}`);
  }
  const musdcBeforeClaim1 = await readTokenRaw(conn, traderKp.publicKey, musdcMint);
  await traderPm.send.claimWinnings(built1.marketPda);
  const musdcAfterClaim1 = await readTokenRaw(conn, traderKp.publicKey, musdcMint);
  if (musdcAfterClaim1 - musdcBeforeClaim1 !== traderNo1) {
    throw new Error(`[FAIL] 1d. expected +${traderNo1} mUSDC payout, got +${musdcAfterClaim1 - musdcBeforeClaim1}`);
  }
  console.log(`[PASS] 1d. resolve_with_velocity_oracle ($140 < $150 -> NO wins): claimed +${(traderNo1 / 1e6).toFixed(4)} mUSDC`);

  // =========================================================================
  // TEST CASE 2: Anti-Premature & Stale Oracle Guard
  // =========================================================================
  const now2 = await getChainNow(conn);
  const expiry2 = now2 + 3600;
  const built2 = await buildCreateVelocityMarketTx({
    connection: conn,
    payer: creatorKp.publicKey,
    collateralMint: musdcMint,
    marketId: randomU48(),
    expiry: expiry2,
    name: "SOL >= $150 Guard",
    initialPriceBps: 5000,
    asset: "SOL",
    targetPriceUsd: 150,
    isGreaterOrEqual: true,
    initialLiquidityUsdc: 100,
  });
  await sendAndConfirmTransaction(conn, built2.tx, [creatorKp], { commitment: "confirmed" });

  // 2a. Premature resolution before expiry must fail
  await setVelocityOracle(conn, VELOCITY_SOL_ORACLE, 140, now2);
  await assertSimFail(
    conn,
    "2a. premature_resolve_rejected (now < expiry)",
    new Transaction().add(buildResolveVelocityIx(built2.marketPda, VELOCITY_SOL_ORACLE)),
    traderKp,
    "NotExpiredYet"
  );

  // 2b. Time-travel past expiry, but oracle publish_time < expiry must fail
  await timeTravelTo(expiry2 + 5);
  await setVelocityOracle(conn, VELOCITY_SOL_ORACLE, 140, expiry2 - 10);
  await assertSimFail(
    conn,
    "2b. stale_oracle_before_expiry_rejected (publish_time < expiry)",
    new Transaction().add(buildResolveVelocityIx(built2.marketPda, VELOCITY_SOL_ORACLE)),
    traderKp,
    "PriceBeforeExpiry"
  );

  // =========================================================================
  // TEST CASE 3: Cross-Market Hedging (Wick Liquidation Protection)
  // =========================================================================
  const now3 = await getChainNow(conn);
  const expiry3 = now3 + 3600;
  await setVelocityOracle(conn, VELOCITY_SOL_ORACLE, 145, now3);

  const built3 = await buildCreateVelocityMarketTx({
    connection: conn,
    payer: creatorKp.publicKey,
    collateralMint: musdcMint,
    marketId: randomU48(),
    expiry: expiry3,
    name: "SOL >= $135",
    initialPriceBps: 5000,
    asset: "SOL",
    targetPriceUsd: 135,
    isGreaterOrEqual: true,
    initialLiquidityUsdc: 300,
  });
  await sendAndConfirmTransaction(conn, built3.tx, [creatorKp], { commitment: "confirmed" });
  await creatorPm.send.depositLiquidity(built3.marketPda, 300);

  // User opens Long SOL Perp ($10 collateral @ 10x -> liq ~$132) + buys NO on "SOL >= $135" + registers HedgePolicy
  const perpOpen = await buildOpenDriftPerpTx({
    connection: conn,
    walletPubkey: traderKp.publicKey,
    asset: "SOL",
    side: "long",
    notionalUsd: 100,
    entryPriceUsd: 145,
    collateralUsdc: 10,
    marginMode: "Cross",
    orderType: "market",
  });
  await sendAndConfirmTransaction(conn, perpOpen.tx, [traderKp], { commitment: "confirmed" });

  const hedgeStakeRaw = 15_000_000; // 15 mUSDC
  const mkt3 = await traderPm.accounts.market.fetch(built3.marketPda);
  const q3 = quoteSwap(mkt3, "usdcToNo", hedgeStakeRaw, await getChainNow(conn));
  await traderPm.send.swap(built3.marketPda, "usdcToNo", hedgeStakeRaw, minOutput(q3, 200));

  const policyBuilt = await buildRegisterHedgePolicyTx({
    connection: conn,
    user: traderKp.publicKey,
    pmMarket: built3.marketPda,
    perpMarketIndex: 0,
    isLong: true,
    hedgeIsYes: false,
    entryPriceUsd: 145,
    liquidationPriceUsd: 132,
    hedgeStakeRaw: BigInt(hedgeStakeRaw),
  });
  if (!policyBuilt) throw new Error("[FAIL] 3a. buildRegisterHedgePolicyTx returned null for valid Velocity rule");
  await sendAndConfirmTransaction(conn, policyBuilt.tx, [traderKp], { commitment: "confirmed" });
  const hedgeNoBal = await readTokenRaw(conn, traderKp.publicKey, traderPm.noMint(built3.marketPda));
  console.log(
    `[PASS] 3a. cross_market_hedge_opened: Long SOL $10x10x + ${(hedgeNoBal / 1e6).toFixed(4)} NO + HedgePolicy PDA (${policyBuilt.hedgePolicyPda.toBase58().slice(0, 8)}...)`
  );

  // Simulate wick drop to $128 (below $135 & liq $132) -> resolve PM-AMM via same Velocity oracle -> claim payout
  await timeTravelTo(expiry3 + 3);
  await setVelocityOracle(conn, VELOCITY_SOL_ORACLE, 128, expiry3 + 2);
  await sendAndConfirmTransaction(conn, new Transaction().add(buildResolveVelocityIx(built3.marketPda, VELOCITY_SOL_ORACLE)), [traderKp], { commitment: "confirmed" });

  const musdcBefore3 = await readTokenRaw(conn, traderKp.publicKey, musdcMint);
  await traderPm.send.claimWinnings(built3.marketPda);
  const musdcAfter3 = await readTokenRaw(conn, traderKp.publicKey, musdcMint);
  const payout3 = musdcAfter3 - musdcBefore3;
  if (payout3 <= hedgeStakeRaw) {
    throw new Error(`[FAIL] 3b. expected hedge payout > ${hedgeStakeRaw}, got ${payout3}`);
  }
  console.log(
    `[PASS] 3b. liquidation_protection_payout ($128 < $135): claimed +${(payout3 / 1e6).toFixed(4)} mUSDC (net hedge profit +${((payout3 - hedgeStakeRaw) / 1e6).toFixed(4)} mUSDC offsets Perps loss)`
  );

  // =========================================================================
  // TEST CASE 4: Event Catalyst / News Market Flow (zkTLS)
  // =========================================================================
  const now4 = await getChainNow(conn);
  const expiry4 = now4 + 3600;
  const sourceUrl = "https://www.federalreserve.gov/newsevents/pressreleases.htm";
  const conditionText = "Fed cuts rates >= 25bps in Dec?";
  const built4 = await buildCreateEventMarketTx({
    connection: conn,
    payer: creatorKp.publicKey,
    collateralMint: musdcMint,
    marketId: randomU48(),
    expiry: expiry4,
    name: conditionText,
    initialPriceBps: 5000,
    sourceUrl,
    conditionText,
    eventYesOnMatch: true,
    initialLiquidityUsdc: 200,
  });
  await sendAndConfirmTransaction(conn, built4.tx, [creatorKp], { commitment: "confirmed" });
  await creatorPm.send.depositLiquidity(built4.marketPda, 200);

  // Verify MarketRule is classified as EventZkTls (ruleKind === 2) and bypasses register_hedge_policy
  const rulesMap = await fetchMarketRulesMap(conn);
  const eventRule = rulesMap.get(built4.marketPda.toBase58());
  if (!eventRule || eventRule.ruleKind !== 2 || eventRule.sourceUrl !== sourceUrl) {
    throw new Error(`[FAIL] 4a. expected ruleKind=2 & sourceUrl=${sourceUrl}, got ${JSON.stringify(eventRule)}`);
  }
  const skippedPolicy = await buildRegisterHedgePolicyTx({
    connection: conn,
    user: traderKp.publicKey,
    pmMarket: built4.marketPda,
    perpMarketIndex: 0,
    isLong: true,
    hedgeIsYes: false,
    entryPriceUsd: 145,
    liquidationPriceUsd: 132,
    hedgeStakeRaw: 10_000_000n,
  });
  if (skippedPolicy !== null) {
    throw new Error("[FAIL] 4a. Event Catalyst market must bypass register_hedge_policy");
  }

  // Trader executes direct PM-AMM swap (YES)
  const mkt4 = await traderPm.accounts.market.fetch(built4.marketPda);
  const q4 = quoteSwap(mkt4, "usdcToYes", 10_000_000, await getChainNow(conn));
  await traderPm.send.swap(built4.marketPda, "usdcToYes", 10_000_000, minOutput(q4, 200));
  const traderYes4 = await readTokenRaw(conn, traderKp.publicKey, traderPm.yesMint(built4.marketPda));

  // Time-travel past expiry4 and resolve with Reclaim zk-fetch style proof
  await timeTravelTo(expiry4 + 3);
  const conditionHash = crypto.createHash("sha256").update(`${sourceUrl}|${conditionText}`).digest();
  const reclaimSampleProof = Buffer.from(
    JSON.stringify({
      identifier: conditionHash.toString("hex"),
      claimData: { provider: "http", parameters: { url: sourceUrl }, context: { extractedParameters: { cutBps: "25" } } },
    })
  );
  const ed25519Ix = Ed25519Program.createInstructionWithPrivateKey({
    privateKey: traderKp.secretKey,
    message: conditionHash,
  });
  // Ed25519Program data layout: 16B header + 32B pubkey + 64B signature + message
  const witnessSig = Buffer.from(ed25519Ix.data.subarray(48, 112));
  await sendAndConfirmTransaction(
    conn,
    new Transaction().add(
      ed25519Ix,
      buildResolveZkTlsIx({
        marketPk: built4.marketPda,
        reclaimVerifier: Keypair.generate().publicKey,
        claimInfoHash: conditionHash,
        proofSignature: witnessSig,
        proofPayload: reclaimSampleProof,
        conditionMatched: true,
      })
    ),
    [traderKp],
    { commitment: "confirmed" }
  );

  const resolved4 = await creatorPm.accounts.market.fetch(built4.marketPda);
  if (!resolved4.resolved || resolved4.winningSide !== 1) {
    throw new Error(`[FAIL] 4b. expected YES wins (winningSide=1), got ${resolved4.resolved}/${resolved4.winningSide}`);
  }
  const musdcBefore4 = await readTokenRaw(conn, traderKp.publicKey, musdcMint);
  await traderPm.send.claimWinnings(built4.marketPda);
  const musdcAfter4 = await readTokenRaw(conn, traderKp.publicKey, musdcMint);
  if (musdcAfter4 - musdcBefore4 !== traderYes4) {
    throw new Error(`[FAIL] 4b. expected +${traderYes4} mUSDC payout, got +${musdcAfter4 - musdcBefore4}`);
  }
  console.log(`[PASS] 4. event_catalyst_zktls_flow: bypassed HedgePolicy, resolved YES via Reclaim proof, claimed +${(traderYes4 / 1e6).toFixed(4)} mUSDC`);

  console.log("\nAll 4 PM-AMM + trea_hedge + Perps integration test cases passed!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
