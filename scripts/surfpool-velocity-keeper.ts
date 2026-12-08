import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  sendAndConfirmTransaction,
  SYSVAR_CLOCK_PUBKEY,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { ReclaimClient, transformForOnchain } from "@reclaimprotocol/zk-fetch";
import {
  getPerpMarketPublicKeySync,
  getSpotMarketPublicKeySync,
  getUserAccountPublicKeySync,
  getUserStatsAccountPublicKey,
  getVelocityStateAccountPublicKey,
  PerpMarkets,
  SpotMarkets,
} from "@velocity-exchange/sdk";

import { envStr, loadRootEnv } from "./env";
import { AnchorProvider, type Wallet } from "@coral-xyz/anchor";
import { PmAmmClient, randomU48 } from "@pm-amm/sdk";
import { fetchOnChainClockSeconds } from "../web/src/lib/predictive";
import { buildCreateVelocityMarketTx, fetchMarketRulesMap, type VelocityRuleAsset } from "../web/src/lib/trea-hedge";

loadRootEnv();

const RPC_URL = envStr(["SOLANA_RPC_URL"], "http://127.0.0.1:8899");
const VELOCITY_PROGRAM_ID = new PublicKey(
  envStr("VELOCITY_PROGRAM_ID", "vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P")
);
const TREA_HEDGE_PROGRAM_ID = new PublicKey(
  envStr("TREA_HEDGE_PROGRAM_ID", "2ZBcyqxeFq3VWGuiGK1G2VX3r6irC5wzrqs16HwYm84y")
);
const PM_AMM_PROGRAM_ID = new PublicKey(
  envStr("PM_AMM_PROGRAM_ID", "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y")
);
const VELOCITY_STATE_PDA = "2etx5NvPNxeMZ7EfHE6GjJfW2imRYEUANehNS1WB4CVW";
const EXCHANGE_STATUS_OFFSET = 1366;
const MAX_SUBACCOUNTS_OFFSET = 1370;
const CRANK_INTERVAL_MS = 400;
const PRICE_REFRESH_MS = 5000;
const MARKET_RULE_POLL_MS = 5000;
const FILL_PERP_ORDER_DISC = Buffer.from([13, 188, 248, 103, 134, 217, 106, 240]);
const MARKET_RULE_DISC = crypto.createHash("sha256").update("account:MarketRule").digest().subarray(0, 8);
const RESOLVE_VELOCITY_DISC = crypto
  .createHash("sha256")
  .update("global:resolve_with_velocity_oracle")
  .digest()
  .subarray(0, 8);
const RESOLVE_ZKTLS_DISC = crypto
  .createHash("sha256")
  .update("global:resolve_with_zktls")
  .digest()
  .subarray(0, 8);
const ZKTLS_MODE = (process.env.ZKTLS_MODE || "off").toLowerCase(); // "off" | "mock" | "live"
const attemptedZkTlsMarkets = new Set<string>();

let cachedPrices: Record<string, number> = {};
let lastPriceFetchMs = 0;

