import {
  Connection,
  Keypair,
  PublicKey,
  sendAndConfirmTransaction,
  SYSVAR_CLOCK_PUBKEY,
} from "@solana/web3.js";
import { AnchorProvider, type Wallet } from "@coral-xyz/anchor";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient, deriveLpPosition, randomU48 } from "@pm-amm/sdk";
import { PM_AMM_COLLATERAL_MINT, PM_AMM_PROGRAM_ID } from "../web/src/config";
import { minOutput, quoteSwap } from "../web/src/lib/predictive";
import { buildCreateVelocityMarketTx } from "../web/src/lib/trea-hedge";
import {
  buildAllocateToMarketTx,
  buildDeallocateFromMarketTx,
  buildDepositVaultTx,
  buildInitializeLpVaultTx,
  buildWithdrawVaultTx,
  deriveVaultLpSignerPda,
  fetchLpVault,
  fetchVaultDepositor,
} from "../web/src/lib/lpVault";
import { envStr, loadRootEnv } from "./env";

loadRootEnv();

const RPC_URL = envStr(["SOLANA_RPC_URL"], "http://127.0.0.1:8899");
const USDC_MINT = new PublicKey(PM_AMM_COLLATERAL_MINT);

function makeWallet(kp: Keypair): Wallet {
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async (tx) => {
      if ("partialSign" in tx) tx.partialSign(kp);
      return tx;
    },
    signAllTransactions: async (txs) => {
      for (const tx of txs) if ("partialSign" in tx) tx.partialSign(kp);
      return txs;
    },
  };
}

async function fundSol(conn: Connection, pk: PublicKey, lamports = 5_000_000_000) {
  const sig = await conn.requestAirdrop(pk, lamports);
  await conn.confirmTransaction(sig, "confirmed");
}

async function setUsdcBalance(owner: PublicKey, amountRaw: number) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "surfnet_setTokenAccount",
      params: [owner.toBase58(), USDC_MINT.toBase58(), { amount: amountRaw, state: "initialized" }],
    }),
  });
  const json = (await res.json()) as { error?: unknown };
  if (json.error) throw new Error(`surfnet_setTokenAccount failed: ${JSON.stringify(json.error)}`);
}

async function readUsdcRaw(conn: Connection, owner: PublicKey): Promise<number> {
  const ata = getAssociatedTokenAddressSync(USDC_MINT, owner);
  const bal = await conn.getTokenAccountBalance(ata, "confirmed").catch(() => null);
  return Number(bal?.value.amount ?? "0");
}

async function getChainNow(conn: Connection): Promise<number> {
  const info = await conn.getAccountInfo(SYSVAR_CLOCK_PUBKEY, "confirmed");
  if (info?.data && info.data.length >= 40) {
    return Number(Buffer.from(info.data).readBigInt64LE(32));
  }
  const slot = await conn.getSlot("confirmed");
  return (await conn.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000);
}

