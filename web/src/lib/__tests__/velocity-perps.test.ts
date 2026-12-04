import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  buildCloseVelocityPerpTx,
  buildOpenDriftPerpTx,
  buildWithdrawVelocityUsdtTx,
  computeDriftHedgeQuote,
  decodeVelocityUserPerps,
  encodeCancelPerpOrder,
  encodeFillPerpOrder,
  encodePlaceLimitPerpOrder,
  encodePlaceMarketPerpOrder,
  fetchVelocityUserPerps,
  getDriftDevnetPerpMarketIndex,
  resolveVelocitySubAccountId,
} from "../velocity-perps";

const VELOCITY_PROGRAM_ID = "vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P";
const VELOCITY_STATE_PDA = "2etx5NvPNxeMZ7EfHE6GjJfW2imRYEUANehNS1WB4CVW";
const SOL_PERP_PDA = "FDejXbUrSy6zayBCL5xuk2SXLHZgr8ppfFTLcHbyJorY";
const SPOT_0_PDA = "2QpHj5vzgCdWaGM2KSoGtYJWeSkx24cMyzUDHDrucvRc";
const SPOT_1_PDA = "5MzQRp6hhesVuM3CSAzBfPSNP1WaJyF1ifwkmzcrWLtU";

describe("velocity-perps (Velocity Exchange)", () => {
  it("maps supported perp assets to Velocity Devnet market indexes", () => {
    expect(getDriftDevnetPerpMarketIndex("SOL")).toBe(0);
    expect(getDriftDevnetPerpMarketIndex("BTC")).toBe(1);
    expect(getDriftDevnetPerpMarketIndex("ETH")).toBe(2);
  });

  it("computes liquidation price and hedge recommendation for long and short", () => {
    const longQuote = computeDriftHedgeQuote({
      asset: "SOL",
      side: "long",
      entryPriceUsd: 100,
      leverage: 5,
      collateralUsdc: 20,
    });
    expect(longQuote.notionalUsd).toBe(100);
    expect(longQuote.estimatedLiquidationPriceUsd).toBeCloseTo(83.13, 2);
    expect(longQuote.recommendedOutcome).toBe("no");
    expect(longQuote.recommendedStrikeUsd).toBeGreaterThan(longQuote.estimatedLiquidationPriceUsd);

    const shortQuote = computeDriftHedgeQuote({
      asset: "SOL",
      side: "short",
      entryPriceUsd: 100,
      leverage: 5,
      collateralUsdc: 20,
    });
    expect(shortQuote.estimatedLiquidationPriceUsd).toBeCloseTo(116.88, 2);
    expect(shortQuote.recommendedOutcome).toBe("yes");
    expect(shortQuote.recommendedStrikeUsd).toBeLessThan(shortQuote.estimatedLiquidationPriceUsd);
  });

  it("encodes a 42-byte Velocity place_perp_order MARKET LONG instruction matching SDK", () => {
    const data = encodePlaceMarketPerpOrder({
      direction: "long",
      baseAssetAmount: 100_000_000n, // 0.1 SOL (BASE_PRECISION = 1e9)
      marketIndex: 0,
    });

    expect(data.length).toBe(42);
    expect(data.subarray(0, 8).toString("hex")).toBe("45a15dca787e4cb9");
    expect(data[8]).toBe(0); // OrderType::Market
    expect(data[9]).toBe(1); // MarketType::Perp
    expect(data[10]).toBe(0); // PositionDirection::Long
    expect(data[11]).toBe(0); // userOrderId
    expect(data.readBigUInt64LE(12)).toBe(100_000_000n);
    expect(data.readBigUInt64LE(20)).toBe(0n); // market order price = 0
    expect(data.readUInt16LE(28)).toBe(0); // SOL-PERP marketIndex = 0
    expect(data.toString("hex")).toBe(
      "45a15dca787e4cb90001000000e1f5050000000000000000000000000000000000000000000000000000"
    );
  });

  it("encodes SHORT direction as 1 at byte offset 10", () => {
    const data = encodePlaceMarketPerpOrder({
      direction: "short",
      baseAssetAmount: 500_000_000n,
      marketIndex: 0,
    });
    expect(data[10]).toBe(1);
    expect(data.readBigUInt64LE(12)).toBe(500_000_000n);
  });

  it("builds InitializeUserStats + InitializeUser + USDT Deposit + PlacePerpOrder tx", async () => {
    const wallet = Keypair.generate().publicKey;
    const mockConnection = {
      getAccountInfo: async () => null,
      getTokenAccountBalance: async () => ({ value: { amount: "500000000" } }),
      getLatestBlockhash: async () => ({
        blockhash: PublicKey.default.toBase58(),
        lastValidBlockHeight: 1,
      }),
    } as unknown as Parameters<typeof buildOpenDriftPerpTx>[0]["connection"];

    const { tx, marketIndex, baseAssetAmount } = await buildOpenDriftPerpTx({
      connection: mockConnection,
      walletPubkey: wallet,
      asset: "SOL",
      side: "long",
      notionalUsd: 10,
      entryPriceUsd: 100,
    });

    expect(marketIndex).toBe(0);
    expect(baseAssetAmount).toBe("100000000");
    // InitUserStats + InitUser + USDT Deposit + PlacePerpOrder = 4 ixs
    expect(tx.instructions).toHaveLength(4);

    const velocityIxs = tx.instructions;
    expect(velocityIxs.every((ix) => ix.programId.toBase58() === VELOCITY_PROGRAM_ID)).toBe(true);

    const placeIx = tx.instructions[3];
    const [expectedUserPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user"), wallet.toBuffer(), Buffer.from([0, 0])],
      new PublicKey(VELOCITY_PROGRAM_ID)
    );
    const [expectedUserStatsPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stats"), wallet.toBuffer()],
      new PublicKey(VELOCITY_PROGRAM_ID)
    );
    expect(placeIx.keys.map((k) => k.pubkey.toBase58())).toEqual([
      VELOCITY_STATE_PDA,
      expectedUserPda.toBase58(),
      expectedUserStatsPda.toBase58(),
      wallet.toBase58(),
      "2k3UHX6ehRFzx5fTVvbL6FwXhMjkucjJDL9MuVKLo8TV", // SOL-PERP PythLazer oracle
      "Dai8hT1YRBBm5rBSJUSKcdR11psM55LVAkshbypfC4k4", // dUSDT Spot0 oracle
      "J7Fp8iTKuKdCM7PnzqHXTdTo5Jr7ykAmiDyvpz58GJGZ", // BTC-PERP oracle
      "6wQ5RiQ7usJ3TqYZSiuAPZHrVCeSWNrvace84khDKEmH", // ETH-PERP oracle
      SPOT_0_PDA,
      SPOT_1_PDA,
      SOL_PERP_PDA,
      "7s5WRWA3GahueLNfNb8bbVnHnxCssK5YjGCR3wP6Aa1t", // BTC-PERP PDA
      "Bx7JoyYAmBLDPnEdQsPUEhs2dDu4Ga5PoW5BhhhAcChg", // ETH-PERP PDA
    ]);
    expect(placeIx.data.readUInt8(9)).toBe(1); // Perp
    expect(placeIx.data.readUInt8(10)).toBe(0); // Long
  });

  it("decodes filled PerpPosition and open perp Order from Velocity User buffer", () => {
    const buf = Buffer.alloc(1064 + 32 * 104);
    // Filled SHORT BTC-PERP position at slot 0 (offset 424)
    buf.writeBigInt64LE(-250_000_000n, 424 + 8);
    buf.writeBigInt64LE(15_000_000n, 424 + 32); // $15 notional
    buf.writeUInt16LE(1, 424 + 76); // BTC-PERP

    // Open LONG SOL-PERP order #42 at order slot 0 (offset 1064)
    buf.writeBigUInt64LE(100_000_000n, 1064 + 16);
    buf.writeUInt32LE(42, 1064 + 80);
    buf.writeUInt16LE(0, 1064 + 84);
    buf[1064 + 86] = 1; // Status::Open
    buf[1064 + 88] = 1; // MarketType::Perp
    buf[1064 + 91] = 0; // Long

    const items = decodeVelocityUserPerps(buf);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      kind: "position",
      asset: "BTC",
      marketIndex: 1,
      side: "short",
      sizeUnits: 0.25,
      entryNotionalUsd: 15,
    });
    expect(items[1]).toMatchObject({
      kind: "order",
      asset: "SOL",
      marketIndex: 0,
      side: "long",
      sizeUnits: 0.1,
      orderId: 42,
    });
  });

  it("encodes cancel_order and reduceOnly close payload", () => {
    const cancelData = encodeCancelPerpOrder(42);
    expect(cancelData.length).toBe(13);
    expect(cancelData[8]).toBe(1);
    expect(cancelData.readUInt32LE(9)).toBe(42);

    const closeData = encodePlaceMarketPerpOrder({
      direction: "short",
      baseAssetAmount: 100_000_000n,
      marketIndex: 0,
      reduceOnly: true,
    });
    expect(closeData[10]).toBe(1); // Short
    expect(closeData[30]).toBe(1); // reduceOnly = true
  });

  it("encodes LIMIT LONG and LIMIT SHORT orders with 1e6 price precision and postOnly", () => {
    const limitLong = encodePlaceLimitPerpOrder({
      direction: "long",
      baseAssetAmount: 250_000_000n,
      price: 142_500_000n, // $142.50
      marketIndex: 0,
      postOnly: 1,
    });
    expect(limitLong.length).toBe(42);
    expect(limitLong[8]).toBe(1); // OrderType::Limit
    expect(limitLong[9]).toBe(1); // MarketType::Perp
    expect(limitLong[10]).toBe(0); // Long
    expect(limitLong.readBigUInt64LE(12)).toBe(250_000_000n);
    expect(limitLong.readBigUInt64LE(20)).toBe(142_500_000n);
    expect(limitLong[31]).toBe(1); // MustPostOnly

    const limitShort = encodePlaceLimitPerpOrder({
      direction: "short",
      baseAssetAmount: 100_000_000n,
      price: 95_000_000_000n, // $95,000 BTC
      marketIndex: 1,
      reduceOnly: true,
    });
    expect(limitShort[8]).toBe(1); // OrderType::Limit
    expect(limitShort[10]).toBe(1); // Short
    expect(limitShort.readBigUInt64LE(20)).toBe(95_000_000_000n);
    expect(limitShort.readUInt16LE(28)).toBe(1); // BTC-PERP
    expect(limitShort[30]).toBe(1); // reduceOnly
  });

  it("rejects LIMIT perp order when price is zero or negative", () => {
    expect(() =>
      encodePlaceLimitPerpOrder({
        direction: "long",
        baseAssetAmount: 100_000_000n,
        price: 0n,
        marketIndex: 0,
      })
    ).toThrow("positive price");
  });

  it("builds LIMIT LONG and LIMIT SHORT transactions in buildOpenDriftPerpTx", async () => {
    const wallet = Keypair.generate().publicKey;
    const mockConnection = {
      getAccountInfo: async () => ({ data: Buffer.alloc(0) }),
      getBalance: async () => 500_000_000,
      getLatestBlockhash: async () => ({
        blockhash: PublicKey.default.toBase58(),
        lastValidBlockHeight: 1,
      }),
    } as unknown as Parameters<typeof buildOpenDriftPerpTx>[0]["connection"];

    const { tx: longTx } = await buildOpenDriftPerpTx({
      connection: mockConnection,
      walletPubkey: wallet,
      asset: "SOL",
      side: "long",
      notionalUsd: 20,
      entryPriceUsd: 100,
      orderType: "limit",
      limitPriceUsd: 98.5,
      postOnly: 1,
    });
    const longPlaceIx = longTx.instructions[longTx.instructions.length - 1];
    expect(longPlaceIx.data[8]).toBe(1); // OrderType::Limit
    expect(longPlaceIx.data[10]).toBe(0); // Long
    expect(longPlaceIx.data.readBigUInt64LE(20)).toBe(98_500_000n);

    const { tx: shortTx } = await buildOpenDriftPerpTx({
      connection: mockConnection,
      walletPubkey: wallet,
      asset: "ETH",
      side: "short",
      notionalUsd: 50,
      entryPriceUsd: 2500,
      orderType: "limit",
      limitPriceUsd: 2600,
    });
    const shortPlaceIx = shortTx.instructions[shortTx.instructions.length - 1];
    expect(shortPlaceIx.data[8]).toBe(1); // OrderType::Limit
    expect(shortPlaceIx.data[10]).toBe(1); // Short
    expect(shortPlaceIx.data.readBigUInt64LE(20)).toBe(2_600_000_000n);
    expect(shortPlaceIx.data.readUInt16LE(28)).toBe(2); // ETH-PERP
    // Must include ETH oracle, dUSDT spot0 oracle, AND SOL spot1 oracle (2k3U...)
    const keyStrs = shortPlaceIx.keys.map((k) => k.pubkey.toBase58());
    expect(keyStrs).toContain("6wQ5RiQ7usJ3TqYZSiuAPZHrVCeSWNrvace84khDKEmH");
    expect(keyStrs).toContain("Dai8hT1YRBBm5rBSJUSKcdR11psM55LVAkshbypfC4k4");
    expect(keyStrs).toContain("2k3UHX6ehRFzx5fTVvbL6FwXhMjkucjJDL9MuVKLo8TV");
  });

  it("encodes 14-byte fill_perp_order payload against vAMM", () => {
    const fillData = encodeFillPerpOrder(42);
    expect(fillData.length).toBe(14);
    expect(fillData[8]).toBe(1); // order_id: Some
    expect(fillData.readUInt32LE(9)).toBe(42);
    expect(fillData[13]).toBe(0); // _maker_order_id: None
  });

  it("separates Cross (subAccount 0) and Isolated (subAccount 1) into distinct User PDAs", async () => {
    expect(resolveVelocitySubAccountId(0, "Cross")).toBe(0);
    expect(resolveVelocitySubAccountId(0, "Isolated")).toBe(1);
    expect(resolveVelocitySubAccountId(1, "Isolated")).toBe(1);
    expect(resolveVelocitySubAccountId(2, "Isolated")).toBe(1);

    const wallet = Keypair.generate().publicKey;
    const mockConnection = {
      getAccountInfo: async () => null,
      getBalance: async () => 1_000_000_000,
      getLatestBlockhash: async () => ({
        blockhash: PublicKey.default.toBase58(),
        lastValidBlockHeight: 1,
      }),
    } as unknown as Parameters<typeof buildOpenDriftPerpTx>[0]["connection"];

    const crossRes = await buildOpenDriftPerpTx({
      connection: mockConnection,
      walletPubkey: wallet,
      asset: "SOL",
      side: "long",
      notionalUsd: 20,
      entryPriceUsd: 100,
      marginMode: "Cross",
    });
    const isoRes = await buildOpenDriftPerpTx({
      connection: mockConnection,
      walletPubkey: wallet,
      asset: "SOL",
      side: "long",
      notionalUsd: 20,
      entryPriceUsd: 100,
      marginMode: "Isolated",
    });

    expect(crossRes.subAccountId).toBe(0);
    expect(isoRes.subAccountId).toBe(1);

    const crossPlaceIx = crossRes.tx.instructions[crossRes.tx.instructions.length - 1];
    const isoPlaceIx = isoRes.tx.instructions[isoRes.tx.instructions.length - 1];
    // key[1] is the User PDA for PlaceAndTakePerpOrder
    expect(crossPlaceIx.keys[1].pubkey.toBase58()).not.toBe(
      isoPlaceIx.keys[1].pubkey.toBase58()
    );
  });

  it("keeps active Cross Long position separate from a newly opened Limit order", () => {
    const buf = Buffer.alloc(4496);
    // Active Cross Long SOL-PERP position at slot 0 (offset 424)
    buf.writeBigInt64LE(500_000_000n, 424 + 8); // +0.5 SOL
    buf.writeBigInt64LE(-50_000_000n, 424 + 32); // $50 entry notional
    buf.writeUInt16LE(0, 424 + 76); // SOL-PERP

    // Open Limit Long order at slot 0 (offset 1064)
    buf.writeBigUInt64LE(250_000_000n, 1064 + 16); // 0.25 SOL
    buf.writeUInt32LE(77, 1064 + 80); // orderId 77
    buf.writeUInt16LE(0, 1064 + 84); // SOL-PERP
    buf[1064 + 86] = 1; // Status::Open
    buf[1064 + 87] = 1; // OrderType::Limit
    buf[1064 + 88] = 1; // MarketType::Perp
    buf[1064 + 91] = 0; // Long

    const items = decodeVelocityUserPerps(buf, 0);
    const positions = items.filter((i) => i.kind === "position");
    const orders = items.filter((i) => i.kind === "order");

    expect(positions).toHaveLength(1);
    expect(positions[0].marginMode).toBe("Cross");
    expect(positions[0].sizeUnits).toBeCloseTo(0.5);

    expect(orders).toHaveLength(1);
    expect(orders[0].orderId).toBe(77);
    expect(orders[0].marginMode).toBe("Cross");
    expect(orders[0].sizeUnits).toBeCloseTo(0.25);
  });

  it("fetches Cross and Isolated subaccounts simultaneously without merging", async () => {
    const wallet = Keypair.generate().publicKey;
    const crossBuf = Buffer.alloc(4496);
    crossBuf.writeBigInt64LE(400_000_000n, 424 + 8); // Cross Long 0.4 SOL
    crossBuf.writeUInt16LE(0, 424 + 76);

    const isoBuf = Buffer.alloc(4496);
    isoBuf.writeBigInt64LE(200_000_000n, 424 + 8); // Isolated Long 0.2 SOL
    isoBuf.writeUInt16LE(0, 424 + 76);

    const mockConnection = {
      getMultipleAccountsInfo: async () => [{ data: crossBuf }, { data: isoBuf }],
    } as unknown as Parameters<typeof fetchVelocityUserPerps>[0];

    const items = await fetchVelocityUserPerps(mockConnection, wallet);
    expect(items).toHaveLength(2);
    expect(items[0].marginMode).toBe("Cross");
    expect(items[0].subAccountId).toBe(0);
    expect(items[0].sizeUnits).toBeCloseTo(0.4);
    expect(items[1].marginMode).toBe("Isolated");
    expect(items[1].subAccountId).toBe(1);
    expect(items[1].sizeUnits).toBeCloseTo(0.2);
  });

  it("targets the Isolated subaccount PDA when closing an Isolated position", async () => {
    const wallet = Keypair.generate().publicKey;
    const mockConnection = {
      getLatestBlockhash: async () => ({
        blockhash: PublicKey.default.toBase58(),
        lastValidBlockHeight: 1,
      }),
    } as unknown as Parameters<typeof buildCloseVelocityPerpTx>[0]["connection"];

    const { tx } = await buildCloseVelocityPerpTx({
      connection: mockConnection,
      walletPubkey: wallet,
      item: {
        kind: "position",
        asset: "SOL",
        marketIndex: 0,
        subAccountId: 1,
        marginMode: "Isolated",
        side: "long",
        baseAssetAmount: 200_000_000n,
        sizeUnits: 0.2,
      },
    });
    const closeIx = tx.instructions[tx.instructions.length - 1];
    expect(closeIx.data[30]).toBe(1); // reduceOnly = true
    expect(closeIx.data[10]).toBe(1); // Short to close Long
  });

  it("deposits $25x5x USDT margin from 100 USDT and builds exact USDT withdraw on close", async () => {
    const wallet = Keypair.generate().publicKey;
    const mockConnection = {
      getAccountInfo: async () => null,
      getTokenAccountBalance: async () => ({ value: { amount: "100000000" } }), // 100 USDT
      getLatestBlockhash: async () => ({
        blockhash: PublicKey.default.toBase58(),
        lastValidBlockHeight: 1,
      }),
    } as unknown as Parameters<typeof buildOpenDriftPerpTx>[0]["connection"];

    const { tx: openTx } = await buildOpenDriftPerpTx({
      connection: mockConnection,
      walletPubkey: wallet,
      asset: "SOL",
      side: "long",
      notionalUsd: 125, // $25 x 5x
      entryPriceUsd: 100,
      collateralUsdc: 25,
      marginMode: "Cross",
    });

    const depositIx = openTx.instructions[2];
    const depositedRaw = depositIx.data.readBigUInt64LE(10);
    // $25 * 1.15 buffer = 28.75 USDT -> remaining available in wallet = 71.25 USDT
    expect(Number(depositedRaw) / 1e6).toBeCloseTo(28.75, 2);
    expect(100 - Number(depositedRaw) / 1e6).toBeCloseTo(71.25, 2);

    const { tx: withdrawTx } = await buildWithdrawVelocityUsdtTx({
      connection: mockConnection,
      walletPubkey: wallet,
      amountUsdt: Number(depositedRaw) / 1e6,
      subAccountId: 0,
    });
    const withdrawIx = withdrawTx.instructions[1];
    expect(withdrawIx.data.readUInt16LE(8)).toBe(0); // SpotMarket 0 (USDT)
    expect(withdrawIx.data.readBigUInt64LE(10)).toBe(depositedRaw);
  });
});
