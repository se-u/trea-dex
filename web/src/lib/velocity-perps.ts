import { ComputeBudgetProgram, Connection, PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY, Transaction, TransactionInstruction } from "@solana/web3.js";
import {
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { PYTH_FEEDS, SOLANA_RPC_URL, VELOCITY_PROGRAM_ID } from "../config";
import type { OrderHistoryItem } from "../components/trade/PerpOrderHistoryCard";

function getVelocityEnv(): "mainnet-beta" {
  return "mainnet-beta";
}

export type SupportedPerpAsset = keyof typeof PYTH_FEEDS;

export interface DriftHedgeQuote {
  asset: SupportedPerpAsset;
  side: "long" | "short";
  entryPriceUsd: number;
  leverage: number;
  collateralUsdc: number;
  notionalUsd: number;
  estimatedLiquidationPriceUsd: number;
  recommendedStrikeUsd: number;
  recommendedOutcome: "yes" | "no";
}

// Velocity Exchange Program ID (same on Mainnet-Beta and Devnet)
const DRIFT_PROGRAM_ID = new PublicKey(VELOCITY_PROGRAM_ID);

// Exact Anchor discriminators from Drift v2 / Velocity Exchange
const INIT_USER_STATS_DISC = Buffer.from([254, 243, 72, 98, 251, 130, 168, 213]);
const INIT_USER_DISC = Buffer.from([111, 17, 185, 250, 60, 122, 38, 254]);
const DEPOSIT_DISC = Buffer.from([242, 35, 198, 137, 82, 225, 242, 182]);
const WITHDRAW_DISC = Buffer.from([183, 18, 70, 156, 148, 109, 161, 34]);
const PLACE_PERP_ORDER_DISC = Buffer.from([69, 161, 93, 202, 120, 126, 76, 185]);

const VELOCITY_PYTH_LAZER_ORACLES: Partial<Record<SupportedPerpAsset, PublicKey>> = {
  SOL: new PublicKey("2k3UHX6ehRFzx5fTVvbL6FwXhMjkucjJDL9MuVKLo8TV"),
  BTC: new PublicKey("J7Fp8iTKuKdCM7PnzqHXTdTo5Jr7ykAmiDyvpz58GJGZ"),
  ETH: new PublicKey("6wQ5RiQ7usJ3TqYZSiuAPZHrVCeSWNrvace84khDKEmH"),
};

function deriveVelocityUserPda(programId: PublicKey, authority: PublicKey, subAccountId = 0): PublicKey {
  const subIdBuf = Buffer.alloc(2);
  subIdBuf.writeUInt16LE(subAccountId, 0);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("user"), authority.toBuffer(), subIdBuf],
    programId
  )[0];
}
const PLACE_AND_TAKE_PERP_ORDER_DISC = Buffer.from([213, 51, 1, 187, 108, 220, 230, 224]);
const CANCEL_ORDER_DISC = Buffer.from([95, 129, 237, 240, 8, 49, 223, 132]);
const FILL_PERP_ORDER_DISC = Buffer.from([13, 188, 248, 103, 134, 217, 106, 240]);

export type MarginMode = "Cross" | "Isolated";

export function resolveVelocitySubAccountId(
  _marketIndex: number,
  marginMode: MarginMode = "Cross"
): number {
  return marginMode === "Isolated" ? 1 : 0;
}

export interface ActivePerpItem {
  kind: "position" | "order";
  asset: SupportedPerpAsset;
  marketIndex: number;
  subAccountId?: number;
  marginMode?: MarginMode;
  side: "long" | "short";
  baseAssetAmount: bigint;
  sizeUnits: number;
  orderId?: number;
  entryNotionalUsd?: number;
  limitPriceUsd?: number;
  triggerPriceUsd?: number;
  orderType?: "market" | "limit" | "trigger_market" | "trigger_limit" | "oracle";
  reduceOnly?: boolean;
}

export function computeDriftHedgeQuote(params: {
  asset: SupportedPerpAsset;
  side: "long" | "short";
  entryPriceUsd: number;
  leverage: number;
  collateralUsdc: number;
}): DriftHedgeQuote {
  const { asset, side, entryPriceUsd, leverage, collateralUsdc } = params;
  const lev = Math.max(1, Math.min(20, leverage));
  const notionalUsd = collateralUsdc * lev;
  const maintenanceRatio = 0.03125;

  const estimatedLiquidationPriceUsd =
    side === "long"
      ? entryPriceUsd * Math.max(0.01, 1 - 1 / lev + maintenanceRatio)
      : entryPriceUsd * (1 + 1 / lev - maintenanceRatio);

  const recommendedStrikeUsd =
    side === "long"
      ? Math.round(estimatedLiquidationPriceUsd * 1.02 * 100) / 100
      : Math.round(estimatedLiquidationPriceUsd * 0.98 * 100) / 100;

  return {
    asset,
    side,
    entryPriceUsd,
    leverage: lev,
    collateralUsdc,
    notionalUsd,
    estimatedLiquidationPriceUsd: Math.round(estimatedLiquidationPriceUsd * 100) / 100,
    recommendedStrikeUsd,
    recommendedOutcome: side === "long" ? "no" : "yes",
  };
}

