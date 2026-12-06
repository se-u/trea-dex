/**
 * Off-chain Auto-LP Vault Keeper for `trea_hedge` + `pm_amm`.
 *
 * - Initializes the `LpVault` PDA if not yet created.
 * - Allocates idle Vault USDC (above `min_idle_buffer_bps`) into active `trea_hedge` markets
 *   whose pool depth is below `TARGET_POOL_DEPTH_USDC` and `secondsLeft >= minSecondsToExpiry`.
 * - Deallocates positions when a market is resolved or within `minSecondsToExpiry` of expiry.
 *
 * Run:
 *   npx tsx scripts/lp-vault-keeper.ts
 */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient, deriveLpPosition } from "@pm-amm/sdk";
import { Connection, Keypair, PublicKey, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  PM_AMM_COLLATERAL_MINT as DEFAULT_PM_AMM_COLLATERAL_MINT,
  PM_AMM_PROGRAM_ID as DEFAULT_PM_AMM_PROGRAM_ID,
} from "../web/src/config";
import { envNum, envStr, loadRootEnv } from "./env";
import { fetchOnChainClockSeconds, marketState } from "../web/src/lib/predictive";
import { fetchMarketRulesMap } from "../web/src/lib/trea-hedge";
import {
  buildAllocateToMarketTx,
  buildDeallocateFromMarketTx,
  buildInitializeLpVaultTx,
  deriveVaultLpSignerPda,
  fetchAllVaultAllocations,
  fetchLpVault,
} from "../web/src/lib/lpVault";

loadRootEnv();

const RPC_URL = envStr(["SOLANA_RPC_URL", "SURFPOOL_RPC_URL"], "http://127.0.0.1:8899");
const POLL_MS = envNum("LP_KEEPER_POLL_MS", 15_000);
const TARGET_POOL_DEPTH_USDC = envNum("LP_TARGET_DEPTH_USDC", 200);
const MIN_ALLOCATE_USDC = envNum("LP_MIN_ALLOCATE_USDC", 5);
const PM_AMM_PROGRAM_ID = envStr("PM_AMM_PROGRAM_ID", DEFAULT_PM_AMM_PROGRAM_ID);
const PM_AMM_COLLATERAL_MINT = envStr("PM_AMM_COLLATERAL_MINT", DEFAULT_PM_AMM_COLLATERAL_MINT);
const VAULT_ID = envNum("LP_VAULT_ID", 0);
const INIT_MAX_ALLOC_BPS = envNum("LP_VAULT_MAX_ALLOC_PER_MARKET_BPS", 2500);
const INIT_MIN_IDLE_BPS = envNum("LP_VAULT_MIN_IDLE_BUFFER_BPS", 2000);
const INIT_MIN_SECONDS_TO_EXPIRY = envNum("LP_VAULT_MIN_SECONDS_TO_EXPIRY", 300);
const INIT_COOLDOWN_SECS = envNum("LP_VAULT_ALLOC_COOLDOWN_SECS", 60);
const RUN_ONCE = process.argv.includes("--once");