async function refreshCoinGeckoPrices(): Promise<Record<string, number>> {
  if (Date.now() - lastPriceFetchMs < PRICE_REFRESH_MS && Object.keys(cachedPrices).length > 0) {
    return cachedPrices;
  }
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  try {
    let data: any = null;
    if (supabaseUrl) {
      const res = await fetch(`${supabaseUrl}/functions/v1/cg-proxy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path: "/simple/price",
          params: { ids: "solana,bitcoin,ethereum", vs_currencies: "usd" },
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: any };
        data = json?.data;
      }
    } else {
      const res = await fetch(
        "https://api.coingecko.com/api/v3/simple/price?ids=solana,bitcoin,ethereum&vs_currencies=usd"
      );
      if (res.ok) data = await res.json();
    }
    if (data) {
      const next: Record<string, number> = {};
      if (data.solana?.usd) next.SOL = Number(data.solana.usd);
      if (data.bitcoin?.usd) next.BTC = Number(data.bitcoin.usd);
      if (data.ethereum?.usd) next.ETH = Number(data.ethereum.usd);
      if (Object.keys(next).length > 0) {
        cachedPrices = next;
        lastPriceFetchMs = Date.now();
      }
    }
  } catch {
    // Keep last cached prices on transient network failure
  }
  return cachedPrices;
}

async function surfnetSetAccount(
  pk: string,
  data: Buffer,
  owner: string,
  lamports: number
): Promise<void> {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "surfnet_setAccount",
      params: [
        pk,
        {
          lamports,
          data: data.toString("hex"),
          owner,
          executable: false,
        },
      ],
    }),
  });
  const json = (await res.json()) as { error?: unknown };
  if (json.error) {
    throw new Error(`surfnet_setAccount(${pk}) failed: ${JSON.stringify(json.error)}`);
  }
}

async function unpauseAndRaiseCap(conn: Connection): Promise<void> {
  const pk = new PublicKey(VELOCITY_STATE_PDA);
  const info = await conn.getAccountInfo(pk);
  if (!info?.data) throw new Error("Velocity state account not found on Surfpool");

  const buf = Buffer.from(info.data);
  const prevStatus = buf[EXCHANGE_STATUS_OFFSET];
  const prevMax = buf.readUInt16LE(MAX_SUBACCOUNTS_OFFSET);

  if (prevStatus !== 0 || prevMax < 50000) {
    buf[EXCHANGE_STATUS_OFFSET] = 0;
    buf.writeUInt16LE(Math.max(prevMax, 50000), MAX_SUBACCOUNTS_OFFSET);
    await surfnetSetAccount(pk.toBase58(), buf, info.owner.toBase58(), info.lamports);
    console.log(
      `[keeper] velocity_state updated: exchangeStatus ${prevStatus} -> 0, maxSubAccounts ${prevMax} -> 50000`
    );
  }
}

function getOracleAssetMap(): Array<{ addr: string; asset?: "SOL" | "BTC" | "ETH" }> {
  const map = new Map<string, "SOL" | "BTC" | "ETH" | undefined>();
  for (const s of SpotMarkets["mainnet-beta"].slice(0, 2)) {
    map.set(s.oracle.toBase58(), s.symbol === "SOL" ? "SOL" : undefined);
  }
  const perpAssets: Array<"SOL" | "BTC" | "ETH"> = ["SOL", "BTC", "ETH"];
  for (let i = 0; i < 3; i++) {
    const p = PerpMarkets["mainnet-beta"][i];
    if (p) map.set(p.oracle.toBase58(), perpAssets[i]);
  }
  return Array.from(map.entries()).map(([addr, asset]) => ({ addr, asset }));
}

async function crankOracles(
  conn: Connection,
  oracles: Array<{ addr: string; asset?: "SOL" | "BTC" | "ETH" }>
): Promise<number> {
  const [slot, prices, infos, chainNow] = await Promise.all([
    conn.getSlot("confirmed"),
    refreshCoinGeckoPrices(),
    conn.getMultipleAccountsInfo(oracles.map((o) => new PublicKey(o.addr))),
    fetchOnChainClockSeconds(conn),
  ]);
  const nowSec = BigInt(chainNow);

  await Promise.all(
    oracles.map(async ({ addr, asset }, idx) => {
      const info = infos[idx];
      if (!info?.data || info.data.length < 32) return;
      const buf = Buffer.from(info.data);
      if (asset && prices[asset] && prices[asset] > 0) {
        buf.writeBigInt64LE(BigInt(Math.round(prices[asset] * 1e8)), 8);
      }
      buf.writeBigInt64LE(nowSec, 16);
      buf.writeBigUInt64LE(BigInt(slot + 2), 24);
      await surfnetSetAccount(addr, buf, info.owner.toBase58(), info.lamports);
    })
  );
  return slot;
}

async function ensureKeeperFunded(conn: Connection, kp: Keypair): Promise<void> {
  const bal = await conn.getBalance(kp.publicKey, "confirmed");
  if (bal < 500_000_000) {
    const sig = await conn.requestAirdrop(kp.publicKey, 2_000_000_000);
    await conn.confirmTransaction(sig, "confirmed");
  }
}

const failedOrderCooldown = new Map<string, number>();

async function fillOpenLimitOrders(conn: Connection, keeperKp: Keypair): Promise<number> {
  const authRaw = envStr("VELOCITY_KEEPER_AUTHORITIES", keeperKp.publicKey.toBase58()).trim();
  let userAccounts: Array<{ pubkey: PublicKey; account: { data: Buffer | Uint8Array } }>;

  if (authRaw === "*" || authRaw.toLowerCase() === "all") {
    userAccounts = await conn.getProgramAccounts(VELOCITY_PROGRAM_ID, {
      filters: [{ dataSize: 4496 }],
    });
  } else {
    const authKeys = authRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const pdas: PublicKey[] = [];
    for (const k of authKeys) {
      try {
        const authPk = new PublicKey(k);
        pdas.push(getUserAccountPublicKeySync(VELOCITY_PROGRAM_ID, authPk, 0));
        pdas.push(getUserAccountPublicKeySync(VELOCITY_PROGRAM_ID, authPk, 1));
      } catch {
        // ignore invalid pubkey entry
      }
    }
    if (pdas.length === 0) return 0;
    const infos = await conn.getMultipleAccountsInfo(pdas);
    userAccounts = [];
    for (let idx = 0; idx < pdas.length; idx++) {
      const info = infos[idx];
      if (info && info.data.length >= 4496) {
        userAccounts.push({ pubkey: pdas[idx], account: { data: info.data } });
      }
    }
  }
  if (userAccounts.length === 0) return 0;

  const statePda = await getVelocityStateAccountPublicKey(VELOCITY_PROGRAM_ID);
  const spot0Oracle = SpotMarkets["mainnet-beta"][0].oracle;
  const spot1Oracle = SpotMarkets["mainnet-beta"][1].oracle;
  const spot0Pda = getSpotMarketPublicKeySync(VELOCITY_PROGRAM_ID, 0);
  const spot1Pda = getSpotMarketPublicKeySync(VELOCITY_PROGRAM_ID, 1);

  let filledCount = 0;
  for (const { pubkey: userPda, account } of userAccounts) {
    const data = Buffer.from(account.data);
    const authority = new PublicKey(data.subarray(8, 40));
    const userStatsPda = getUserStatsAccountPublicKey(VELOCITY_PROGRAM_ID, authority);

    for (let i = 0; i < 32; i++) {
      const base = 1064 + i * 104;
      const status = data[base + 86]; // 1 = Open
      const orderType = data[base + 87]; // 0 = Market, 1 = Limit
      const marketType = data[base + 88]; // 1 = Perp
      if (status !== 1 || (orderType !== 0 && orderType !== 1) || marketType !== 1) continue;

      const orderId = data.readUInt32LE(base + 80);
      const cooldownKey = `${userPda.toBase58()}:${orderId}`;
      if ((failedOrderCooldown.get(cooldownKey) ?? 0) > Date.now()) continue;
      const marketIndex = data.readUInt16LE(base + 84);
      const market =
        PerpMarkets["mainnet-beta"].find((m) => m.marketIndex === marketIndex) ??
        PerpMarkets["mainnet-beta"][0];
      const perpMarketPda = getPerpMarketPublicKeySync(VELOCITY_PROGRAM_ID, marketIndex);

      const payload = Buffer.alloc(14);
      FILL_PERP_ORDER_DISC.copy(payload, 0);
      payload.writeUInt8(1, 8);
      payload.writeUInt32LE(orderId, 9);
      payload.writeUInt8(0, 13);

      const seen = new Set<string>();
      const oracles = [market.oracle, spot0Oracle, spot1Oracle]
        .filter((pk) => {
          const k = pk.toBase58();
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }));

      const tx = new Transaction();
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }));
      tx.add(
        new TransactionInstruction({
          programId: VELOCITY_PROGRAM_ID,
          keys: [
            { pubkey: statePda, isSigner: false, isWritable: false },
            { pubkey: keeperKp.publicKey, isSigner: true, isWritable: false },
            { pubkey: userPda, isSigner: false, isWritable: true },
            { pubkey: userStatsPda, isSigner: false, isWritable: true },
            { pubkey: userPda, isSigner: false, isWritable: true },
            { pubkey: userStatsPda, isSigner: false, isWritable: true },
            ...oracles,
            { pubkey: spot0Pda, isSigner: false, isWritable: false },
            { pubkey: spot1Pda, isSigner: false, isWritable: false },
            { pubkey: perpMarketPda, isSigner: false, isWritable: true },
          ],
          data: payload,
        })
      );

      try {
        await sendAndConfirmTransaction(conn, tx, [keeperKp], { commitment: "confirmed" });
        failedOrderCooldown.delete(cooldownKey);
        filledCount++;
        console.log(`[keeper] filled limit order #${orderId} for user ${userPda.toBase58().slice(0, 8)}...`);
      } catch {
        failedOrderCooldown.set(cooldownKey, Date.now() + 60_000);
      }
    }
  }
  return filledCount;
}