export function getVelocityPerpMarketIndex(asset: SupportedPerpAsset): number {
  return PYTH_FEEDS[asset].driftMarketIndex;
}

/**
 * Pure 43-byte Borsh encoder for Velocity `place_and_take_perp_order(OrderParams, Option<u32>)` (MARKET order).
 * Uses `optionalParams = None` so Devnet orders do not revert when Velocity's Devnet MM oracle is stale.
 */
export function encodePlaceAndTakeMarketPerpOrder(params: {
  direction: "long" | "short";
  baseAssetAmount: bigint;
  marketIndex: number;
  reduceOnly?: boolean;
}): Buffer {
  const inner = encodePlaceMarketPerpOrder(params);
  const buf = Buffer.alloc(43);
  PLACE_AND_TAKE_PERP_ORDER_DISC.copy(buf, 0);
  inner.subarray(8).copy(buf, 8);
  buf[42] = 0; // optionalParams: None
  return buf;
}

/**
 * Pure 42-byte Borsh encoder for Velocity `place_perp_order(OrderParams)` (MARKET or LIMIT).
 * Matches `vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P` without needing AnchorProvider.
 */
export function encodePlacePerpOrder(params: {
  orderType: "market" | "limit";
  direction: "long" | "short";
  baseAssetAmount: bigint;
  price?: bigint;
  marketIndex: number;
  reduceOnly?: boolean;
  postOnly?: 0 | 1 | 2 | 3;
}): Buffer {
  const price = params.price ?? 0n;
  if (params.orderType === "limit" && price <= 0n) {
    throw new Error("Limit perp order requires a positive price.");
  }

  const buf = Buffer.alloc(42);
  let o = 0;
  PLACE_PERP_ORDER_DISC.copy(buf, o); o += 8;
  buf[o++] = params.orderType === "limit" ? 1 : 0; // orderType: Market = 0, Limit = 1
  buf[o++] = 1; // marketType: Perp = 1 (Spot = 0)
  buf[o++] = params.direction === "long" ? 0 : 1; // direction: Long = 0, Short = 1
  buf[o++] = 0; // userOrderId: 0
  buf.writeBigUInt64LE(params.baseAssetAmount, o); o += 8; // baseAssetAmount (u64)
  buf.writeBigUInt64LE(price, o); o += 8; // price (u64, 1e6 precision)
  buf.writeUInt16LE(params.marketIndex, o); o += 2; // marketIndex (u16)
  buf[o++] = params.reduceOnly ? 1 : 0; // reduceOnly
  buf[o++] = params.postOnly ?? 0; // postOnly: None = 0
  return buf;
}

export function encodePlaceMarketPerpOrder(params: {
  direction: "long" | "short";
  baseAssetAmount: bigint;
  marketIndex: number;
  reduceOnly?: boolean;
}): Buffer {
  return encodePlacePerpOrder({ ...params, orderType: "market", price: 0n });
}

export function encodePlaceLimitPerpOrder(params: {
  direction: "long" | "short";
  baseAssetAmount: bigint;
  price: bigint;
  marketIndex: number;
  reduceOnly?: boolean;
  postOnly?: 0 | 1 | 2 | 3;
}): Buffer {
  return encodePlacePerpOrder({ ...params, orderType: "limit" });
}

export function encodeCancelPerpOrder(orderId: number): Buffer {
  const buf = Buffer.alloc(13);
  CANCEL_ORDER_DISC.copy(buf, 0);
  buf[8] = 1; // Some
  buf.writeUInt32LE(orderId, 9);
  return buf;
}

export function encodeFillPerpOrder(orderId: number): Buffer {
  const buf = Buffer.alloc(14);
  FILL_PERP_ORDER_DISC.copy(buf, 0);
  buf[8] = 1; // order_id: Some(u32)
  buf.writeUInt32LE(orderId, 9);
  buf[13] = 0; // _maker_order_id: None (fill against vAMM)
  return buf;
}

function marketIndexToAsset(marketIndex: number): SupportedPerpAsset {
  for (const [key, cfg] of Object.entries(PYTH_FEEDS)) {
    if (cfg.driftMarketIndex === marketIndex) return key as SupportedPerpAsset;
  }
  return "SOL";
}

/**
 * Pure zero-copy decoder for Velocity `User` perpPositions[8] (offset 424, stride 80)
 * and open perp orders[32] (offset 1064, stride 104).
 */
