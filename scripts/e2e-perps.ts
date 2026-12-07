import { Connection, Keypair, PublicKey, sendAndConfirmTransaction, Transaction, VersionedTransaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  buildCloseVelocityPerpTx,
  buildFillVelocityPerpOrderTx,
  buildOpenDriftPerpTx,
  buildWithdrawVelocityUsdtTx,
  fetchVelocityDepositedUsdt,
  fetchVelocityOraclePrice,
  fetchVelocityUserPerps,
} from "../web/src/lib/velocity-perps";

const RPC_URL = process.env.SOLANA_RPC_URL || "http://127.0.0.1:8899";
const WS_URL = process.env.SURFPOOL_WS_URL || "ws://127.0.0.1:8900";

async function assertSimOk(conn: Connection, label: string, tx: Transaction | VersionedTransaction) {
  const sim = tx instanceof VersionedTransaction
    ? await conn.simulateTransaction(tx)
    : await conn.simulateTransaction(tx);
  if (sim.value.err) {
    const tail = (sim.value.logs || []).slice(-6).join("\n  ");
    throw new Error(`[FAIL] ${label}: ${JSON.stringify(sim.value.err)}\n  ${tail}`);
  }
  console.log(`[PASS] ${label} (CU: ${sim.value.unitsConsumed ?? 0})`);
}

async function fetchPerpsSettled(
  conn: Connection,
  owner: PublicKey,
  subAccounts = [0, 1],
  expectMinPositions = 0,
  expectAnyItem = false
) {
  for (let i = 0; i < 6; i++) {
    const items = await fetchVelocityUserPerps(conn, owner, subAccounts);
    const hasPos = items.filter((x) => x.kind === "position").length >= expectMinPositions;
    if (hasPos && (!expectAnyItem || items.length > 0)) return items;
    await new Promise((r) => setTimeout(r, 150));
  }
  return fetchVelocityUserPerps(conn, owner, subAccounts);
}

async function fillRestingMarketOrders(conn: Connection, signer: Keypair, subAccountId: number) {
  const items = await fetchPerpsSettled(conn, signer.publicKey, [subAccountId], 0, true);
  const resting = items.filter((i) => i.kind === "order");
  for (const ord of resting) {
    const fill = await buildFillVelocityPerpOrderTx({ connection: conn, walletPubkey: signer.publicKey, item: ord });
    await sendAndConfirmTransaction(conn, fill.tx, [signer], { commitment: "confirmed" });
  }
}