async function main() {
  const conn = new Connection(RPC_URL, "confirmed");
  const adminKp = Keypair.generate();
  const depositorKp = Keypair.generate();
  const traderKp = Keypair.generate();

  await Promise.all([
    fundSol(conn, adminKp.publicKey),
    fundSol(conn, depositorKp.publicKey),
    fundSol(conn, traderKp.publicKey),
    setUsdcBalance(adminKp.publicKey, 200_000_000),
    setUsdcBalance(depositorKp.publicKey, 200_000_000),
    setUsdcBalance(traderKp.publicKey, 100_000_000),
  ]);

  const chainNow = await getChainNow(conn);
  const marketId = randomU48();
  const builtMkt = await buildCreateVelocityMarketTx({
    connection: conn,
    payer: adminKp.publicKey,
    collateralMint: USDC_MINT,
    marketId,
    expiry: chainNow + 600,
    name: `Vault E2E SOL >= $140 #${marketId}`,
    initialPriceBps: 5000,
    asset: "SOL",
    targetPriceUsd: 140,
    isGreaterOrEqual: true,
    initialLiquidityUsdc: 50,
  });
  await sendAndConfirmTransaction(conn, builtMkt.tx, [adminKp], { commitment: "confirmed" });
  console.log(`[PASS] 1. create_velocity_market (${builtMkt.marketPda.toBase58()})`);

  const vaultId = randomU48();
  const initVault = await buildInitializeLpVaultTx({
    vaultId,
    name: `E2E Vault #${vaultId}`,
    operatorFeeBps: 500,
    adminAuthority: adminKp.publicKey,
    keeperAuthority: adminKp.publicKey,
    collateralMint: USDC_MINT,
    maxAllocationPerMarketBps: 2500,
    minIdleBufferBps: 2000,
    minSecondsToExpiry: 300,
    allocCooldownSecs: 0,
  });
  await sendAndConfirmTransaction(conn, initVault.tx, [adminKp], { commitment: "confirmed" });
  console.log(`[PASS] 2. initialize_lp_vault (vaultId=${vaultId}, pda=${initVault.vaultPda.toBase58()})`);

  const depTx = await buildDepositVaultTx({
    vaultId,
    owner: depositorKp.publicKey,
    amountUsdc: 100,
    collateralMint: USDC_MINT,
  });
  await sendAndConfirmTransaction(conn, depTx, [depositorKp], { commitment: "confirmed" });

  const vaultAfterDep = await fetchLpVault(conn, vaultId, USDC_MINT);
  const depositorState = await fetchVaultDepositor(conn, initVault.vaultPda, depositorKp.publicKey);
  if (!vaultAfterDep || vaultAfterDep.totalAssetsRaw !== 100_000_000n || !depositorState || depositorState.shares <= 0n) {
    throw new Error("[FAIL] 3. deposit_vault state mismatch");
  }
  console.log(`[PASS] 3. deposit_vault (+100 USDC): shares=${depositorState.shares.toString()}`);

  const allocTx = await buildAllocateToMarketTx({
    vaultId,
    keeperAuthority: adminKp.publicKey,
    market: builtMkt.marketPda,
    amountUsdc: 20,
    collateralMint: USDC_MINT,
  });
  await sendAndConfirmTransaction(conn, allocTx, [adminKp], { commitment: "confirmed" });
  const vaultAfterAlloc = await fetchLpVault(conn, vaultId, USDC_MINT);
  if (!vaultAfterAlloc || vaultAfterAlloc.allocatedUsdcRaw !== 20_000_000n) {
    throw new Error(`[FAIL] 4. allocate_to_market mismatch: ${vaultAfterAlloc?.allocatedUsdcRaw}`);
  }
  console.log("[PASS] 4. allocate_to_market (20 USDC allocated to pm-AMM)");

  // Trader executes a swap on the pm-AMM market to generate LP fee revenue
  const traderPm = PmAmmClient.fromProvider(
    new AnchorProvider(conn, makeWallet(traderKp), { commitment: "confirmed" }),
    new PublicKey(PM_AMM_PROGRAM_ID),
    USDC_MINT
  );
  const mktState = await traderPm.accounts.market.fetch(builtMkt.marketPda);
  const q = quoteSwap(mktState, "usdcToYes", 10_000_000, chainNow);
  await traderPm.send.swap(builtMkt.marketPda, "usdcToYes", 10_000_000, minOutput(q, 300));
  console.log("[PASS] 5. pm_amm_swap (10 USDC -> YES generating LP fee)");

  const lpSignerPda = deriveVaultLpSignerPda(initVault.vaultPda);
  const lpPosPda = deriveLpPosition(new PublicKey(PM_AMM_PROGRAM_ID), builtMkt.marketPda, lpSignerPda);
  const lpPos = await (traderPm.accounts as any).lpPosition.fetch(lpPosPda);
  const deallocTx = await buildDeallocateFromMarketTx({
    vaultId,
    caller: adminKp.publicKey,
    market: builtMkt.marketPda,
    sharesToBurn: BigInt(lpPos.shares.toString()),
    redeemAmountRaw: 0n,
    isClaimWinnings: false,
    collateralMint: USDC_MINT,
  });
  await sendAndConfirmTransaction(conn, deallocTx, [adminKp], { commitment: "confirmed" });
  const vaultAfterDealloc = await fetchLpVault(conn, vaultId, USDC_MINT);
  if (!vaultAfterDealloc) {
    throw new Error("[FAIL] 6. deallocate_from_market vault fetch failed");
  }
  console.log(
    `[PASS] 6. deallocate_from_market (idle=${(Number(vaultAfterDealloc.idleUsdcRaw) / 1e6).toFixed(2)} USDC, allocated=${(Number(vaultAfterDealloc.allocatedUsdcRaw) / 1e6).toFixed(2)} USDC)`
  );

  const usdcBeforeWithdraw = await readUsdcRaw(conn, depositorKp.publicKey);
  await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "surfnet_timeTravel",
      params: [{ absoluteTimestamp: (chainNow + 65) * 1000 }],
    }),
  });
  const sharesToWithdraw = 75_000_000n;
  const withdrawTx = await buildWithdrawVaultTx({
    vaultId,
    owner: depositorKp.publicKey,
    sharesToBurn: sharesToWithdraw,
    collateralMint: USDC_MINT,
  });
  await sendAndConfirmTransaction(conn, withdrawTx, [depositorKp], { commitment: "confirmed" });
  const usdcAfterWithdraw = await readUsdcRaw(conn, depositorKp.publicKey);
  const receivedUsdc = (usdcAfterWithdraw - usdcBeforeWithdraw) / 1e6;
  if (receivedUsdc < 74) {
    throw new Error(`[FAIL] 7. withdraw_vault returned unexpected amount: ${receivedUsdc}`);
  }
  console.log(`[PASS] 7. withdraw_vault (burned 75M shares -> +${receivedUsdc.toFixed(4)} USDC)`);
  console.log("\nAll 7 Auto-LP Vault E2E checks passed!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