export function decodeVelocityUserPerps(data: Buffer, subAccountId = 0): ActivePerpItem[] {
  const items: ActivePerpItem[] = [];
  if (data.length < 1064 + 32 * 104) return items;
  const marginMode: MarginMode = subAccountId === 0 ? "Cross" : "Isolated";

  const PERP_POS_OFFSET = 424;
  const PERP_POS_STRIDE = 80;
  for (let i = 0; i < 8; i++) {
    const base = PERP_POS_OFFSET + i * PERP_POS_STRIDE;
    const baseAssetAmount = data.readBigInt64LE(base + 8);
    if (baseAssetAmount !== 0n) {
      const quoteEntryAmount = data.readBigInt64LE(base + 32);
      const marketIndex = data.readUInt16LE(base + 76);
      const absBase = baseAssetAmount < 0n ? -baseAssetAmount : baseAssetAmount;
      const absQuote = quoteEntryAmount < 0n ? -quoteEntryAmount : quoteEntryAmount;
      items.push({
        kind: "position",
        asset: marketIndexToAsset(marketIndex),
        marketIndex,
        subAccountId,
        marginMode,
        side: baseAssetAmount > 0n ? "long" : "short",
        baseAssetAmount: absBase,
        sizeUnits: Number(absBase) / 1e9,
        entryNotionalUsd: Number(absQuote) / 1e6,
      });
    }
  }

  const ORDERS_OFFSET = 1064;
  const ORDER_STRIDE = 104;
  for (let i = 0; i < 32; i++) {
    const base = ORDERS_OFFSET + i * ORDER_STRIDE;
    const status = data[base + 86]; // 1 = Open
    const marketType = data[base + 88]; // 1 = Perp
    if (status === 1 && marketType === 1) {
      const baseAssetAmount = data.readBigUInt64LE(base + 16);
      if (baseAssetAmount === 0n) continue;
      const priceRaw = data.readBigUInt64LE(base + 8);
      const triggerPriceRaw = data.readBigUInt64LE(base + 40);
      const orderId = data.readUInt32LE(base + 80);
      const marketIndex = data.readUInt16LE(base + 84);
      const orderTypeByte = data[base + 87];
      const direction = data[base + 91];
      const reduceOnly = data[base + 93] === 1;
      const orderTypeMap: Record<number, ActivePerpItem["orderType"]> = {
        0: "market",
        1: "limit",
        2: "trigger_market",
        3: "trigger_limit",
        4: "oracle",
      };
      items.push({
        kind: "order",
        asset: marketIndexToAsset(marketIndex),
        marketIndex,
        subAccountId,
        marginMode,
        side: direction === 0 ? "long" : "short",
        baseAssetAmount,
        sizeUnits: Number(baseAssetAmount) / 1e9,
        orderId,
        limitPriceUsd: priceRaw > 0n ? Number(priceRaw) / 1e6 : undefined,
        triggerPriceUsd: triggerPriceRaw > 0n ? Number(triggerPriceRaw) / 1e6 : undefined,
        orderType: orderTypeMap[orderTypeByte],
        reduceOnly,
      });
    }
  }

  return items;
}

export async function fetchVelocityOrderHistory(
  connection: Connection,
  walletPubkey: PublicKey
): Promise<OrderHistoryItem[]> {
  const userPda = deriveVelocityUserPda(DRIFT_PROGRAM_ID, walletPubkey, 0);
  const info = await connection.getAccountInfo(userPda);
  if (!info?.data) return [];

  const data = Buffer.from(info.data);
  if (data.length < 4400) return [];

  const history: OrderHistoryItem[] = [];
  const ORDERS_OFFSET = 1064;
  const ORDER_STRIDE = 104;
  for (let i = 0; i < 32; i++) {
    const base = ORDERS_OFFSET + i * ORDER_STRIDE;
    const status = data[base + 86]; // 2 = Filled, 3 = Canceled
    const marketType = data[base + 88]; // 1 = Perp
    if ((status === 2 || status === 3) && marketType === 1) {
      const orderId = data.readUInt32LE(base + 80);
      if (orderId === 0) continue;
      const baseAssetAmount = data.readBigUInt64LE(base + 16);
      const baseFilled = data.readBigUInt64LE(base + 24);
      const quoteFilled = data.readBigUInt64LE(base + 32);
      const priceRaw = data.readBigUInt64LE(base + 8);
      const marketIndex = data.readUInt16LE(base + 84);
      const orderTypeByte = data[base + 87];
      const direction = data[base + 91];
      const reduceOnly = data[base + 92] === 1;
      const totalUnits = Number(baseAssetAmount) / 1e9;
      const filledUnits = Number(baseFilled) / 1e9;
      const avgPrice =
        filledUnits > 0 && quoteFilled > 0n
          ? Number(quoteFilled) / 1e6 / filledUnits
          : null;
      const limitPrice = priceRaw > 0n ? Number(priceRaw) / 1e6 : null;

      history.push({
        id: `vel-${marketIndex}-${orderId}`,
        asset: marketIndexToAsset(marketIndex),
        side: direction === 0 ? "long" : "short",
        orderType: orderTypeByte === 1 ? "Limit" : "Market",
        filledAmount: filledUnits,
        totalAmount: totalUnits,
        avgPrice,
        limitPrice,
        reduceOnly,
        status: status === 2 ? "Filled" : "Cancelled",
        timestamp: "On-chain",
      });
    }
  }
  return history;
}

