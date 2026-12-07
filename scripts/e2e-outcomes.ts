import { AnchorProvider, BN, type Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { createMint, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient, mapAnchorError, type SwapDirection } from "@pm-amm/sdk";
import { PM_AMM_PROGRAM_ID } from "../web/src/config";
import { marketState, minOutput, quoteSwap } from "../web/src/lib/predictive";

const RPC_URL = process.env.SOLANA_RPC_URL || "http://127.0.0.1:8899";
const PROGRAM_ID = new PublicKey(PM_AMM_PROGRAM_ID);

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
  return PmAmmClient.fromProvider(provider, PROGRAM_ID, collateralMint, { commitment: "confirmed" });
}

async function fundSol(conn: Connection, kp: Keypair, solLamports: number) {
  const sig = await conn.requestAirdrop(kp.publicKey, solLamports);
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
  if (json.error) throw new Error(`Failed to fund token: ${JSON.stringify(json.error)}`);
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

async function assertSimFail(conn: Connection, label: string, tx: Transaction, signer: Keypair) {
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
  console.log(`[PASS] ${label} (rejected as expected: ${mapped ? `${mapped.name} (${mapped.code})` : JSON.stringify(sim.value.err)})`);
}

async function main() {
  const conn = new Connection(RPC_URL, "confirmed");
  const authorityKp = Keypair.generate();
  const traderKp = Keypair.generate();

  await fundSol(conn, authorityKp, 500_000_000); // 0.5 SOL
  await fundSol(conn, traderKp, 200_000_000); // 0.2 SOL
  const MUSDC_MINT = await createMint(conn, authorityKp, authorityKp.publicKey, null, 6);
  await fundToken(authorityKp, MUSDC_MINT, 1_000_000_000); // 1,000 mUSDC
  await fundToken(traderKp, MUSDC_MINT, 200_000_000); // 200 mUSDC
  console.log(
    `[SETUP] Mint=${MUSDC_MINT.toBase58()}, Authority=${authorityKp.publicKey.toBase58()} (1000 mUSDC), Trader=${traderKp.publicKey.toBase58()} (200 mUSDC)`
  );

  const authClient = makePmClient(conn, authorityKp, MUSDC_MINT);
  const traderClient = makePmClient(conn, traderKp, MUSDC_MINT);

  // 1. Create Binary Market with Initial Liquidity (50/50 seed, 200 mUSDC)
  const chainNow = await getChainNow(conn);
  const localNow = Math.floor(Date.now() / 1000);
  const durationOffset = Math.max(0, chainNow - localNow);
  const created = await authClient.send.createMarket({
    name: `SOL > $200 Test ${Date.now() % 100000}`,
    durationSecs: durationOffset + 3600,
    initialPriceBps: 5000,
    depositUsdc: 200,
  });
  const marketPk = new PublicKey(created.marketPda);
  const yesMint = authClient.yesMint(marketPk);
  const noMint = authClient.noMint(marketPk);
  let market = await authClient.accounts.market.fetch(marketPk);
  let state = marketState(market, await getChainNow(conn));
  if (state.resolved || state.lEff <= 0 || Math.abs(state.price - 0.5) > 0.02) {
    throw new Error(`[FAIL] 1. create_market: unexpected state price=${state.price}, lEff=${state.lEff}`);
  }
  console.log(
    `[PASS] 1. create_market (#${created.marketId} ${created.marketPda}): price=${state.price.toFixed(4)}, lEff=${(state.lEff / 1e6).toFixed(2)}`
  );

  // 2. Deposit Additional Liquidity (50 mUSDC) & Verify LP Shares Increase
  const lpPda = authClient.lpPosition(marketPk, authorityKp.publicKey);
  const lpBefore = await authClient.accounts.lpPosition.fetch(lpPda);
  await authClient.send.depositLiquidity(marketPk, 50);
  const lpAfter = await authClient.accounts.lpPosition.fetch(lpPda);
  if (!lpAfter.shares.gt(lpBefore.shares)) {
    throw new Error(`[FAIL] 2. deposit_liquidity: shares did not increase (${lpBefore.shares.toString()} -> ${lpAfter.shares.toString()})`);
  }
  console.log(
    `[PASS] 2. deposit_liquidity (+50 mUSDC): LP shares ${lpBefore.shares.toString()} -> ${lpAfter.shares.toString()}`
  );

  // Helper to execute a quoted swap and verify token deltas
  async function runSwapCase(label: string, client: PmAmmClient, owner: PublicKey, dir: SwapDirection, amountIn: number) {
    const mkt = await client.accounts.market.fetch(marketPk);
    const quote = quoteSwap(mkt, dir, amountIn, await getChainNow(conn));
    const minOut = minOutput(quote, 100); // 1% slippage tolerance
    const musdcBefore = await readTokenRaw(conn, owner, MUSDC_MINT);
    const yesBefore = await readTokenRaw(conn, owner, yesMint);
    const noBefore = await readTokenRaw(conn, owner, noMint);

    const sig = await client.send.swap(marketPk, dir, amountIn, minOut);

    const musdcAfter = await readTokenRaw(conn, owner, MUSDC_MINT);
    const yesAfter = await readTokenRaw(conn, owner, yesMint);
    const noAfter = await readTokenRaw(conn, owner, noMint);
    console.log(
      `[PASS] ${label} (${sig.slice(0, 12)}...): quoteOut=${(quote.out / 1e6).toFixed(4)}, fee=${(quote.fee / 1e6).toFixed(4)}, dUSDC=${((musdcAfter - musdcBefore) / 1e6).toFixed(4)}, dYES=${((yesAfter - yesBefore) / 1e6).toFixed(4)}, dNO=${((noAfter - noBefore) / 1e6).toFixed(4)}`
    );
    return { quote, musdcAfter, yesAfter, noAfter };
  }

  // 3. Swap: usdcToYes (10 mUSDC -> YES, 2% fee)
  const s3 = await runSwapCase("3. swap_usdc_to_yes (10 mUSDC)", traderClient, traderKp.publicKey, "usdcToYes", 10_000_000);
  if (s3.yesAfter <= 0) throw new Error("[FAIL] 3. swap_usdc_to_yes: expected YES > 0");
  market = await traderClient.accounts.market.fetch(marketPk);
  state = marketState(market, await getChainNow(conn));
  if (state.price <= 0.5) throw new Error(`[FAIL] 3. expected YES price > 0.50 after buy, got ${state.price}`);

  // 4. Swap: usdcToNo (10 mUSDC -> NO, 2% fee)
  const s4 = await runSwapCase("4. swap_usdc_to_no (10 mUSDC)", traderClient, traderKp.publicKey, "usdcToNo", 10_000_000);
  if (s4.noAfter <= 0) throw new Error("[FAIL] 4. swap_usdc_to_no: expected NO > 0");

  // 5. Swap: yesToNo (2 YES -> NO, 0% fee)
  const s5 = await runSwapCase("5. swap_yes_to_no (2 YES)", traderClient, traderKp.publicKey, "yesToNo", 2_000_000);
  if (s5.quote.fee !== 0) throw new Error(`[FAIL] 5. swap_yes_to_no: expected 0 fee, got ${s5.quote.fee}`);

  // 6. Swap: noToYes (2 NO -> YES, 0% fee)
  const s6 = await runSwapCase("6. swap_no_to_yes (2 NO)", traderClient, traderKp.publicKey, "noToYes", 2_000_000);
  if (s6.quote.fee !== 0) throw new Error(`[FAIL] 6. swap_no_to_yes: expected 0 fee, got ${s6.quote.fee}`);

  // 7. Swap: yesToUsdc (2 YES -> mUSDC, 2% fee)
  const s7 = await runSwapCase("7. swap_yes_to_usdc (2 YES)", traderClient, traderKp.publicKey, "yesToUsdc", 2_000_000);
  if (s7.quote.fee <= 0) throw new Error("[FAIL] 7. swap_yes_to_usdc: expected >0 fee");

  // 8. Swap: noToUsdc (2 NO -> mUSDC, 2% fee)
  const s8 = await runSwapCase("8. swap_no_to_usdc (2 NO)", traderClient, traderKp.publicKey, "noToUsdc", 2_000_000);
  if (s8.quote.fee <= 0) throw new Error("[FAIL] 8. swap_no_to_usdc: expected >0 fee");

  // 9. Redeem Pair (1 YES + 1 NO -> 1 mUSDC)
  const yesBal9 = await readTokenRaw(conn, traderKp.publicKey, yesMint);
  const noBal9 = await readTokenRaw(conn, traderKp.publicKey, noMint);
  const pairAmt = Math.min(yesBal9, noBal9, 2_000_000);
  if (pairAmt <= 0) throw new Error("[FAIL] 9. redeem_pair: insufficient YES+NO pair");
  const musdcBefore9 = await readTokenRaw(conn, traderKp.publicKey, MUSDC_MINT);
  await traderClient.send.redeemPair(marketPk, pairAmt);
  const musdcAfter9 = await readTokenRaw(conn, traderKp.publicKey, MUSDC_MINT);
  if (musdcAfter9 - musdcBefore9 !== pairAmt) {
    throw new Error(`[FAIL] 9. redeem_pair: expected +${pairAmt} mUSDC, got +${musdcAfter9 - musdcBefore9}`);
  }
  console.log(`[PASS] 9. redeem_pair (${(pairAmt / 1e6).toFixed(4)} YES+NO -> +${(pairAmt / 1e6).toFixed(4)} mUSDC)`);

  // 10. Accrue Liquidity Decay
  await traderClient.send.accrue(marketPk);
  const mktAfterAccrue = await traderClient.accounts.market.fetch(marketPk);
  console.log(`[PASS] 10. accrue_liquidity: lastAccrualTs=${mktAfterAccrue.lastAccrualTs.toNumber()}`);

  // 11. Slippage Protection Guard (Negative Test: impossibly high minOutput must fail)
  const badQuote = quoteSwap(mktAfterAccrue, "usdcToYes", 5_000_000, await getChainNow(conn));
  const badSwapIx = await traderClient.ix.swap({
    signer: traderKp.publicKey,
    market: marketPk,
    direction: "usdcToYes",
    amountIn: 5_000_000,
    minOutput: badQuote.out * 2,
  });
  await assertSimFail(conn, "11. slippage_guard (minOutput=2x quote)", new Transaction().add(badSwapIx), traderKp);

  // 12. Partial LP Withdrawal (Burn 25% of LP Shares)
  const lpBefore12 = await authClient.accounts.lpPosition.fetch(lpPda);
  const burnShares = lpBefore12.shares.div(new BN(4));
  const musdcBefore12 = await readTokenRaw(conn, authorityKp.publicKey, MUSDC_MINT);
  await authClient.send.withdrawLiquidity(marketPk, burnShares);
  const lpAfter12 = await authClient.accounts.lpPosition.fetch(lpPda);
  const musdcAfter12 = await readTokenRaw(conn, authorityKp.publicKey, MUSDC_MINT);
  if (!lpAfter12.shares.lt(lpBefore12.shares)) {
    throw new Error("[FAIL] 12. withdraw_liquidity: LP shares did not decrease");
  }
  console.log(
    `[PASS] 12. withdraw_liquidity (25%): shares ${lpBefore12.shares.toString()} -> ${lpAfter12.shares.toString()}, dUSDC=${((musdcAfter12 - musdcBefore12) / 1e6).toFixed(4)}`
  );

  // 13. Unauthorized Resolve Guard (Negative Test: non-authority cannot resolve market)
  const unauthResolveIx = await traderClient.ix.resolveMarket({
    signer: traderKp.publicKey,
    market: marketPk,
    side: "yes",
  });
  await assertSimFail(conn, "13. unauthorized_resolve_guard", new Transaction().add(unauthResolveIx), traderKp);

  // 14. Balance Roundtrip Check (Fresh Market + Fresh Trader: 100 mUSDC -> Buy YES -> Sell YES -> Verify Return)
  const rtChainNow = await getChainNow(conn);
  const rtDurationOffset = Math.max(0, rtChainNow - Math.floor(Date.now() / 1000));
  const rtMktRes = await authClient.send.createMarket({
    name: `Roundtrip ${Date.now() % 100000}`,
    durationSecs: rtDurationOffset + 3600,
    initialPriceBps: 5000,
    depositUsdc: 500,
  });
  const rtMarketPk = new PublicKey(rtMktRes.marketPda);
  const rtYesMint = authClient.yesMint(rtMarketPk);

  const rtKp = Keypair.generate();
  await fundSol(conn, rtKp, 200_000_000);
  await fundToken(rtKp, MUSDC_MINT, 100_000_000); // 100 mUSDC
  const rtClient = makePmClient(conn, rtKp, MUSDC_MINT);
  const rtStart = await readTokenRaw(conn, rtKp.publicKey, MUSDC_MINT);

  const buyQ = quoteSwap(await rtClient.accounts.market.fetch(rtMarketPk), "usdcToYes", 20_000_000, await getChainNow(conn));
  await rtClient.send.swap(rtMarketPk, "usdcToYes", 20_000_000, minOutput(buyQ, 100));
  const rtMidMusdc = await readTokenRaw(conn, rtKp.publicKey, MUSDC_MINT);
  const rtMidYes = await readTokenRaw(conn, rtKp.publicKey, rtYesMint);
  if (rtMidMusdc !== 80_000_000 || rtMidYes <= 0) {
    throw new Error(`[FAIL] 14a. roundtrip buy: expected 80 mUSDC & YES > 0, got ${rtMidMusdc / 1e6} & ${rtMidYes}`);
  }
  console.log(`[PASS] 14a. roundtrip_buy (20 mUSDC): mUSDC 100.00 -> ${(rtMidMusdc / 1e6).toFixed(2)}, YES=${(rtMidYes / 1e6).toFixed(4)}`);

  const sellQ = quoteSwap(await rtClient.accounts.market.fetch(rtMarketPk), "yesToUsdc", rtMidYes, await getChainNow(conn));
  await rtClient.send.swap(rtMarketPk, "yesToUsdc", rtMidYes, minOutput(sellQ, 100));
  const rtEndMusdc = await readTokenRaw(conn, rtKp.publicKey, MUSDC_MINT);
  const rtEndYes = await readTokenRaw(conn, rtKp.publicKey, rtYesMint);
  if (rtEndYes !== 0 || rtEndMusdc <= rtMidMusdc || rtEndMusdc < 98_500_000) {
    throw new Error(
      `[FAIL] 14b. roundtrip sell: expected 0 YES & ~99+ mUSDC, got YES=${rtEndYes}, mUSDC=${(rtEndMusdc / 1e6).toFixed(4)}`
    );
  }
  console.log(
    `[PASS] 14b. roundtrip_sell: mUSDC ${(rtMidMusdc / 1e6).toFixed(2)} -> ${(rtEndMusdc / 1e6).toFixed(2)} (start=${(rtStart / 1e6).toFixed(2)}, net fees/impact=${((rtStart - rtEndMusdc) / 1e6).toFixed(4)} mUSDC)`
  );

  // 15. Market Resolution Lifecycle: Premature Guard -> Time Travel -> Resolve -> Post-Resolve Guard -> Claim Winnings -> Claim LP Residuals
  if ((await readTokenRaw(conn, traderKp.publicKey, yesMint)) < 1_000_000) {
    const q = quoteSwap(await traderClient.accounts.market.fetch(marketPk), "usdcToYes", 5_000_000, await getChainNow(conn));
    await traderClient.send.swap(marketPk, "usdcToYes", 5_000_000, minOutput(q, 200));
  }
  const yesToClaim = await readTokenRaw(conn, traderKp.publicKey, yesMint);

  // 15a. Premature Resolve Guard (authority cannot resolve before endTs)
  const prematureResolveIx = await authClient.ix.resolveMarket({
    signer: authorityKp.publicKey,
    market: marketPk,
    side: "yes",
  });
  await assertSimFail(conn, "15a. premature_resolve_guard (before endTs)", new Transaction().add(prematureResolveIx), authorityKp);

  // 15b. Time travel past endTs & Resolve Market (YES wins)
  const mktBeforeResolve = await authClient.accounts.market.fetch(marketPk);
  await timeTravelTo(mktBeforeResolve.endTs.toNumber() + 5);
  await authClient.send.resolveMarket(marketPk, "yes");
  const resolvedMkt = await authClient.accounts.market.fetch(marketPk);
  if (!resolvedMkt.resolved || resolvedMkt.winningSide !== 1) {
    throw new Error(`[FAIL] 15b. resolve_market: expected resolved=true & winningSide=1, got ${resolvedMkt.resolved}/${resolvedMkt.winningSide}`);
  }
  console.log(`[PASS] 15b. resolve_market (YES wins): resolved=${resolvedMkt.resolved}, winningSide=${resolvedMkt.winningSide}`);

  // 15c. Swap on resolved market must fail
  const postResolveSwapIx = await traderClient.ix.swap({
    signer: traderKp.publicKey,
    market: marketPk,
    direction: "usdcToYes",
    amountIn: 1_000_000,
    minOutput: 1,
  });
  await assertSimFail(conn, "15c. post_resolution_swap_guard", new Transaction().add(postResolveSwapIx), traderKp);

  // 15d. Claim Winnings (1:1 mUSDC for winning YES tokens)
  const musdcBeforeClaim = await readTokenRaw(conn, traderKp.publicKey, MUSDC_MINT);
  await traderClient.send.claimWinnings(marketPk);
  const musdcAfterClaim = await readTokenRaw(conn, traderKp.publicKey, MUSDC_MINT);
  const yesAfterClaim = await readTokenRaw(conn, traderKp.publicKey, yesMint);
  if (yesAfterClaim !== 0 || musdcAfterClaim - musdcBeforeClaim !== yesToClaim) {
    throw new Error(
      `[FAIL] 15d. claim_winnings: expected +${yesToClaim} mUSDC & 0 YES, got +${musdcAfterClaim - musdcBeforeClaim} & ${yesAfterClaim} YES`
    );
  }
  console.log(`[PASS] 15d. claim_winnings: redeemed ${(yesToClaim / 1e6).toFixed(4)} YES -> +${(yesToClaim / 1e6).toFixed(4)} mUSDC`);

  // 15e. Claim LP Residuals
  const musdcBeforeLpRes = await readTokenRaw(conn, authorityKp.publicKey, MUSDC_MINT);
  await authClient.send.claimLpResiduals(marketPk);
  const musdcAfterLpRes = await readTokenRaw(conn, authorityKp.publicKey, MUSDC_MINT);
  console.log(
    `[PASS] 15e. claim_lp_residuals: authority mUSDC +${((musdcAfterLpRes - musdcBeforeLpRes) / 1e6).toFixed(4)}`
  );

  console.log("\nAll 15 pm-AMM simulation, lifecycle, guard, and balance roundtrip checks passed!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