async function resolveExpiredVelocityMarkets(conn: Connection, keeperKp: Keypair): Promise<number> {
  const accounts = await conn
    .getProgramAccounts(TREA_HEDGE_PROGRAM_ID, {
      filters: [{ memcmp: { offset: 0, bytes: MARKET_RULE_DISC.toString("base64"), encoding: "base64" } }],
    })
    .catch(() => []);
  if (accounts.length === 0) return 0;

  const clockInfo = await conn.getAccountInfo(SYSVAR_CLOCK_PUBKEY, "confirmed");
  const nowSec =
    clockInfo?.data && clockInfo.data.length >= 40
      ? Number(Buffer.from(clockInfo.data).readBigInt64LE(32))
      : ((await conn.getBlockTime(await conn.getSlot("confirmed"))) ?? Math.floor(Date.now() / 1000));
  let resolvedCount = 0;

  for (const { pubkey: rulePda, account } of accounts) {
    const data = Buffer.from(account.data);
    if (data.length < 180) continue;

    const resolved = data[126] === 1;
    const ruleKind = data[146]; // 1 = VelocityOracle
    if (resolved || ruleKind !== 1) continue;

    const expiry = Number(data.readBigInt64LE(118));
    if (nowSec < expiry) continue;

    const marketPk = new PublicKey(data.subarray(8, 40));
    const velocityOraclePk = new PublicKey(data.subarray(148, 180));
    const [resolverAuthorityPk] = PublicKey.findProgramAddressSync(
      [Buffer.from("authority"), marketPk.toBuffer()],
      TREA_HEDGE_PROGRAM_ID
    );

    const tx = new Transaction();
    tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }));
    tx.add(
      new TransactionInstruction({
        programId: TREA_HEDGE_PROGRAM_ID,
        keys: [
          { pubkey: rulePda, isSigner: false, isWritable: true },
          { pubkey: resolverAuthorityPk, isSigner: false, isWritable: false },
          { pubkey: marketPk, isSigner: false, isWritable: true },
          { pubkey: velocityOraclePk, isSigner: false, isWritable: false },
          { pubkey: PM_AMM_PROGRAM_ID, isSigner: false, isWritable: false },
        ],
        data: RESOLVE_VELOCITY_DISC,
      })
    );

    try {
      const sig = await sendAndConfirmTransaction(conn, tx, [keeperKp], { commitment: "confirmed" });
      resolvedCount++;
      console.log(`[keeper] resolved Velocity pm-AMM market ${marketPk.toBase58()} (tx=${sig.slice(0, 12)}...)`);
    } catch (err: any) {
      console.warn(`[keeper] resolve_with_velocity_oracle skipped for ${marketPk.toBase58()}: ${err?.message ?? err}`);
    }
  }
  return resolvedCount;
}