export async function fetchVelocityUserPerps(
  connection: Connection,
  walletPubkey: PublicKey,
  subAccountIds: number[] = [0, 1]
): Promise<ActivePerpItem[]> {
  const programId = DRIFT_PROGRAM_ID;
  const userPdas = subAccountIds.map((subId) => deriveVelocityUserPda(programId, walletPubkey, subId));
  const infos = await connection.getMultipleAccountsInfo(userPdas);
  const out: ActivePerpItem[] = [];
  for (let i = 0; i < infos.length; i++) {
    const info = infos[i];
    if (!info?.data) continue;
    out.push(...decodeVelocityUserPerps(Buffer.from(info.data), subAccountIds[i]));
  }
  return out;
}

/**
 * Reads deposited USDT margin (SpotMarket 0) across Velocity Cross (0) & Isolated (1) subaccounts.
 */
export function decodeVelocityUserUsdt(data: Buffer): number {
  if (data.length < 424) return 0;
  let totalUsdt = 0;
  for (let i = 0; i < 8; i++) {
    const base = 104 + i * 40;
    const scaledBalance = data.readBigUInt64LE(base);
    const marketIndex = data.readUInt16LE(base + 32);
    const balanceType = data[base + 34]; // 0 = Deposit, 1 = Borrow
    if (scaledBalance > 0n && marketIndex === 0) {
      const ui = Number(scaledBalance) / 1e9;
      totalUsdt += balanceType === 1 ? -ui : ui;
    }
  }
  return Math.max(0, totalUsdt);
}

export async function fetchVelocityDepositedUsdt(
  connection: Connection,
  walletPubkey: PublicKey,
  subAccountIds: number[] = [0, 1]
): Promise<number> {
  const userPdas = subAccountIds.map((subId) =>
    deriveVelocityUserPda(DRIFT_PROGRAM_ID, walletPubkey, subId)
  );
  const infos = await connection.getMultipleAccountsInfo(userPdas);
  let totalUsdt = 0;
  for (const info of infos) {
    if (!info?.data) continue;
    totalUsdt += decodeVelocityUserUsdt(Buffer.from(info.data));
  }
  return Math.max(0, totalUsdt);
}

function buildPerpRemainingAccounts(params: {
  marketOracle: PublicKey;
  spot0Oracle: PublicKey;
  solSpotOracle: PublicKey;
  spot0Pda: PublicKey;
  solSpotPda: PublicKey;
  perpMarketPda: PublicKey;
  extraPerpMarkets?: Array<{ oracle: PublicKey; perpMarketPda: PublicKey }>;
}) {
  const seen = new Set<string>();
  const extraOracles = (params.extraPerpMarkets ?? []).map((e) => e.oracle);
  const oracles = [params.marketOracle, params.spot0Oracle, params.solSpotOracle, ...extraOracles]
    .filter((pk) => {
      const k = pk.toBase58();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }));

  const extraMarketAccounts = (params.extraPerpMarkets ?? []).map((e) => ({
    pubkey: e.perpMarketPda,
    isSigner: false,
    isWritable: false,
  }));

  return [
    ...oracles,
    { pubkey: params.spot0Pda, isSigner: false, isWritable: false },
    { pubkey: params.solSpotPda, isSigner: false, isWritable: false },
    { pubkey: params.perpMarketPda, isSigner: false, isWritable: true },
    ...extraMarketAccounts,
  ];
}

