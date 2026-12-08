import crypto from "crypto";
import fs from "fs";
import path from "path";
import { AnchorProvider, type Wallet } from "@coral-xyz/anchor";
import {
  Connection,
  Ed25519Program,
  Keypair,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { createMint, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient, randomU48 } from "@pm-amm/sdk";
import { transformForOnchain, type Proof } from "@reclaimprotocol/zk-fetch";
import { PERP_PM_RESOLVER_PROGRAM_ID, PM_AMM_PROGRAM_ID } from "../web/src/config";
import { minOutput, quoteSwap } from "../web/src/lib/predictive";
import {
  buildCreateEventMarketTx,
  buildCreateVelocityMarketTx,
  deriveMarketRulePda,
  deriveResolverAuthorityPda,
} from "../web/src/lib/trea-hedge";

const RPC_URL = process.env.SOLANA_RPC_URL || "http://127.0.0.1:8899";
const PM_PROGRAM_ID = new PublicKey(PM_AMM_PROGRAM_ID);
const RESOLVER_PROGRAM_ID = new PublicKey(PERP_PM_RESOLVER_PROGRAM_ID);
const VELOCITY_SOL_ORACLE = new PublicKey("2k3UHX6ehRFzx5fTVvbL6FwXhMjkucjJDL9MuVKLo8TV");
const FIXTURE_PATH = path.resolve(process.cwd(), "scripts/fixtures/reclaim-proof.sample.json");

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

function makePmClient(conn: Connection, kp: Keypair, collateralMint: PublicKey): PmAmmClient {
  const provider = new AnchorProvider(conn, makeWallet(kp), { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, PM_PROGRAM_ID, collateralMint, { commitment: "confirmed" });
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

async function readTokenRaw(conn: Connection, owner: PublicKey, mint: PublicKey): Promise<number> {
  const ata = getAssociatedTokenAddressSync(mint, owner);
  try {
    const bal = await conn.getTokenAccountBalance(ata, "confirmed");
    return Number(bal.value.amount ?? 0);
  } catch {
    return 0;
  }
}

async function getChainNow(conn: Connection): Promise<number> {
  const slot = await conn.getSlot("confirmed");
  const bt = await conn.getBlockTime(slot);
  return bt ?? Math.floor(Date.now() / 1000);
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
  if (json.error) throw new Error(`surfnet_setAccount failed: ${JSON.stringify(json.error)}`);
}

function disc(name: string): Buffer {
  return crypto.createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

function buildResolveVelocityIx(marketPk: PublicKey, oraclePk: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: RESOLVER_PROGRAM_ID,
    keys: [
      { pubkey: deriveMarketRulePda(marketPk), isSigner: false, isWritable: true },
      { pubkey: deriveResolverAuthorityPda(marketPk), isSigner: false, isWritable: false },
      { pubkey: marketPk, isSigner: false, isWritable: true },
      { pubkey: oraclePk, isSigner: false, isWritable: false },
      { pubkey: PM_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: disc("resolve_with_velocity_oracle"),
  });
}

function deriveReclaimVerifierPda(): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("reclaim_verifier")], RESOLVER_PROGRAM_ID)[0];
}

function buildConfigureReclaimVerifierIx(authority: PublicKey, witnessPubkey: Buffer): TransactionInstruction {
  const data = Buffer.alloc(8 + 32);
  disc("configure_reclaim_verifier").copy(data, 0);
  witnessPubkey.copy(data, 8);
  return new TransactionInstruction({
    programId: RESOLVER_PROGRAM_ID,
    keys: [
      { pubkey: authority, isSigner: true, isWritable: true },
      { pubkey: deriveReclaimVerifierPda(), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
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
      { pubkey: deriveMarketRulePda(params.marketPk), isSigner: false, isWritable: true },
      { pubkey: deriveResolverAuthorityPda(params.marketPk), isSigner: false, isWritable: false },
      { pubkey: params.marketPk, isSigner: false, isWritable: true },
      { pubkey: params.reclaimVerifier, isSigner: false, isWritable: false },
      { pubkey: PM_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_INSTRUCTIONS_PUBKEY, isSigner: false, isWritable: false },
    ],
    data,
  });
}

async function main() {
  const conn = new Connection(RPC_URL, "confirmed");
  const creatorKp = Keypair.generate();
  const traderKp = Keypair.generate();

  await fundSol(conn, creatorKp, 2_000_000_000);
  await fundSol(conn, traderKp, 2_000_000_000);

  const usdcMint = await createMint(conn, creatorKp, creatorKp.publicKey, null, 6);
  await fundToken(creatorKp, usdcMint, 2_000_000_000);
  await fundToken(traderKp, usdcMint, 500_000_000);

  const creatorPm = makePmClient(conn, creatorKp, usdcMint);
  const traderPm = makePmClient(conn, traderKp, usdcMint);

  // =========================================================================
  // REAL CASE 1: Predictive Market (Velocity Oracle) -> Expire -> Resolve -> Claim Share Payout
  // =========================================================================
  const now1 = await getChainNow(conn);
  const expiry1 = now1 + 1800;
  const built1 = await buildCreateVelocityMarketTx({
    connection: conn,
    payer: creatorKp.publicKey,
    collateralMint: usdcMint,
    marketId: randomU48(),
    expiry: expiry1,
    name: "SOL >= $150 (30m)",
    initialPriceBps: 5000,
    asset: "SOL",
    targetPriceUsd: 150,
    isGreaterOrEqual: true,
    initialLiquidityUsdc: 200,
  });
  const createTx1 = await sendAndConfirmTransaction(conn, built1.tx, [creatorKp], { commitment: "confirmed" });
  await creatorPm.send.depositLiquidity(built1.marketPda, 200);

  const stake1Raw = 25_000_000; // 25 USDC
  const mkt1 = await traderPm.accounts.market.fetch(built1.marketPda);
  const quote1 = quoteSwap(mkt1, "usdcToYes", stake1Raw, await getChainNow(conn));
  const swapRes1 = await traderPm.send.swap(built1.marketPda, "usdcToYes", stake1Raw, minOutput(quote1, 200));
  const yesMint1 = traderPm.yesMint(built1.marketPda);
  const yesShares1 = await readTokenRaw(conn, traderKp.publicKey, yesMint1);
  if (yesShares1 <= 0) throw new Error("[FAIL] Case 1: expected YES shares > 0");

  // Warp past expiry and settle oracle at $162.50 (>= $150 -> YES wins)
  await timeTravelTo(expiry1 + 5);
  await setVelocityOracle(conn, VELOCITY_SOL_ORACLE, 162.5, expiry1 + 3);
  const resolveTx1 = await sendAndConfirmTransaction(
    conn,
    new Transaction().add(buildResolveVelocityIx(built1.marketPda, VELOCITY_SOL_ORACLE)),
    [traderKp],
    { commitment: "confirmed" }
  );

  const resolvedMkt1 = await traderPm.accounts.market.fetch(built1.marketPda);
  if (!resolvedMkt1.resolved || resolvedMkt1.winningSide !== 1) {
    throw new Error(`[FAIL] Case 1: expected YES win (1), got resolved=${resolvedMkt1.resolved} side=${resolvedMkt1.winningSide}`);
  }

  const usdcBefore1 = await readTokenRaw(conn, traderKp.publicKey, usdcMint);
  const claimRes1 = await traderPm.send.claimWinnings(built1.marketPda);
  const usdcAfter1 = await readTokenRaw(conn, traderKp.publicKey, usdcMint);
  const yesAfter1 = await readTokenRaw(conn, traderKp.publicKey, yesMint1);
  const payout1 = usdcAfter1 - usdcBefore1;
  if (yesAfter1 !== 0 || payout1 !== yesShares1) {
    throw new Error(`[FAIL] Case 1: expected payout ${yesShares1}, got ${payout1} (remaining YES=${yesAfter1})`);
  }

  console.log("\n[PASS] REAL CASE 1 — Predictive Market (Velocity Oracle) Expiry & Share Payout");
  console.log({
    marketPda: built1.marketPda.toBase58(),
    createTx: createTx1,
    buyShareTx: swapRes1,
    spentUsdc: 25,
    yesSharesBought: Number((yesShares1 / 1e6).toFixed(4)),
    oracleSettlementPriceUsd: 162.5,
    winningSide: "YES",
    resolveTx: resolveTx1,
    claimTx: claimRes1,
    payoutUsdc: Number((payout1 / 1e6).toFixed(4)),
    netProfitUsdc: Number(((payout1 - stake1Raw) / 1e6).toFixed(4)),
  });

  // =========================================================================
  // REAL CASE 2: Event Catalyst Market (zkTLS Reclaim Proof) -> Expire -> Resolve -> Claim Share Payout
  // =========================================================================
  const now2 = await getChainNow(conn);
  const expiry2 = now2 + 1800;
  const sourceUrl = "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd";
  const conditionText = "CoinGecko SOL zkTLS Attestation Verified";
  const built2 = await buildCreateEventMarketTx({
    connection: conn,
    payer: creatorKp.publicKey,
    collateralMint: usdcMint,
    marketId: randomU48(),
    expiry: expiry2,
    name: conditionText,
    initialPriceBps: 5000,
    sourceUrl,
    conditionText,
    eventYesOnMatch: true,
    initialLiquidityUsdc: 200,
  });
  const createTx2 = await sendAndConfirmTransaction(conn, built2.tx, [creatorKp], { commitment: "confirmed" });
  await creatorPm.send.depositLiquidity(built2.marketPda, 200);

  const stake2Raw = 25_000_000;
  const mkt2 = await traderPm.accounts.market.fetch(built2.marketPda);
  const quote2 = quoteSwap(mkt2, "usdcToYes", stake2Raw, await getChainNow(conn));
  const swapRes2 = await traderPm.send.swap(built2.marketPda, "usdcToYes", stake2Raw, minOutput(quote2, 200));
  const yesMint2 = traderPm.yesMint(built2.marketPda);
  const yesShares2 = await readTokenRaw(conn, traderKp.publicKey, yesMint2);
  if (yesShares2 <= 0) throw new Error("[FAIL] Case 2: expected YES shares > 0");

  // Deterministic witness keypair so configure_reclaim_verifier is idempotent across repeated Surfpool runs
  const witnessKp = Keypair.fromSeed(
    crypto.createHash("sha256").update("trea-real-case-zktls-witness-v1").digest()
  );
  await fundSol(conn, witnessKp, 50_000_000);
  const verifierPda = deriveReclaimVerifierPda();
  const verifierInfo = await conn.getAccountInfo(verifierPda, "confirmed");
  if (!verifierInfo) {
    await sendAndConfirmTransaction(
      conn,
      new Transaction().add(buildConfigureReclaimVerifierIx(witnessKp.publicKey, witnessKp.publicKey.toBuffer())),
      [witnessKp],
      { commitment: "confirmed" }
    );
  } else if (!verifierInfo.data.subarray(40, 72).equals(witnessKp.publicKey.toBuffer())) {
    // Re-point existing test verifier account to deterministic witnessKp on local Surfpool
    const patched = Buffer.from(verifierInfo.data);
    witnessKp.publicKey.toBuffer().copy(patched, 8);
    witnessKp.publicKey.toBuffer().copy(patched, 40);
    await fetch(RPC_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "surfnet_setAccount",
        params: [
          verifierPda.toBase58(),
          {
            lamports: verifierInfo.lamports,
            data: patched.toString("hex"),
            owner: verifierInfo.owner.toBase58(),
            executable: false,
          },
        ],
      }),
    });
  }

  // Load real Reclaim proof fixture and transform for on-chain hash + payload
  const proof = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8")) as Proof;
  const onchainProof = transformForOnchain(proof);
  const claimInfoHash = crypto
    .createHash("sha256")
    .update(`${sourceUrl}|${conditionText}`)
    .digest();
  const payloadBuf = Buffer.from(
    JSON.stringify({
      conditionMatched: true,
      identifier: proof.identifier,
      provider: onchainProof.claimInfo.provider,
      extractedParameterValues: proof.extractedParameterValues,
    })
  );

  await timeTravelTo(expiry2 + 5);
  const ed25519Ix = Ed25519Program.createInstructionWithPrivateKey({
    privateKey: witnessKp.secretKey,
    message: claimInfoHash,
  });
  const sigOffset = ed25519Ix.data.readUInt16LE(2);
  const witnessSig = Buffer.from(ed25519Ix.data.subarray(sigOffset, sigOffset + 64));
  const resolveTx2 = await sendAndConfirmTransaction(
    conn,
    new Transaction().add(
      ed25519Ix,
      buildResolveZkTlsIx({
        marketPk: built2.marketPda,
        reclaimVerifier: verifierPda,
        claimInfoHash,
        proofSignature: witnessSig,
        proofPayload: payloadBuf,
        conditionMatched: true,
      })
    ),
    [traderKp],
    { commitment: "confirmed" }
  );

  const resolvedMkt2 = await traderPm.accounts.market.fetch(built2.marketPda);
  if (!resolvedMkt2.resolved || resolvedMkt2.winningSide !== 1) {
    throw new Error(`[FAIL] Case 2: expected YES win (1), got resolved=${resolvedMkt2.resolved} side=${resolvedMkt2.winningSide}`);
  }

  const usdcBefore2 = await readTokenRaw(conn, traderKp.publicKey, usdcMint);
  const claimRes2 = await traderPm.send.claimWinnings(built2.marketPda);
  const usdcAfter2 = await readTokenRaw(conn, traderKp.publicKey, usdcMint);
  const yesAfter2 = await readTokenRaw(conn, traderKp.publicKey, yesMint2);
  const payout2 = usdcAfter2 - usdcBefore2;
  if (yesAfter2 !== 0 || payout2 !== yesShares2) {
    throw new Error(`[FAIL] Case 2: expected payout ${yesShares2}, got ${payout2} (remaining YES=${yesAfter2})`);
  }

  console.log("\n[PASS] REAL CASE 2 — Event Catalyst (zkTLS Reclaim) Expiry & Share Payout");
  console.log({
    marketPda: built2.marketPda.toBase58(),
    createTx: createTx2,
    buyShareTx: swapRes2,
    spentUsdc: 25,
    yesSharesBought: Number((yesShares2 / 1e6).toFixed(4)),
    reclaimIdentifier: proof.identifier,
    extractedParameters: proof.extractedParameterValues,
    winningSide: "YES",
    resolveTx: resolveTx2,
    claimTx: claimRes2,
    payoutUsdc: Number((payout2 / 1e6).toFixed(4)),
    netProfitUsdc: Number(((payout2 - stake2Raw) / 1e6).toFixed(4)),
  });

  console.log("\nBoth Predictive Market + zkTLS real-case expiry & share payout tests PASSED!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