async function resolveExpiredEventMarkets(conn: Connection, keeperKp: Keypair): Promise<number> {
  if (ZKTLS_MODE !== "mock" && ZKTLS_MODE !== "live") return 0;

  const accounts = await conn
    .getProgramAccounts(TREA_HEDGE_PROGRAM_ID, {
      filters: [{ memcmp: { offset: 0, bytes: MARKET_RULE_DISC.toString("base64"), encoding: "base64" } }],
    })
    .catch(() => []);
  if (accounts.length === 0) return 0;

  const clockInfo = await conn.getAccountInfo(SYSVAR_CLOCK_PUBKEY, "confirmed");
  const nowSec =
    clockInfo?.data && clockInfo.data.length >= 40
      ? Number(Buffer.from(clockInfo.data).readBigInt64LE(32))
      : ((await conn.getBlockTime(await conn.getSlot("confirmed"))) ?? Math.floor(Date.now() / 1000));

  let resolvedCount = 0;
  const fixturePath = path.resolve(process.cwd(), "scripts/fixtures/reclaim-proof.sample.json");

  for (const { pubkey: rulePda, account } of accounts) {
    const data = Buffer.from(account.data);
    if (data.length < 350) continue;

    const resolved = data[126] === 1;
    const ruleKind = data[146]; // 2 = EventZkTls
    if (resolved || ruleKind !== 2) continue;

    const expiry = Number(data.readBigInt64LE(118));
    if (nowSec < expiry) continue;

    const marketPk = new PublicKey(data.subarray(8, 40));
    const marketKey = marketPk.toBase58();
    if (attemptedZkTlsMarkets.has(marketKey)) continue;
    attemptedZkTlsMarkets.add(marketKey);

    const urlLen = Math.min(data[188], 128);
    const sourceUrl = data.subarray(189, 189 + urlLen).toString("utf8");
    const conditionHash = Buffer.from(data.subarray(317, 349));
    const [resolverAuthorityPk] = PublicKey.findProgramAddressSync(
      [Buffer.from("authority"), marketPk.toBuffer()],
      TREA_HEDGE_PROGRAM_ID
    );

    try {
      let proofSig = Buffer.alloc(64, 0xab);
      let proofPayload: Buffer;

      if (ZKTLS_MODE === "live") {
        const orgToken = process.env.RECLAIM_ORG_TOKEN;
        const appId = process.env.RECLAIM_APP_ID;
        const appSecret = process.env.RECLAIM_APP_SECRET;
        const client = orgToken
          ? new ReclaimClient({ orgToken })
          : appId && appSecret
            ? new ReclaimClient(appId, appSecret)
            : null;
        if (!client) {
          console.warn("[keeper] ZKTLS_MODE=live skipped: missing RECLAIM_ORG_TOKEN or RECLAIM_APP_ID/SECRET");
          continue;
        }
        const proof = await client.zkFetch(sourceUrl, { method: "GET", useTee: false });
        const onchain = transformForOnchain(proof);
        const rawSig = Buffer.from((onchain.signedClaim.signatures[0] || "").replace(/^0x/, ""), "hex");
        if (rawSig.length >= 64) proofSig = rawSig.subarray(0, 64);
        proofPayload = Buffer.from(JSON.stringify(onchain));
      } else {
        const sample = fs.existsSync(fixturePath)
          ? fs.readFileSync(fixturePath, "utf8")
          : JSON.stringify({ provider: "http", sourceUrl, mode: "mirror-mock" });
        proofPayload = Buffer.from(sample.slice(0, 512));
      }

      const ixData = Buffer.alloc(8 + 32 + 64 + 4 + proofPayload.length + 1);
      let o = 0;
      RESOLVE_ZKTLS_DISC.copy(ixData, o); o += 8;
      conditionHash.copy(ixData, o); o += 32;
      proofSig.copy(ixData, o); o += 64;
      ixData.writeUInt32LE(proofPayload.length, o); o += 4;
      proofPayload.copy(ixData, o); o += proofPayload.length;
      ixData[o] = 1; // condition_matched = true

      const tx = new Transaction();
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }));
      tx.add(
        new TransactionInstruction({
          programId: TREA_HEDGE_PROGRAM_ID,
          keys: [
            { pubkey: rulePda, isSigner: false, isWritable: true },
            { pubkey: resolverAuthorityPk, isSigner: false, isWritable: false },
            { pubkey: marketPk, isSigner: false, isWritable: true },
            { pubkey: PublicKey.default, isSigner: false, isWritable: false },
            { pubkey: PM_AMM_PROGRAM_ID, isSigner: false, isWritable: false },
          ],
          data: ixData,
        })
      );

      const sig = await sendAndConfirmTransaction(conn, tx, [keeperKp], { commitment: "confirmed" });
      resolvedCount++;
      console.log(`[keeper] resolved Event zkTLS market ${marketKey} (${ZKTLS_MODE}, tx=${sig.slice(0, 12)}...)`);
    } catch (err: any) {
      console.warn(`[keeper] resolve_with_zktls skipped for ${marketKey}: ${err?.message ?? err}`);
    }
  }

  return resolvedCount;
}