export async function buildCloseVelocityPerpTx(params: {
  connection: Connection;
  walletPubkey: PublicKey;
  item: ActivePerpItem;
}): Promise<{ tx: Transaction }> {
  const {
    PerpMarkets,
    SpotMarkets,
    getVelocityStateAccountPublicKey,
    getUserAccountPublicKeySync,
    getUserStatsAccountPublicKey,
    getPerpMarketPublicKeySync,
    getSpotMarketPublicKeySync,
    initialize,
  } = await import("@velocity-exchange/sdk");

  const programId = DRIFT_PROGRAM_ID;
  const velEnv = getVelocityEnv();
  const market =
    PerpMarkets[velEnv].find((m) => m.marketIndex === params.item.marketIndex) ?? PerpMarkets[velEnv][0];
  const spot0Oracle = SpotMarkets[velEnv][0].oracle;
  const solSpotOracle = SpotMarkets[velEnv][1].oracle;

  const subAccountId = params.item.subAccountId ?? 0;
  const statePda = await getVelocityStateAccountPublicKey(programId);
  const userPda = getUserAccountPublicKeySync(programId, params.walletPubkey, subAccountId);
  const perpMarketPda = getPerpMarketPublicKeySync(programId, params.item.marketIndex);
  const spot0Pda = getSpotMarketPublicKeySync(programId, 0);
  const solSpotPda = getSpotMarketPublicKeySync(programId, 1);

  const extraPerpMarkets: Array<{ oracle: PublicKey; perpMarketPda: PublicKey }> = [];
  for (const m of PerpMarkets[velEnv].slice(0, 3)) {
    if (m.marketIndex === params.item.marketIndex) continue;
    extraPerpMarkets.push({
      oracle: m.oracle,
      perpMarketPda: getPerpMarketPublicKeySync(programId, m.marketIndex),
    });
  }

  const isOrderCancel = params.item.kind === "order" && params.item.orderId !== undefined;
  const userStatsPda = getUserStatsAccountPublicKey(programId, params.walletPubkey);
  const data = isOrderCancel
    ? encodeCancelPerpOrder(params.item.orderId!)
    : encodePlaceAndTakeMarketPerpOrder({
        direction: params.item.side === "long" ? "short" : "long",
        baseAssetAmount: params.item.baseAssetAmount,
        marketIndex: params.item.marketIndex,
        reduceOnly: true,
      });

  const fixedKeys = isOrderCancel
    ? [
        { pubkey: statePda, isSigner: false, isWritable: false },
        { pubkey: userPda, isSigner: false, isWritable: true },
        { pubkey: params.walletPubkey, isSigner: true, isWritable: false },
      ]
    : [
        { pubkey: statePda, isSigner: false, isWritable: false },
        { pubkey: userPda, isSigner: false, isWritable: true },
        { pubkey: userStatsPda, isSigner: false, isWritable: true },
        { pubkey: params.walletPubkey, isSigner: true, isWritable: false },
      ];

  const tx = new Transaction();
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }));
  tx.add(
    new TransactionInstruction({
      programId,
      keys: [
        ...fixedKeys,
        ...buildPerpRemainingAccounts({
          marketOracle: market.oracle,
          spot0Oracle,
          solSpotOracle,
          spot0Pda,
          solSpotPda,
          perpMarketPda,
          extraPerpMarkets,
        }),
      ],
      data,
    })
  );

  tx.feePayer = params.walletPubkey;
  const { blockhash } = await params.connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  return { tx };
}

export async function buildFillVelocityPerpOrderTx(params: {
  connection: Connection;
  walletPubkey: PublicKey;
  item: ActivePerpItem;
}): Promise<{ tx: Transaction }> {
  if (params.item.orderId === undefined) {
    throw new Error("Order ID is required to fill an open order.");
  }

  const {
    PerpMarkets,
    SpotMarkets,
    getVelocityStateAccountPublicKey,
    getUserAccountPublicKeySync,
    getUserStatsAccountPublicKey,
    getPerpMarketPublicKeySync,
    getSpotMarketPublicKeySync,
    initialize,
  } = await import("@velocity-exchange/sdk");

  const programId = DRIFT_PROGRAM_ID;
  const velEnv = getVelocityEnv();
  const market =
    PerpMarkets[velEnv].find((m) => m.marketIndex === params.item.marketIndex) ?? PerpMarkets[velEnv][0];
  const spot0Oracle = SpotMarkets[velEnv][0].oracle;
  const solSpotOracle = SpotMarkets[velEnv][1].oracle;

  const subAccountId = params.item.subAccountId ?? 0;
  const statePda = await getVelocityStateAccountPublicKey(programId);
  const userPda = getUserAccountPublicKeySync(programId, params.walletPubkey, subAccountId);
  const userStatsPda = getUserStatsAccountPublicKey(programId, params.walletPubkey);
  const perpMarketPda = getPerpMarketPublicKeySync(programId, params.item.marketIndex);
  const spot0Pda = getSpotMarketPublicKeySync(programId, 0);
  const solSpotPda = getSpotMarketPublicKeySync(programId, 1);

  const extraPerpMarkets: Array<{ oracle: PublicKey; perpMarketPda: PublicKey }> = [];
  for (const m of PerpMarkets[velEnv].slice(0, 3)) {
    if (m.marketIndex === params.item.marketIndex) continue;
    extraPerpMarkets.push({
      oracle: m.oracle,
      perpMarketPda: getPerpMarketPublicKeySync(programId, m.marketIndex),
    });
  }

  const tx = new Transaction();
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }));
  tx.add(
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: statePda, isSigner: false, isWritable: false },
        { pubkey: params.walletPubkey, isSigner: true, isWritable: false },
        { pubkey: userPda, isSigner: false, isWritable: true },
        { pubkey: userStatsPda, isSigner: false, isWritable: true },
        { pubkey: userPda, isSigner: false, isWritable: true },
        { pubkey: userStatsPda, isSigner: false, isWritable: true },
        ...buildPerpRemainingAccounts({
          marketOracle: market.oracle,
          spot0Oracle,
          solSpotOracle,
          spot0Pda,
          solSpotPda,
          perpMarketPda,
          extraPerpMarkets,
        }),
      ],
      data: encodeFillPerpOrder(params.item.orderId),
    })
  );

  tx.feePayer = params.walletPubkey;
  const { blockhash } = await params.connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  return { tx };
}

/**
 * Builds an unsigned Velocity Exchange Devnet market perp order transaction using pure PDA + Borsh builders.
 */