function loadKeypair(filePath: string): Keypair {
  const expanded = filePath.replace(/^~/, os.homedir());
  const raw = JSON.parse(fs.readFileSync(expanded, "utf8"));
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

async function runTick(connection: Connection, keeper: Keypair, pmClient: PmAmmClient): Promise<void> {
  const collateralMint = new PublicKey(PM_AMM_COLLATERAL_MINT);
  let vault = await fetchLpVault(connection, VAULT_ID, collateralMint);
  if (!vault) {
    console.log(`[lp-keeper] Initializing LpVault #${VAULT_ID}...`);
    const { tx, vaultPda } = await buildInitializeLpVaultTx({
      vaultId: VAULT_ID,
      name: VAULT_ID === 0 ? "Trea Auto-LP Vault" : `Community Vault #${VAULT_ID}`,
      operatorFeeBps: 0,
      adminAuthority: keeper.publicKey,
      keeperAuthority: keeper.publicKey,
      collateralMint,
      maxAllocationPerMarketBps: INIT_MAX_ALLOC_BPS,
      minIdleBufferBps: INIT_MIN_IDLE_BPS,
      minSecondsToExpiry: INIT_MIN_SECONDS_TO_EXPIRY,
      allocCooldownSecs: INIT_COOLDOWN_SECS,
    });
    const sig = await sendAndConfirmTransaction(connection, tx, [keeper]);
    console.log(`[lp-keeper] LpVault initialized: ${vaultPda.toBase58()} (${sig})`);
    vault = await fetchLpVault(connection, VAULT_ID, collateralMint);
    if (!vault) return;
  }

  if (vault.paused) {
    console.log("[lp-keeper] Vault is paused. Skipping tick.");
    return;
  }

  if (!vault.keeperAuthority.equals(keeper.publicKey)) {
    console.warn(
      `[lp-keeper] Keeper mismatch: vault.keeperAuthority=${vault.keeperAuthority.toBase58()}, ` +
        `local keeper=${keeper.publicKey.toBase58()}. Update keeper in /vaults UI to ${keeper.publicKey.toBase58()}.`
    );
    return;
  }

  const [nowSec, rulesMap, allocations] = await Promise.all([
    fetchOnChainClockSeconds(connection),
    fetchMarketRulesMap(connection),
    fetchAllVaultAllocations(connection, vault.publicKey),
  ]);

  const allocByMarket = new Map(allocations.map((a) => [a.market.toBase58(), a]));
  const pmProgramId = new PublicKey(PM_AMM_PROGRAM_ID);

  // 1. Deallocate resolved or near-expiry allocations
  for (const alloc of allocations) {
    if (!alloc.active) continue;
    const rule = rulesMap.get(alloc.market.toBase58());
    if (!rule) continue;
    const secsLeft = rule.expiry - nowSec;
    if (rule.resolved || secsLeft <= vault.minSecondsToExpiry) {
      const lpSignerPda = deriveVaultLpSignerPda(vault.publicKey);
      const lpPda = deriveLpPosition(pmProgramId, alloc.market, lpSignerPda);
      const lp = await pmClient.accounts.lpPosition.fetchNullable(lpPda).catch(() => null);
      const sharesToBurn = lp ? BigInt(lp.shares.toString()) : 0n;
      const mkt = await pmClient.fetchMarket(alloc.market).catch(() => null);
      const redeemAmt = mkt ? BigInt(Math.floor(Number(alloc.principalUsdcRaw) * 0.5)) : 0n;
      if (sharesToBurn === 0n && redeemAmt === 0n) continue;

      try {
        const tx = await buildDeallocateFromMarketTx({
          vaultId: VAULT_ID,
          caller: keeper.publicKey,
          market: alloc.market,
          sharesToBurn,
          redeemAmountRaw: redeemAmt,
          isClaimWinnings: rule.resolved,
          collateralMint,
        });
        const sig = await sendAndConfirmTransaction(connection, tx, [keeper]);
        console.log(`[lp-keeper] Deallocated ${alloc.market.toBase58().slice(0, 8)} (${sig})`);
      } catch (err: any) {
        console.warn(`[lp-keeper] Deallocate failed for ${alloc.market.toBase58()}:`, err?.message);
      }
    }
  }

  // 2. Allocate idle buffer excess into thin active markets
  const totalAssets = Number(vault.totalAssetsRaw) / 1e6;
  const minIdle = (totalAssets * vault.minIdleBufferBps) / 10_000;
  let availableToDeploy = Number(vault.idleUsdcRaw) / 1e6 - minIdle;
  if (availableToDeploy < MIN_ALLOCATE_USDC) return;

  const maxPerMarket = (totalAssets * vault.maxAllocationPerMarketBps) / 10_000;
  const ns = pmClient.program.account as unknown as {
    market: { all(): Promise<Array<{ publicKey: PublicKey; account: any }>> };
  };
  const allMarkets = await ns.market.all();

  for (const m of allMarkets) {
    if (availableToDeploy < MIN_ALLOCATE_USDC) break;
    const addr = m.publicKey.toBase58();
    const rule = rulesMap.get(addr);
    if (!rule || rule.resolved) continue;

    const st = marketState(m.account, nowSec);
    if (st.resolved || st.expired || st.secondsLeft < vault.minSecondsToExpiry) continue;

    const poolDepth = (st.x + st.y) / 2_000_000;
    if (poolDepth >= TARGET_POOL_DEPTH_USDC) continue;

    const existing = allocByMarket.get(addr);
    if (existing && nowSec - existing.lastActionTs < vault.allocCooldownSecs) continue;

    const existingPrincipal = existing ? Number(existing.principalUsdcRaw) / 1e6 : 0;
    const headroom = Math.min(maxPerMarket - existingPrincipal, TARGET_POOL_DEPTH_USDC - poolDepth, availableToDeploy);
    if (headroom < MIN_ALLOCATE_USDC) continue;

    const amountUsdc = Number(headroom.toFixed(2));
    try {
      const tx = await buildAllocateToMarketTx({
        vaultId: VAULT_ID,
        keeperAuthority: keeper.publicKey,
        market: m.publicKey,
        amountUsdc,
        collateralMint,
      });
      const sig = await sendAndConfirmTransaction(connection, tx, [keeper]);
      availableToDeploy -= amountUsdc;
      console.log(`[lp-keeper] Allocated $${amountUsdc} -> ${addr.slice(0, 8)} (${sig})`);
    } catch (err: any) {
      console.warn(`[lp-keeper] Allocate failed for ${addr}:`, err?.message);
    }
  }
}

async function main() {
  const keypairPath = envStr("KEEPER_KEYPAIR_PATH", path.join(os.homedir(), ".config/solana/id.json"));
  const keeper = loadKeypair(keypairPath);
  const connection = new Connection(RPC_URL, "confirmed");
  const wallet = {
    publicKey: keeper.publicKey,
    signTransaction: async <T>(tx: T) => tx,
    signAllTransactions: async <T>(txs: T[]) => txs,
  } as unknown as Wallet;
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
  const pmClient = PmAmmClient.fromProvider(
    provider,
    new PublicKey(PM_AMM_PROGRAM_ID),
    new PublicKey(PM_AMM_COLLATERAL_MINT)
  );

  console.log(`[lp-keeper] Started. Keeper=${keeper.publicKey.toBase58()} RPC=${RPC_URL}`);
  if (RUN_ONCE) {
    await runTick(connection, keeper, pmClient);
    return;
  }

  const safeTick = () =>
    runTick(connection, keeper, pmClient).catch((err) => {
      const msg = err?.message || String(err);
      if (msg.includes("fetch failed") || msg.includes("ECONNREFUSED")) {
        console.warn(`[lp-keeper] RPC unreachable at ${RPC_URL}, retrying in ${Math.round(POLL_MS / 1000)}s...`);
      } else {
        console.error("[lp-keeper] Tick error:", msg);
      }
    });

  await safeTick();
  setInterval(safeTick, POLL_MS);
}

main().catch((err) => {
  console.error("[lp-keeper] Fatal:", err);
  process.exit(1);
});