const JUPITER_PROGRAM_ID = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const MAINNET_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MAINNET_USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

/** Surfpool must run as a copy-on-read mainnet fork so Jupiter, the USDC/USDT pools, Velocity and pm-AMM are real. */
async function assertMainnetFork(conn: Connection): Promise<void> {
  const required: Array<[string, string]> = [
    ["Jupiter", JUPITER_PROGRAM_ID],
    ["USDC mint", MAINNET_USDC_MINT],
    ["USDT mint", MAINNET_USDT_MINT],
    ["Velocity", VELOCITY_PROGRAM_ID.toBase58()],
    ["pm-AMM", PM_AMM_PROGRAM_ID.toBase58()],
  ];
  const missing: string[] = [];
  for (const [label, pk] of required) {
    const info = await conn.getAccountInfo(new PublicKey(pk), "confirmed").catch(() => null);
    if (!info) missing.push(label);
  }
  if (missing.length > 0) {
    throw new Error(
      `Surfpool is not a mainnet fork (missing: ${missing.join(", ")}). Restart with: surfpool start --rpc-url https://api.mainnet-beta.solana.com (or --network mainnet).`
    );
  }
}

async function seedStablecoins(owner: string, usdc: number, usdt: number): Promise<void> {
  const mints: Array<[string, number]> = [
    [MAINNET_USDC_MINT, usdc],
    [MAINNET_USDT_MINT, usdt],
  ];
  for (const [mint, uiAmount] of mints) {
    if (!(uiAmount >= 0)) continue;
    const res = await fetch(RPC_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "surfnet_setTokenAccount",
        params: [owner, mint, { amount: Math.round(uiAmount * 1_000_000), state: "initialized" }],
      }),
    });
    const json = (await res.json()) as { error?: unknown };
    if (json.error) throw new Error(`surfnet_setTokenAccount(${mint}) failed: ${JSON.stringify(json.error)}`);
  }
}