export async function buildOpenDriftPerpTx(params: {
  connection: Connection;
  walletPubkey: PublicKey;
  asset: SupportedPerpAsset;
  side: "long" | "short";
  notionalUsd: number;
  entryPriceUsd: number;
  collateralUsdc?: number;
  solPriceUsd?: number;
  marginMode?: MarginMode;
  subAccountId?: number;
  orderType?: "market" | "limit";
  limitPriceUsd?: number;
  reduceOnly?: boolean;
  postOnly?: 0 | 1 | 2 | 3;
  usdtAtaBalanceRawOverride?: bigint;
}): Promise<{ tx: Transaction; marketIndex: number; subAccountId: number; baseAssetAmount: string }> {
  const {
    PerpMarkets,
    SpotMarkets,
    getVelocityStateAccountPublicKey,
    getUserAccountPublicKeySync,
    getUserStatsAccountPublicKey,
    getPerpMarketPublicKeySync,
    getSpotMarketPublicKeySync,
    initialize,
  } = await import("@velocity-exchange/sdk");

  const velEnv = getVelocityEnv();
  initialize({ env: velEnv });
  const programId = DRIFT_PROGRAM_ID;

  const symbol = `${params.asset}-PERP`;
  const market = PerpMarkets[velEnv].find((m) => m.symbol === symbol) ?? PerpMarkets[velEnv][0];
  const marketIndex = market.marketIndex;
  const spot0Oracle = SpotMarkets[velEnv][0].oracle;
  const solSpotOracle = SpotMarkets[velEnv][1].oracle;

  const subAccountId =
    params.subAccountId ?? resolveVelocitySubAccountId(marketIndex, params.marginMode ?? "Cross");
  const statePda = await getVelocityStateAccountPublicKey(programId);
  const userPda = getUserAccountPublicKeySync(programId, params.walletPubkey, subAccountId);
  const userStatsPda = getUserStatsAccountPublicKey(programId, params.walletPubkey);
  const perpMarketPda = getPerpMarketPublicKeySync(programId, marketIndex);
  const spot0 = SpotMarkets[velEnv][0];
  const spot0Pda = getSpotMarketPublicKeySync(programId, 0);
  const solSpotPda = getSpotMarketPublicKeySync(programId, 1);
  const [spot0VaultPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("spot_market_vault"), Buffer.from([0, 0])],
    programId
  );

  const tx = new Transaction();
  const usdtAta = getAssociatedTokenAddressSync(spot0.mint, params.walletPubkey);
  const [userInfo, usdtBalRes] = await Promise.all([
    params.connection.getAccountInfo(userPda),
    typeof params.connection.getTokenAccountBalance === "function"
      ? params.connection.getTokenAccountBalance(usdtAta, "confirmed").catch(() => null)
      : Promise.resolve(null),
  ]);

  // Deposit USDT into Velocity Spot 0, reusing existing Velocity margin first
  const requiredCollateralUsd = Math.max(params.collateralUsdc ?? 0, params.notionalUsd * 0.2);
  const desiredUsdtRaw = BigInt(Math.max(5_000_000, Math.round(requiredCollateralUsd * 1.15 * 1_000_000)));
  const existingVelRaw = userInfo?.data
    ? BigInt(Math.round(decodeVelocityUserUsdt(Buffer.from(userInfo.data)) * 1_000_000))
    : 0n;
  const shortfallRaw = desiredUsdtRaw > existingVelRaw ? desiredUsdtRaw - existingVelRaw : 0n;
  const availUsdtRaw =
    params.usdtAtaBalanceRawOverride !== undefined
      ? params.usdtAtaBalanceRawOverride
      : usdtBalRes?.value?.amount
        ? BigInt(usdtBalRes.value.amount)
        : shortfallRaw;
  const depositUsdtRaw = availUsdtRaw < shortfallRaw ? availUsdtRaw : shortfallRaw;

  if (!userInfo && depositUsdtRaw <= 0n) {
    throw new Error("Insufficient USDT in Trading Account. Deposit USDT first.");
  }

  if (!userInfo) {
    const userStatsInfo = await params.connection.getAccountInfo(userStatsPda);
    if (!userStatsInfo) {
      tx.add(
        new TransactionInstruction({
          programId,
          keys: [
            { pubkey: userStatsPda, isSigner: false, isWritable: true },
            { pubkey: statePda, isSigner: false, isWritable: true },
            { pubkey: params.walletPubkey, isSigner: false, isWritable: false },
            { pubkey: params.walletPubkey, isSigner: true, isWritable: true },
            { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
            { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
          ],
          data: INIT_USER_STATS_DISC,
        })
      );
    }

    if (subAccountId === 1) {
      const sub0Pda = getUserAccountPublicKeySync(programId, params.walletPubkey, 0);
      const sub0Info = await params.connection.getAccountInfo(sub0Pda);
      if (!sub0Info) {
        const init0Data = Buffer.alloc(8 + 2 + 32);
        INIT_USER_DISC.copy(init0Data, 0);
        init0Data.writeUInt16LE(0, 8);
        Buffer.from("Main Account".padEnd(32, " ").slice(0, 32)).copy(init0Data, 10);
        tx.add(
          new TransactionInstruction({
            programId,
            keys: [
              { pubkey: sub0Pda, isSigner: false, isWritable: true },
              { pubkey: userStatsPda, isSigner: false, isWritable: true },
              { pubkey: statePda, isSigner: false, isWritable: true },
              { pubkey: params.walletPubkey, isSigner: false, isWritable: false },
              { pubkey: params.walletPubkey, isSigner: true, isWritable: true },
              { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
              { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
            ],
            data: init0Data,
          })
        );
      }
    }

    const initUserData = Buffer.alloc(8 + 2 + 32);
    INIT_USER_DISC.copy(initUserData, 0);
    initUserData.writeUInt16LE(subAccountId, 8);
    const accLabel = subAccountId === 0 ? "Main Account" : `Isolated ${params.asset}`;
    Buffer.from(accLabel.padEnd(32, " ").slice(0, 32)).copy(initUserData, 10);

    tx.add(
      new TransactionInstruction({
        programId,
        keys: [
          { pubkey: userPda, isSigner: false, isWritable: true },
          { pubkey: userStatsPda, isSigner: false, isWritable: true },
          { pubkey: statePda, isSigner: false, isWritable: true },
          { pubkey: params.walletPubkey, isSigner: false, isWritable: false },
          { pubkey: params.walletPubkey, isSigner: true, isWritable: true },
          { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        ],
        data: initUserData,
      })
    );
  }

  // Deposit USDT collateral into Velocity Spot market 0 (USDT)
  if (depositUsdtRaw > 0n) {
    const depositData = Buffer.alloc(19);
    DEPOSIT_DISC.copy(depositData, 0);
    depositData.writeUInt16LE(0, 8); // spotMarketIndex = 0 (USDT)
    depositData.writeBigUInt64LE(depositUsdtRaw, 10);
    depositData[18] = 0; // reduceOnly = false
    tx.add(
      new TransactionInstruction({
        programId,
        keys: [
          { pubkey: statePda, isSigner: false, isWritable: false },
          { pubkey: userPda, isSigner: false, isWritable: true },
          { pubkey: userStatsPda, isSigner: false, isWritable: true },
          { pubkey: params.walletPubkey, isSigner: true, isWritable: false },
          { pubkey: spot0VaultPda, isSigner: false, isWritable: true },
          { pubkey: usdtAta, isSigner: false, isWritable: true },
          { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
          { pubkey: spot0Oracle, isSigner: false, isWritable: false },
          { pubkey: spot0Pda, isSigner: false, isWritable: true },
        ],
        data: depositData,
      })
    );
  }

  const baseUnits = params.notionalUsd / Math.max(params.entryPriceUsd, 0.01);
  const baseAssetAmount = BigInt(Math.max(1, Math.round(baseUnits * 1e9)));
  const placeData =
    params.orderType === "limit"
      ? encodePlaceLimitPerpOrder({
          direction: params.side,
          baseAssetAmount,
          price: BigInt(Math.round((params.limitPriceUsd ?? params.entryPriceUsd) * 1_000_000)),
          marketIndex,
          reduceOnly: params.reduceOnly,
          postOnly: params.postOnly,
        })
      : encodePlaceAndTakeMarketPerpOrder({
          direction: params.side,
          baseAssetAmount,
          marketIndex,
          reduceOnly: params.reduceOnly,
        });

  const fixedPlaceKeys =
    params.orderType === "limit"
      ? [
          { pubkey: statePda, isSigner: false, isWritable: false },
          { pubkey: userPda, isSigner: false, isWritable: true },
          { pubkey: params.walletPubkey, isSigner: true, isWritable: false },
        ]
      : [
          { pubkey: statePda, isSigner: false, isWritable: false },
          { pubkey: userPda, isSigner: false, isWritable: true },
          { pubkey: userStatsPda, isSigner: false, isWritable: true },
          { pubkey: params.walletPubkey, isSigner: true, isWritable: false },
        ];

  const extraPerpMarkets: Array<{ oracle: PublicKey; perpMarketPda: PublicKey }> = [];
  for (const m of PerpMarkets[velEnv].slice(0, 3)) {
    if (m.marketIndex === marketIndex) continue;
    extraPerpMarkets.push({
      oracle: m.oracle,
      perpMarketPda: getPerpMarketPublicKeySync(programId, m.marketIndex),
    });
  }

  tx.add(
    new TransactionInstruction({
      programId,
      keys: [
        ...fixedPlaceKeys,
        ...buildPerpRemainingAccounts({
          marketOracle: market.oracle,
          spot0Oracle,
          solSpotOracle,
          spot0Pda,
          solSpotPda,
          perpMarketPda,
          extraPerpMarkets,
        }),
      ],
      data: placeData,
    })
  );

  tx.feePayer = params.walletPubkey;
  const { blockhash } = await params.connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;

  return {
    tx,
    marketIndex,
    subAccountId,
    baseAssetAmount: baseAssetAmount.toString(),
  };
}

/**
 * Builds a Velocity `withdraw(spotMarketIndex=0, amount, reduceOnly=false)` tx to return
 * USDT margin + realized PnL from a Velocity subaccount back to the user's USDT ATA.
 */
export async function buildWithdrawVelocityUsdtTx(params: {
  connection: Connection;
  walletPubkey: PublicKey;
  amountUsdt: number;
  subAccountId?: number;
  reduceOnly?: boolean;
}): Promise<{ tx: Transaction }> {
  const {
    PerpMarkets,
    SpotMarkets,
    getVelocityStateAccountPublicKey,
    getUserAccountPublicKeySync,
    getUserStatsAccountPublicKey,
    getPerpMarketPublicKeySync,
    getSpotMarketPublicKeySync,
  } = await import("@velocity-exchange/sdk");

  const velEnv = getVelocityEnv();
  const programId = DRIFT_PROGRAM_ID;
  const subAccountId = params.subAccountId ?? 0;
  const spot0 = SpotMarkets[velEnv][0];
  const statePda = await getVelocityStateAccountPublicKey(programId);
  const userPda = getUserAccountPublicKeySync(programId, params.walletPubkey, subAccountId);
  const userStatsPda = getUserStatsAccountPublicKey(programId, params.walletPubkey);
  const spot0Pda = getSpotMarketPublicKeySync(programId, 0);
  const [spot0VaultPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("spot_market_vault"), Buffer.from([0, 0])],
    programId
  );
  const [velocitySignerPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("velocity_signer")],
    programId
  );
  const usdtAta = getAssociatedTokenAddressSync(spot0.mint, params.walletPubkey);

  const rawAmt = BigInt(Math.max(1, Math.floor(params.amountUsdt * 1_000_000)));
  const data = Buffer.alloc(19);
  WITHDRAW_DISC.copy(data, 0);
  data.writeUInt16LE(0, 8); // spotMarketIndex = 0 (USDT)
  data.writeBigUInt64LE(rawAmt, 10);
  data[18] = params.reduceOnly ? 1 : 0;

  const perpMarkets = PerpMarkets[velEnv].slice(0, 3);
  const seenOracles = new Set<string>();
  const withdrawOracles = [spot0.oracle, ...perpMarkets.map((m) => m.oracle)]
    .filter((pk) => {
      const k = pk.toBase58();
      if (seenOracles.has(k)) return false;
      seenOracles.add(k);
      return true;
    })
    .map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }));

  const tx = new Transaction();
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }));
  tx.add(
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: statePda, isSigner: false, isWritable: false },
        { pubkey: userPda, isSigner: false, isWritable: true },
        { pubkey: userStatsPda, isSigner: false, isWritable: true },
        { pubkey: params.walletPubkey, isSigner: true, isWritable: false },
        { pubkey: spot0VaultPda, isSigner: false, isWritable: true },
        { pubkey: velocitySignerPda, isSigner: false, isWritable: false },
        { pubkey: usdtAta, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        ...withdrawOracles,
        { pubkey: spot0Pda, isSigner: false, isWritable: true },
        ...perpMarkets.map((m) => ({
          pubkey: getPerpMarketPublicKeySync(programId, m.marketIndex),
          isSigner: false,
          isWritable: false,
        })),
      ],
      data,
    })
  );

  tx.feePayer = params.walletPubkey;
  tx.recentBlockhash = (await params.connection.getLatestBlockhash("confirmed")).blockhash;
  return { tx };
}