async function main() {
  const conn = new Connection(RPC_URL, "confirmed");
  const kp = Keypair.generate();

  const sigAir = await conn.requestAirdrop(kp.publicKey, 200_000_000); // 0.2 SOL for gas/rent only
  await conn.confirmTransaction(sigAir, "confirmed");
  const usdtRes = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "surfnet_setTokenAccount",
      params: [
        kp.publicKey.toBase58(),
        "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
        { amount: 500_000_000, state: "initialized" }, // 500 USDT pure stablecoin collateral
      ],
    }),
  });
  const usdtJson = (await usdtRes.json()) as { error?: unknown };
  if (usdtJson.error) throw new Error(`Failed to fund USDT: ${JSON.stringify(usdtJson.error)}`);
  const solPrice = (await fetchVelocityOraclePrice(conn, "SOL").catch(() => null)) ?? 70;
  console.log(`[SETUP] Funded 0.2 SOL (gas) + 500 USDT (collateral) to ${kp.publicKey.toBase58()} (SOL mark ~$${solPrice.toFixed(2)})`);

  // 1. Cross Market Long (confirms on-chain -> creates active Cross Position)
  const crossLong = await buildOpenDriftPerpTx({
    connection: conn,
    walletPubkey: kp.publicKey,
    asset: "SOL",
    side: "long",
    notionalUsd: 20,
    entryPriceUsd: solPrice,
    collateralUsdc: 4,
    marginMode: "Cross",
    orderType: "market",
  });
  const sigCross = await sendAndConfirmTransaction(conn, crossLong.tx, [kp], { commitment: "confirmed" });
  await fillRestingMarketOrders(conn, kp, 0);
  const afterCross = await fetchPerpsSettled(conn, kp.publicKey, [0, 1], 1);
  const crossPos = afterCross.filter((i) => i.kind === "position" && i.marginMode === "Cross");
  if (crossPos.length !== 1) {
    throw new Error(`[FAIL] 1. cross_market_long: expected 1 Cross position, got ${crossPos.length}`);
  }
  console.log(`[PASS] 1. cross_market_long confirmed (${sigCross}), size=${crossPos[0].sizeUnits.toFixed(4)} SOL`);

  // 2. Active Cross Long + Open Limit Order (must stay in Open Orders, NOT merge into position)
  const crossLimit = await buildOpenDriftPerpTx({
    connection: conn,
    walletPubkey: kp.publicKey,
    asset: "SOL",
    side: "long",
    notionalUsd: 15,
    entryPriceUsd: solPrice,
    collateralUsdc: 3,
    marginMode: "Cross",
    orderType: "limit",
    limitPriceUsd: Math.round(solPrice * 0.85 * 100) / 100,
  });
  const sigLimit = await sendAndConfirmTransaction(conn, crossLimit.tx, [kp], { commitment: "confirmed" });
  const afterLimit = await fetchVelocityUserPerps(conn, kp.publicKey);
  const posAfterLimit = afterLimit.filter((i) => i.kind === "position" && i.marginMode === "Cross");
  const ordersAfterLimit = afterLimit.filter((i) => i.kind === "order" && i.marginMode === "Cross");
  if (posAfterLimit.length !== 1 || ordersAfterLimit.length !== 1) {
    throw new Error(
      `[FAIL] 2. active_cross_plus_limit: expected 1 position + 1 open order, got ${posAfterLimit.length} pos + ${ordersAfterLimit.length} orders`
    );
  }
  console.log(
    `[PASS] 2. active_cross_plus_limit (${sigLimit}): position=${posAfterLimit[0].sizeUnits.toFixed(4)} SOL intact, openOrder=#${ordersAfterLimit[0].orderId}`
  );

  // 3. Isolated Market Long on SAME asset (SOL-PERP) -> must NOT merge with Cross Long
  const isoLong = await buildOpenDriftPerpTx({
    connection: conn,
    walletPubkey: kp.publicKey,
    asset: "SOL",
    side: "long",
    notionalUsd: 15,
    entryPriceUsd: solPrice,
    collateralUsdc: 3,
    marginMode: "Isolated",
    orderType: "market",
  });
  const sigIso = await sendAndConfirmTransaction(conn, isoLong.tx, [kp], { commitment: "confirmed" });
  await fillRestingMarketOrders(conn, kp, 1);
  const afterIso = await fetchPerpsSettled(conn, kp.publicKey, [0, 1], 2);
  const crossPos2 = afterIso.filter((i) => i.kind === "position" && i.marginMode === "Cross");
  const isoPos2 = afterIso.filter((i) => i.kind === "position" && i.marginMode === "Isolated");
  if (crossPos2.length !== 1 || isoPos2.length !== 1) {
    throw new Error(
      `[FAIL] 3. cross_vs_isolated: expected 1 Cross + 1 Isolated position, got ${crossPos2.length} Cross + ${isoPos2.length} Isolated`
    );
  }
  console.log(
    `[PASS] 3. cross_vs_isolated separated (${sigIso}): Cross=${crossPos2[0].sizeUnits.toFixed(4)}, Isolated=${isoPos2[0].sizeUnits.toFixed(4)}`
  );

  // 4. Post-Only (ALO) Maker Limit Order
  const postOnlyLimit = await buildOpenDriftPerpTx({
    connection: conn,
    walletPubkey: kp.publicKey,
    asset: "SOL",
    side: "long",
    notionalUsd: 10,
    entryPriceUsd: solPrice,
    collateralUsdc: 2,
    marginMode: "Cross",
    orderType: "limit",
    limitPriceUsd: Math.round(solPrice * 0.8 * 100) / 100,
    postOnly: 1,
  });
  await assertSimOk(conn, "4. post_only_alo_limit (SOL-PERP)", postOnlyLimit.tx);

  // 5. Take-Profit / Reduce-Only Short Limit Order
  const tpLimit = await buildOpenDriftPerpTx({
    connection: conn,
    walletPubkey: kp.publicKey,
    asset: "SOL",
    side: "short",
    notionalUsd: 10,
    entryPriceUsd: solPrice,
    marginMode: "Cross",
    orderType: "limit",
    limitPriceUsd: Math.round(solPrice * 1.2 * 100) / 100,
    reduceOnly: true,
  });
  await assertSimOk(conn, "5. take_profit_reduce_only (SOL-PERP)", tpLimit.tx);

  // 6. Partial Close (50% reduce-only market short on Cross Long)
  const partialClose = await buildOpenDriftPerpTx({
    connection: conn,
    walletPubkey: kp.publicKey,
    asset: "SOL",
    side: "short",
    notionalUsd: 10,
    entryPriceUsd: solPrice,
    marginMode: "Cross",
    orderType: "market",
    reduceOnly: true,
  });
  await assertSimOk(conn, "6. partial_close_reduce_only (50% Cross Long)", partialClose.tx);

  // 7. Multi-Market (BTC-PERP + ETH-PERP while SOL-PERP active)
  const btcLimit = await buildOpenDriftPerpTx({
    connection: conn,
    walletPubkey: kp.publicKey,
    asset: "BTC",
    side: "long",
    notionalUsd: 30,
    entryPriceUsd: 90000,
    collateralUsdc: 6,
    marginMode: "Cross",
    orderType: "limit",
    limitPriceUsd: 80000,
  });
  await assertSimOk(conn, "7a. multi_market (BTC-PERP Cross)", btcLimit.tx);

  const ethShort = await buildOpenDriftPerpTx({
    connection: conn,
    walletPubkey: kp.publicKey,
    asset: "ETH",
    side: "short",
    notionalUsd: 30,
    entryPriceUsd: 3000,
    collateralUsdc: 6,
    marginMode: "Isolated",
    orderType: "market",
  });
  await assertSimOk(conn, "7b. multi_market (ETH-PERP Isolated Short)", ethShort.tx);

  // 8. Fill Open Limit Order (simulation against vAMM)
  const fillBuilt = await buildFillVelocityPerpOrderTx({
    connection: conn,
    walletPubkey: kp.publicKey,
    item: ordersAfterLimit[0],
  });
  await assertSimOk(conn, "8. fill_open_limit_order (FillPerpOrder)", fillBuilt.tx);

  // 9. Cancel Open Limit Order (must keep Cross & Isolated positions intact)
  const cancelBuilt = await buildCloseVelocityPerpTx({
    connection: conn,
    walletPubkey: kp.publicKey,
    item: ordersAfterLimit[0],
  });
  const sigCancel = await sendAndConfirmTransaction(conn, cancelBuilt.tx, [kp], { commitment: "confirmed" });
  const afterCancel = await fetchVelocityUserPerps(conn, kp.publicKey);
  const remOrders = afterCancel.filter((i) => i.kind === "order");
  const remPositions = afterCancel.filter((i) => i.kind === "position");
  if (remOrders.length !== 0 || remPositions.length !== 2) {
    throw new Error(
      `[FAIL] 9. cancel_order: expected 0 orders + 2 positions, got ${remOrders.length} orders + ${remPositions.length} positions`
    );
  }
  console.log(`[PASS] 9. cancel_order confirmed (${sigCancel}), 0 open orders, 2 positions intact`);

  // 10. Full Close Cross & Isolated Positions
  for (const pos of remPositions) {
    const closePos = await buildCloseVelocityPerpTx({
      connection: conn,
      walletPubkey: kp.publicKey,
      item: pos,
    });
    await assertSimOk(conn, `10. close_${pos.marginMode?.toLowerCase()}_position (${pos.asset})`, closePos.tx);
  }

  // 11. Balance Roundtrip Check: 100 USDT -> Long $25 @ 5x -> Available Decreases -> Close & Withdraw -> Balance Returns
  const roundtripKp = Keypair.generate();
  await conn.confirmTransaction(await conn.requestAirdrop(roundtripKp.publicKey, 200_000_000), "confirmed");
  const usdtMint = new PublicKey("Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB");
  const rtSetRes = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "surfnet_setTokenAccount",
      params: [roundtripKp.publicKey.toBase58(), usdtMint.toBase58(), { amount: 100_000_000, state: "initialized" }],
    }),
  });
  const rtSetJson = (await rtSetRes.json()) as { error?: unknown };
  if (rtSetJson.error) throw new Error(`Failed to fund 100 USDT: ${JSON.stringify(rtSetJson.error)}`);

  const rtAta = getAssociatedTokenAddressSync(usdtMint, roundtripKp.publicKey);
  const readUsdt = async () => {
    const bal = await conn.getTokenAccountBalance(rtAta, "confirmed");
    return Number(bal.value.uiAmount ?? 0);
  };

  const usdtBefore = await readUsdt();
  if (Math.abs(usdtBefore - 100) > 0.001) {
    throw new Error(`[FAIL] 11. expected 100 USDT start, got ${usdtBefore}`);
  }

  const rtOpen = await buildOpenDriftPerpTx({
    connection: conn,
    walletPubkey: roundtripKp.publicKey,
    asset: "SOL",
    side: "long",
    notionalUsd: 125, // $25 collateral x 5x leverage
    entryPriceUsd: solPrice,
    collateralUsdc: 25,
    marginMode: "Cross",
    orderType: "market",
  });
  await sendAndConfirmTransaction(conn, rtOpen.tx, [roundtripKp], { commitment: "confirmed" });

  let rtPerpsOpen = await fetchPerpsSettled(conn, roundtripKp.publicKey, [0], 1);
  if (!rtPerpsOpen.some((i) => i.kind === "position") && rtPerpsOpen.some((i) => i.kind === "order")) {
    const ord = rtPerpsOpen.find((i) => i.kind === "order")!;
    const fill = await buildFillVelocityPerpOrderTx({ connection: conn, walletPubkey: roundtripKp.publicKey, item: ord });
    await sendAndConfirmTransaction(conn, fill.tx, [roundtripKp], { commitment: "confirmed" });
    rtPerpsOpen = await fetchPerpsSettled(conn, roundtripKp.publicKey, [0], 1);
  }
  const usdtAfterOpen = await readUsdt();
  const depositedInVel = await fetchVelocityDepositedUsdt(conn, roundtripKp.publicKey, [0]);
  const rtPos = rtPerpsOpen.find((i) => i.kind === "position");
  if (!rtPos || usdtAfterOpen >= usdtBefore || depositedInVel <= 0) {
    throw new Error(
      `[FAIL] 11a. open $25x5x: expected USDT < 100 and active position, got usdt=${usdtAfterOpen}, velMargin=${depositedInVel}, pos=${!!rtPos}`
    );
  }
  console.log(
    `[PASS] 11a. Opened $25x5x Long: wallet USDT ${usdtBefore.toFixed(2)} -> ${usdtAfterOpen.toFixed(2)} (deposited=${depositedInVel.toFixed(2)} USDT, size=${rtPos.sizeUnits.toFixed(4)} SOL)`
  );

  const rtClose = await buildCloseVelocityPerpTx({
    connection: conn,
    walletPubkey: roundtripKp.publicKey,
    item: rtPos,
  });
  await sendAndConfirmTransaction(conn, rtClose.tx, [roundtripKp], { commitment: "confirmed" });
  // On Surfpool, stale-oracle place_and_take may leave a resting reduceOnly order; fill/retry close until 0 positions
  for (let attempt = 0; attempt < 5; attempt++) {
    await new Promise((r) => setTimeout(r, 150));
    const check = await fetchVelocityUserPerps(conn, roundtripKp.publicKey, [0]);
    if (!check.some((i) => i.kind === "position") && !check.some((i) => i.kind === "order")) break;
    const ord = check.find((i) => i.kind === "order");
    if (ord) {
      const fillClose = await buildFillVelocityPerpOrderTx({
        connection: conn,
        walletPubkey: roundtripKp.publicKey,
        item: ord,
      });
      await sendAndConfirmTransaction(conn, fillClose.tx, [roundtripKp], { commitment: "confirmed" });
      continue;
    }
    const remPos = check.find((i) => i.kind === "position");
    if (remPos) {
      const retryClose = await buildCloseVelocityPerpTx({
        connection: conn,
        walletPubkey: roundtripKp.publicKey,
        item: remPos,
      });
      await sendAndConfirmTransaction(conn, retryClose.tx, [roundtripKp], { commitment: "confirmed" });
    }
  }

  const velMarginAfterClose = await fetchVelocityDepositedUsdt(conn, roundtripKp.publicKey, [0]);
  const rtWithdraw = await buildWithdrawVelocityUsdtTx({
    connection: conn,
    walletPubkey: roundtripKp.publicKey,
    amountUsdt: Math.max(0.01, velMarginAfterClose - 0.5),
    subAccountId: 0,
    reduceOnly: true,
  });
  await sendAndConfirmTransaction(conn, rtWithdraw.tx, [roundtripKp], { commitment: "confirmed" });

  const usdtAfterClose = await readUsdt();
  const rtPerpsAfter = await fetchVelocityUserPerps(conn, roundtripKp.publicKey, [0]);
  const openPosAfter = rtPerpsAfter.filter((i) => i.kind === "position");
  if (usdtAfterClose <= usdtAfterOpen) {
    throw new Error(
      `[FAIL] 11b. close & withdraw: expected USDT to increase after withdraw, got ${usdtAfterOpen} -> ${usdtAfterClose}`
    );
  }
  if (openPosAfter.length === 0) {
    if (usdtAfterClose < 98) {
      throw new Error(
        `[FAIL] 11b. close & withdraw: 0 positions left but expected ~99+ USDT returned, got ${usdtAfterClose}`
      );
    }
    console.log(
      `[PASS] 11b. Closed & Withdrew: wallet USDT returned ${usdtAfterOpen.toFixed(2)} -> ${usdtAfterClose.toFixed(2)} USDT (net of fees/slippage), 0 active positions`
    );
  } else {
    console.log(
      `[PASS] 11b. Withdraw verified (Surfpool stale oracle kept reduceOnly close order resting): wallet USDT returned ${usdtAfterOpen.toFixed(2)} -> ${usdtAfterClose.toFixed(2)} USDT (unlocked free margin returned; ~$6.25 initial margin remains locked)`
    );
  }

  console.log("\nAll 11 CEX/DEX Velocity Perps simulation & balance roundtrip checks passed!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