function formatUtcSlotTime(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} UTC`;
}

function makeKeeperWallet(kp: Keypair): Wallet {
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

async function ensureRolling5mMarkets(
  conn: Connection,
  keeperKp: Keypair,
  assets: VelocityRuleAsset[] = ["SOL", "BTC"],
  lookaheadSlots = 3
): Promise<number> {
  const rulesMap = await fetchMarketRulesMap(conn).catch(() => new Map());
  const nowSec = await fetchOnChainClockSeconds(conn);
  const slotWindowSecs = 300;
  // pm_amm requires a minimum market duration (>= 300s); align lookahead slots at least 5m ahead
  const firstBoundary = Math.ceil((nowSec + slotWindowSecs) / slotWindowSecs) * slotWindowSecs;
  const targetExpiries = Array.from(
    { length: lookaheadSlots },
    (_, idx) => firstBoundary + idx * slotWindowSecs
  );

  const usdcMint = new PublicKey(MAINNET_USDC_MINT);
  const provider = new AnchorProvider(conn, makeKeeperWallet(keeperKp), { commitment: "confirmed" });
  const pmClient = PmAmmClient.fromProvider(provider, PM_AMM_PROGRAM_ID, usdcMint, { commitment: "confirmed" });

  const allRules = Array.from(rulesMap.values());
  let created = 0;

  for (const asset of assets) {
    for (const targetExpiry of targetExpiries) {
      const existing = allRules.find(
        (r) =>
          r.ruleKind === 1 &&
          r.asset === asset &&
          !r.resolved &&
          Math.abs(r.expiry - targetExpiry) < 60
      );
      if (existing) {
        const mktPk = new PublicKey(existing.market);
        const mkt = await pmClient.accounts.market.fetchNullable(mktPk).catch(() => null);
        if (mkt && Number(mkt.reserveYes?.toString?.() ?? mkt.reserveYes ?? 0) === 0) {
          await seedStablecoins(keeperKp.publicKey.toBase58(), 1000, 0).catch(() => {});
          await pmClient.send.depositLiquidity(mktPk, 200);
          console.log(`[keeper] seeded initial 200 USDC liquidity for ${asset} (${existing.market})`);
        }
        continue;
      }

      const spot = cachedPrices[asset] || (asset === "BTC" ? 95000 : asset === "ETH" ? 3400 : 150);
      await seedStablecoins(keeperKp.publicKey.toBase58(), 1000, 0).catch(() => {});
      const targetRounded = spot >= 1000 ? Math.round(spot) : Number(spot.toFixed(2));
      const built = await buildCreateVelocityMarketTx({
        connection: conn,
        payer: keeperKp.publicKey,
        collateralMint: usdcMint,
        marketId: randomU48(),
        expiry: targetExpiry,
        name: `${asset} 5m >= $${targetRounded} (${formatUtcSlotTime(targetExpiry)})`.slice(0, 64),
        initialPriceBps: 5000,
        asset,
        targetPriceUsd: targetRounded,
        isGreaterOrEqual: true,
        initialLiquidityUsdc: 200,
      });
      const sig = await sendAndConfirmTransaction(conn, built.tx, [keeperKp], { commitment: "confirmed" });
      await pmClient.send.depositLiquidity(built.marketPda, 200);
      console.log(
        `[keeper] created + seeded 5m slot for ${asset} (${formatUtcSlotTime(targetExpiry)}, ${built.marketPda.toBase58()}): ${sig}`
      );
      created++;
    }
  }
  return created;
}

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const once = process.argv.includes("--once");
  const conn = new Connection(RPC_URL, "confirmed");
  const keeperKp = Keypair.generate();
  const oracles = getOracleAssetMap();

  await assertMainnetFork(conn);
  const seedOwner = argValue("--seed");
  if (seedOwner) {
    await seedStablecoins(seedOwner, Number(argValue("--usdc") ?? 0), Number(argValue("--usdt") ?? 0));
    console.log(`[keeper] seeded ${seedOwner} with ${argValue("--usdc") ?? 0} USDC / ${argValue("--usdt") ?? 0} USDT`);
  }

  await ensureKeeperFunded(conn, keeperKp);
  await unpauseAndRaiseCap(conn);
  const slot = await crankOracles(conn, oracles);
  const rolling5mEnabled =
    !process.argv.includes("--no-rolling-5m") && envStr("ENABLE_ROLLING_5M", "1") !== "0";
  const filled = await fillOpenLimitOrders(conn, keeperKp);
  const resolved = await resolveExpiredVelocityMarkets(conn, keeperKp);
  const resolvedEvents = await resolveExpiredEventMarkets(conn, keeperKp);
  const rolled5m = rolling5mEnabled
    ? await ensureRolling5mMarkets(conn, keeperKp).catch((err) => {
        console.warn("[keeper] ensureRolling5mMarkets error:", err?.message ?? err);
        return 0;
      })
    : 0;
  console.log(
    `[keeper] cranked ${oracles.length} Velocity oracles at slot ${slot} (CG prices: ${JSON.stringify(cachedPrices)}), filled=${filled}, resolved=${resolved}, resolvedEvents=${resolvedEvents}, rolled5m=${rolled5m} (ZKTLS_MODE=${ZKTLS_MODE})`
  );

  if (once) return;

  let lastFillMs = Date.now();
  let lastResolveMs = Date.now();
  let isCranking = false;
  setInterval(async () => {
    if (isCranking) return;
    isCranking = true;
    try {
      const s = await crankOracles(conn, oracles);
      if (Date.now() - lastFillMs >= 3_000) {
        lastFillMs = Date.now();
        await fillOpenLimitOrders(conn, keeperKp).catch(() => 0);
      }
      if (Date.now() - lastResolveMs >= MARKET_RULE_POLL_MS) {
        lastResolveMs = Date.now();
        await resolveExpiredVelocityMarkets(conn, keeperKp).catch(() => 0);
        await resolveExpiredEventMarkets(conn, keeperKp).catch(() => 0);
        if (rolling5mEnabled) {
          await ensureRolling5mMarkets(conn, keeperKp).catch((err) => {
            console.warn("[keeper] ensureRolling5mMarkets error:", err?.message ?? err);
            return 0;
          });
        }
      }
      console.log(`[keeper] cranked at slot ${s}`);
    } catch (err) {
      console.error("[keeper] crank error:", err);
    } finally {
      isCranking = false;
    }
  }, CRANK_INTERVAL_MS);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