/**
 * Reads Velocity's on-chain PythLazerOracle PDA directly for the given perp asset.
 */
export async function fetchVelocityOraclePrice(
  connection: Connection,
  asset: SupportedPerpAsset
): Promise<number | null> {
  const oraclePubkey = VELOCITY_PYTH_LAZER_ORACLES[asset];
  if (oraclePubkey) {
    const info = await connection.getAccountInfo(oraclePubkey);
    if (!info?.data || info.data.length < 36) return null;
    const buf = Buffer.from(info.data);
    const rawPrice = buf.readBigInt64LE(8);
    const exponent = buf.readInt32LE(32);
    const price = Number(rawPrice) * Math.pow(10, exponent);
    return Number.isFinite(price) && price > 0 ? price : null;
  }

  const { PerpMarkets, PythLazerClient } = await import("@velocity-exchange/sdk");
  const velEnv = getVelocityEnv();
  const market = PerpMarkets[velEnv].find(
    (m) => m.baseAssetSymbol.toUpperCase() === asset.toUpperCase()
  );
  if (!market) return null;

  const client = new PythLazerClient(connection);
  const oracleData = await client.getOraclePriceData(market.oracle);
  const price = Number(oracleData.price.toString()) / 1e6;
  return Number.isFinite(price) && price > 0 ? price : null;
}
