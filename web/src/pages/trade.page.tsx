import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { useWallet } from "@solana/wallet-adapter-react";
import { usePollarAuth } from "../components/layout/PollarAuthBridge";
import { getTradingKeypair, isSurfpoolRpc, touchTradingSession } from "../lib/tradingAccount";
import {
  assertTradingAccountSolBalance,
  executePmAmmClaimWinningsWithKeypair,
  executePmAmmSwapWithKeypair,
  MIN_PM_AMM_SOL_LAMPORTS,
  topUpTradingAccountSolFromMainWallet,
} from "../lib/pmAmmExec";
import { parseSolanaTxError } from "../lib/solanaErrors";
import { executePerpWithShield, ShieldExecutionError } from "../lib/executePerpWithShield";
import { useToastStore } from "../store/useToastStore";
import { useAppStore } from "../store/useAppStore";
import {
  buildCancelConditionalOrderTx,
  buildPlaceConditionalOrderTx,
  buildWithdrawVaultTx,
  deriveConditionalOrderPda,
} from "../lib/trea-core";
import {
  buildAtomicPerpHedgeTx,
  buildRegisterHedgePolicyTx,
  fetchMarketRulesMap,
  type MarketRuleInfo,
} from "../lib/trea-hedge";
import { fetchIndexedOrderHistory, recordOrderHistory } from "../lib/supabase";
import {
  fetchCoinGeckoOhlc,
  fetchCoinGeckoPerpOrderBook,
  fetchCoinGeckoSpotPrices,
  type CoinGeckoPerpBook,
} from "../lib/coingecko";
import {
  buildOrderBookFromCompositePrice,
  calculateCompositePrice,
  subscribePythProxyStream,
  type PriceQuote,
} from "../lib/multi-price";
import { type LiveTradeTick } from "../components/trade/OrderBookPanel";
import { ROUTES } from "../router";
import { Group, Panel, useDefaultLayout } from "react-resizable-panels";
import { ResizeHandle } from "../components/ui/ResizeHandle";
import { CoinGeckoAttribution } from "../components/ui/CoinGeckoAttribution";
import {
  TokenTradingChart,
  type ChartOpenOrder,
  type TokenChartCandle,
} from "../components/trade/TokenTradingChart";
import { OutcomeTradeCard } from "../components/outcomes/OutcomeTradeCard";
import { OutcomeLiveChartPanel } from "../components/outcomes/OutcomeLiveChartPanel";
import {
  AccountMarginSidebar,
  OrderBookPanel,
  PerpOrderTicket,
  PositionsOrdersTable,
  TokenTickerHeader,
  type UserOutcomeItem,
} from "../components/trade";
import {
  PM_AMM_COLLATERAL_MINT,
  PM_AMM_PROGRAM_ID,
  PYTH_EQUITY_FEEDS,
  PYTH_FEEDS,
  SOLANA_RPC_URL,
  SOLANA_WS_URL,
  getExplorerTxUrl,
} from "../config";
import { confirmSignature } from "../lib/confirmTx";
import {
  buildCloseVelocityPerpTx,
  buildFillVelocityPerpOrderTx,
  buildOpenDriftPerpTx,
  computeDriftHedgeQuote,
  fetchVelocityDepositedUsdt,
  fetchVelocityUserPerps,
  fetchVelocityOraclePrice,
  type ActivePerpItem,
  type SupportedPerpAsset,
} from "../lib/velocity-perps";
import type { OrderHistoryItem } from "../components/trade/PerpOrderHistoryCard";
import {
  decodeMarketName,
  fetchAllPmAmmMarkets,
  fetchOnChainClockSeconds,
  isMarketTradeable,
  marketState,
  minOutput,
  quoteSwap,
  type MarketListItem,
} from "../lib/predictive";
import { OutcomeCard } from "../components/outcomes/OutcomeCard";
import type { PaperTrade } from "../types";

interface TokenDetailViewProps {
  symbol: string;
  mainWalletAddress: string;
  paperTrades: PaperTrade[];
  onBack: () => void;
  onSelectToken: (symbol: string) => void;
  onSendPrompt: (prompt: string) => void;
}

const READONLY_WALLET = {
  publicKey: PublicKey.default,
  signTransaction: async <T,>(tx: T) => tx,
  signAllTransactions: async <T,>(txs: T[]) => txs,
} as unknown as Wallet;

function normalizeTokenSelection(rawSymbol: string): {
  displaySymbol: string;
  perpAsset: SupportedPerpAsset;
  equityAsset: keyof typeof PYTH_EQUITY_FEEDS | null;
  feedId: string;
  oracleLabel: string;
} {
  const upper = rawSymbol.toUpperCase().replace(/-PERP$/i, "").replace(/X$/i, "");
  if (upper === "NVDA" || upper === "TSLA" || upper === "AAPL") {
    const eq = upper as keyof typeof PYTH_EQUITY_FEEDS;
    return {
      displaySymbol: PYTH_EQUITY_FEEDS[eq].ticker,
      perpAsset: "SOL",
      equityAsset: eq,
      feedId: PYTH_EQUITY_FEEDS[eq].feedId,
      oracleLabel: PYTH_EQUITY_FEEDS[eq].feedId,
    };
  }
  const perp: SupportedPerpAsset = upper === "BTC" || upper === "ETH" ? upper : "SOL";
  return {
    displaySymbol: `${perp}-PERP`,
    perpAsset: perp,
    equityAsset: null,
    feedId: PYTH_FEEDS[perp].feedId,
    oracleLabel: PYTH_FEEDS[perp].feedId,
  };
}

function buildAnchorCandles(anchorPrice: number, interval: string, count = 90): TokenChartCandle[] {
  const safe = anchorPrice > 0 ? anchorPrice : 100;
  const stepSec =
    interval === "30m"
      ? 1800
      : interval === "1d"
      ? 86400
      : interval === "4h"
      ? 14400
      : interval === "1m"
      ? 60
      : interval === "5m"
      ? 300
      : interval === "15m"
      ? 900
      : 3600;
  const nowSec = Math.floor(Date.now() / 1000);
  const candles: TokenChartCandle[] = [];
  let prev = safe * 0.985;
  for (let i = 0; i < count; i++) {
    const t = nowSec - (count - 1 - i) * stepSec;
    const progress = i / (count - 1);
    const target = safe * (0.985 + 0.015 * progress);
    const wave = Math.sin(i * 0.45) * safe * 0.004 + Math.cos(i * 0.21) * safe * 0.0025;
    const open = prev;
    const close = i === count - 1 ? safe : Number((target + wave).toFixed(4));
    const spread = Math.max(Math.abs(close - open) * 0.6, safe * 0.0018);
    const high = Number((Math.max(open, close) + spread).toFixed(4));
    const low = Number((Math.min(open, close) - spread).toFixed(4));
    candles.push({
      time: t,
      open,
      high,
      low,
      close,
      volume: Number((12 + Math.abs(Math.sin(i * 0.8)) * 45).toFixed(2)),
    });
    prev = close;
  }
  return candles;
}

export function TokenDetailView({
  symbol,
  mainWalletAddress,
  onBack,
  onSelectToken,
}: TokenDetailViewProps) {
  const rrNavigate = useNavigate();
  const wallet = useWallet();
  const pollarAuth = usePollarAuth();
  const effectiveAddress =
    wallet.publicKey?.toBase58() || pollarAuth.solanaAddress || mainWalletAddress || "";

  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  );
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const { defaultLayout: verticalLayout, onLayoutChanged: onVerticalLayoutChanged } = useDefaultLayout({
    id: "trea-trade-vertical",
    storage: localStorage,
  });
  const { defaultLayout: topLayout, onLayoutChanged: onTopLayoutChanged } = useDefaultLayout({
    id: "trea-trade-top",
    storage: localStorage,
  });
  const { defaultLayout: bottomLayout, onLayoutChanged: onBottomLayoutChanged } = useDefaultLayout({
    id: "trea-trade-bottom",
    storage: localStorage,
  });

  const connection = useMemo(
    () => new Connection(SOLANA_RPC_URL, { commitment: "confirmed", wsEndpoint: SOLANA_WS_URL }),
    []
  );

  const sel = useMemo(() => normalizeTokenSelection(symbol), [symbol]);
  const [interval, setIntervalStr] = useState<string>("4h");
  const [livePrice, setLivePrice] = useState<number>(sel.perpAsset === "BTC" ? 90000 : sel.perpAsset === "ETH" ? 3000 : 140);
  const [markPrices, setMarkPrices] = useState<Record<string, number>>({});
  const [candles, setCandles] = useState<TokenChartCandle[]>([]);
  const [copied, setCopied] = useState(false);

  const [side, setSide] = useState<"long" | "short">("long");
  const [leverage, setLeverage] = useState<number>(5);
  const [collateralUsdc, setCollateralUsdc] = useState<number>(25);
  const [sizePct, setSizePct] = useState<number>(25);
  const [hedgeEnabled, setHedgeEnabled] = useState<boolean>(false);
  const [hedgeAmountMusdc, setHedgeAmountMusdc] = useState<number>(10);

  const [markets, setMarkets] = useState<MarketListItem[]>([]);
  const [onChainNowSec, setOnChainNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));
  const [marketRulesMap, setMarketRulesMap] = useState<Map<string, MarketRuleInfo>>(new Map());
  const [selectedMarketKey, setSelectedMarketKey] = useState<string>("");
  const [hedgeSideOverride, setHedgeSideOverride] = useState<"yes" | "no" | null>(null);
  const [hedgeManualPick, setHedgeManualPick] = useState<boolean>(false);
  const [activePerps, setActivePerps] = useState<ActivePerpItem[]>([]);
  const [velocityUsdt, setVelocityUsdt] = useState<number>(0);
  const [velocityHistory, setVelocityHistory] = useState<OrderHistoryItem[]>([]);
  const closedPermitIdsRef = useRef<Set<number>>(new Set());
  const [userOutcomes, setUserOutcomes] = useState<UserOutcomeItem[]>([]);
  const [bookTab, setBookTab] = useState<"book" | "trades">("book");
  const [cgBook, setCgBook] = useState<CoinGeckoPerpBook | null>(null);
  const [cgSpotPrice, setCgSpotPrice] = useState<number | null>(null);
  const [oraclePrice, setOraclePrice] = useState<number | null>(null);
  const [nSigFigs, setNSigFigs] = useState<number>(4);
  const [selectedBookPrice, setSelectedBookPrice] = useState<{
    price: number;
    decimals: number;
    nonce: number;
  } | null>(null);
  const [liveTrades, setLiveTrades] = useState<LiveTradeTick[]>([]);
  const [pythConnected, setPythConnected] = useState<boolean>(false);
  const livePriceRef = useRef<number>(livePrice);
  const nSigFigsRef = useRef<number>(nSigFigs);
  const latestVelRef = useRef<number | null>(null);
  const latestCgRef = useRef<number | null>(null);

  useEffect(() => {
    livePriceRef.current = livePrice;
  }, [livePrice]);

  useEffect(() => {
    nSigFigsRef.current = nSigFigs;
  }, [nSigFigs]);
  const [selectedOutcomeSymbol, setSelectedOutcomeSymbol] = useState<string | null>(
    symbol.startsWith("OUT:") ? symbol : null
  );
  const [outcomeSide, setOutcomeSide] = useState<"yes" | "no">("yes");
  const [outcomeTradeTab, setOutcomeTradeTab] = useState<"buy" | "sell">("buy");
  const [outcomeAmount, setOutcomeAmount] = useState<number>(10);
  const [outcomeSlippageBps, setOutcomeSlippageBps] = useState<number>(500);

  const showToast = useToastStore((s) => s.showToast);
  const {
    walletBalance,
    agentWallet,
    setWalletBalance,
    setAgentWallet,
    tradeBottomTab: bottomTab,
    setTradeBottomTab: setBottomTab,
    sessionVersion,
    bumpSessionVersion,
    ticketPrefill,
    setTicketPrefill,
  } = useAppStore();
  useEffect(() => {
    if (!ticketPrefill) return;
    setSide(ticketPrefill.side);
    if (typeof ticketPrefill.leverage === "number" && ticketPrefill.leverage >= 1) {
      setLeverage(ticketPrefill.leverage);
    }
    if (typeof ticketPrefill.collateralUsdc === "number" && ticketPrefill.collateralUsdc > 0) {
      setCollateralUsdc(ticketPrefill.collateralUsdc);
    }
    if (typeof ticketPrefill.hedgeAmountMusdc === "number" && ticketPrefill.hedgeAmountMusdc > 0) {
      setHedgeEnabled(true);
      setHedgeAmountMusdc(ticketPrefill.hedgeAmountMusdc);
    }
    if (ticketPrefill.pmMarketPubkey) {
      setSelectedMarketKey(ticketPrefill.pmMarketPubkey);
      setHedgeManualPick(true);
    }
    setTicketPrefill(null);
  }, [ticketPrefill, setTicketPrefill]);

  const [submitting, setSubmitting] = useState(false);
  const [toppingUpSol, setToppingUpSol] = useState(false);
  const [closingKey, setClosingKey] = useState<string | null>(null);
  const [fillingKey, setFillingKey] = useState<string | null>(null);

  const tradingKeypair = useMemo(() => {
    if (!effectiveAddress) return null;
    try {
      return getTradingKeypair(effectiveAddress);
    } catch {
      return null;
    }
  }, [effectiveAddress, sessionVersion]);

  const resolveActiveTradingKeypair = async () => {
    if (!effectiveAddress) {
      throw new Error("Connect a Solana wallet first.");
    }
    const kp = getTradingKeypair(effectiveAddress);
    if (!kp) {
      throw new Error("Trading session locked. Click 'Establish Connection' first.");
    }
    touchTradingSession(effectiveAddress);
    return kp;
  };

  const pmAmmClient = useMemo(() => {
    const signerWallet = tradingKeypair
      ? ({
          publicKey: tradingKeypair.publicKey,
          signTransaction: async <T extends { partialSign?: (...args: any[]) => void; sign?: (...args: any[]) => void }>(tx: T) => {
            if ("version" in tx && typeof tx.sign === "function") {
              tx.sign([tradingKeypair]);
            } else if (typeof tx.partialSign === "function") {
              tx.partialSign(tradingKeypair);
            }
            return tx;
          },
          signAllTransactions: async <T extends { partialSign?: (...args: any[]) => void; sign?: (...args: any[]) => void }>(txs: T[]) => {
            for (const tx of txs) {
              if ("version" in tx && typeof tx.sign === "function") {
                tx.sign([tradingKeypair]);
              } else if (typeof tx.partialSign === "function") {
                tx.partialSign(tradingKeypair);
              }
            }
            return txs;
          },
        } as unknown as Wallet)
      : READONLY_WALLET;
    const provider = new AnchorProvider(connection, signerWallet, { commitment: "confirmed" });
    return PmAmmClient.fromProvider(provider, new PublicKey(PM_AMM_PROGRAM_ID), new PublicKey(PM_AMM_COLLATERAL_MINT));
  }, [connection, tradingKeypair]);

  const loadData = useCallback(async () => {
    const userPubkey =
      tradingKeypair?.publicKey ??
      (agentWallet?.agentAddress ? new PublicKey(agentWallet.agentAddress) : null);

    Promise.all([
      fetchCoinGeckoPerpOrderBook(sel.perpAsset).catch(() => null),
      fetchCoinGeckoOhlc(sel.perpAsset, interval).catch(() => null),
      fetchCoinGeckoSpotPrices().catch(() => ({})),
      fetchVelocityOraclePrice(connection, sel.perpAsset).catch(() => null),
    ]).then(([cgBookRes, cgOhlc, spotPrices, velOracle]) => {
      const nextMarks: Record<string, number> = { ...spotPrices };
      if (velOracle != null && velOracle > 0) {
        setOraclePrice(velOracle);
      } else if (cgBookRes?.indexPrice && cgBookRes.indexPrice > 0) {
        setOraclePrice(cgBookRes.indexPrice);
      } else {
        setOraclePrice(null);
      }
      if (cgBookRes) {
        setCgBook(cgBookRes);
        if (cgBookRes.lastPrice > 0) {
          setLivePrice(cgBookRes.lastPrice);
          nextMarks[sel.perpAsset] = cgBookRes.lastPrice;
        }
      }
      if (Object.keys(nextMarks).length > 0) {
        setMarkPrices((prev) => ({ ...prev, ...nextMarks }));
      }
      setCandles(cgOhlc ?? []);
    });

    if (userPubkey) {
      connection
        .getBalance(userPubkey, "confirmed")
        .then((lamports) => {
          const sol = lamports / 1_000_000_000;
          if (agentWallet) {
            setAgentWallet({
              ...agentWallet,
              balance: {
                sol,
                usdc: agentWallet.balance?.usdc ?? 0,
                isLiveRpc: true,
              },
            });
          }
        })
        .catch(() => {});
    }

    const [mListRes, rulesMapRes, perpsList, indexedHist, velUsdt, chainNow] = await Promise.all([
      fetchAllPmAmmMarkets(pmAmmClient)
        .then((v) => ({ ok: true as const, value: v }))
        .catch(() => ({ ok: false as const })),
      fetchMarketRulesMap(connection)
        .then((v) => ({ ok: true as const, value: v }))
        .catch(() => ({ ok: false as const })),
      userPubkey ? fetchVelocityUserPerps(connection, userPubkey).catch(() => []) : Promise.resolve([]),
      userPubkey ? fetchIndexedOrderHistory(userPubkey.toBase58()).catch(() => []) : Promise.resolve([]),
      userPubkey ? fetchVelocityDepositedUsdt(connection, userPubkey).catch(() => 0) : Promise.resolve(0),
      fetchOnChainClockSeconds(connection),
    ]);
    setOnChainNowSec(chainNow);
    if (rulesMapRes.ok) {
      setMarketRulesMap(rulesMapRes.value);
    }
    setVelocityUsdt(velUsdt);
    setVelocityHistory(indexedHist);

    const mList = mListRes.ok ? mListRes.value : [];
    const nonExpiredMkts = mListRes.ok
      ? (() => {
          const activeMkts = mList.filter((m) => isMarketTradeable(m.account, chainNow));
          return activeMkts.length > 0
            ? activeMkts
            : mList.filter((m) => {
                const st = marketState(m.account, chainNow);
                return !st.resolved && !st.expired;
              });
        })()
      : null;
    if (nonExpiredMkts) {
      setMarkets(nonExpiredMkts);
    }
    setActivePerps([
      ...perpsList,
    ]);

    if (mList.length > 0) {
      const ownersToScan = [tradingKeypair?.publicKey, wallet.publicKey].filter(
        (pk, idx, arr): pk is PublicKey =>
          Boolean(pk) && arr.findIndex((x) => x?.toBase58() === pk?.toBase58()) === idx
      );
      const mintBalances = new Map<string, number>();
      const tokenResults = await Promise.all(
        ownersToScan.map((ownerPk) =>
          connection
            .getParsedTokenAccountsByOwner(ownerPk, { programId: TOKEN_PROGRAM_ID })
            .catch(() => ({ value: [] as any[] }))
        )
      );
      for (const res of tokenResults) {
        for (const acc of res.value) {
          const parsed = acc.account.data?.parsed?.info;
          if (parsed?.mint && parsed?.tokenAmount?.uiAmount) {
            const prev = mintBalances.get(parsed.mint) ?? 0;
            mintBalances.set(parsed.mint, prev + Number(parsed.tokenAmount.uiAmount));
          }
        }
      }

      const outcomesList: UserOutcomeItem[] = [];
      for (const m of mList) {
        const yesBal = mintBalances.get(m.account.yesMint.toBase58()) || 0;
        const noBal = mintBalances.get(m.account.noMint.toBase58()) || 0;
        if (yesBal > 0.001 || noBal > 0.001) {
          outcomesList.push({
            market: m,
            yesBalance: yesBal,
            noBalance: noBal,
            resolved: marketState(m.account).resolved,
          });
        }
      }
      setUserOutcomes(outcomesList);
    }
    if (nonExpiredMkts) {
      const selectedIsActive = nonExpiredMkts.some((m) => m.publicKey.toBase58() === selectedMarketKey);
      if ((!selectedMarketKey || !selectedIsActive) && nonExpiredMkts[0]) {
        setSelectedMarketKey(nonExpiredMkts[0].publicKey.toBase58());
      }
    }
  }, [sel.feedId, interval, pmAmmClient, connection, effectiveAddress, selectedMarketKey]);

  useEffect(() => {
    loadData();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") loadData();
    }, 15000);
    return () => clearInterval(timer);
  }, [loadData]);

  // Real-time Pyth Hermes SSE stream + 5s Velocity/CoinGecko anchor polling with anti-spike calculation
  useEffect(() => {
    let active = true;
    latestVelRef.current = null;
    latestCgRef.current = null;
    setLiveTrades([]);

    const applyComposite = (pythQuote?: PriceQuote, callId?: string) => {
      if (!active) return;
      const quotes: PriceQuote[] = [];
      if (pythQuote) quotes.push(pythQuote);
      if (latestVelRef.current && latestVelRef.current > 0) {
        quotes.push({ source: "velocity", price: latestVelRef.current });
      }
      if (latestCgRef.current && latestCgRef.current > 0) {
        quotes.push({ source: "coingecko", price: latestCgRef.current });
      }
      const composite = calculateCompositePrice(quotes, {
        prevPrice: livePriceRef.current > 0 ? livePriceRef.current : undefined,
      });
      if (!composite || composite.price <= 0) return;

      const prevP = livePriceRef.current;
      const nextPrice = Number(composite.price.toFixed(4));
      livePriceRef.current = nextPrice;
      setLivePrice(nextPrice);

      setCgBook((prev) =>
        buildOrderBookFromCompositePrice({
          symbol: prev?.symbol || `${sel.perpAsset}-USD`,
          price: nextPrice,
          confidenceUsd: composite.confidenceUsd,
          nSigFigs: nSigFigsRef.current,
          volume24hUsd: prev?.volume24hUsd,
          fundingRate: prev?.fundingRate,
          openInterestUsd: prev?.openInterestUsd,
          h24ChangePct: prev?.h24ChangePct,
          callId: callId || prev?.callId,
        })
      );

      setCandles((prev) => {
        if (prev.length === 0) return prev;
        const last = prev[prev.length - 1];
        return [
          ...prev.slice(0, -1),
          {
            ...last,
            high: Math.max(last.high, nextPrice),
            low: Math.min(last.low, nextPrice),
            close: nextPrice,
          },
        ];
      });

      setMarkPrices((prev) => ({ ...prev, [sel.perpAsset]: nextPrice }));

      if (prevP > 0 && Math.abs(nextPrice - prevP) > 0) {
        const tickSize = Number((0.05 + (Math.abs(nextPrice - prevP) * 10) % 2.5).toFixed(3));
        setLiveTrades((prev) => [
          {
            px: nextPrice,
            sz: tickSize,
            side: nextPrice >= prevP ? "B" : "A",
            time: Date.now(),
          },
          ...prev.slice(0, 29),
        ]);
      }
    };

    const unsubPyth = subscribePythProxyStream(
      [sel.perpAsset],
      (tick) => {
        applyComposite(
          {
            source: "pyth",
            price: tick.price,
            confidenceUsd: tick.confidenceUsd,
            timestampMs: tick.publishTimeMs,
          },
          tick.callId
        );
      },
      setPythConnected
    );

    const pollAnchors = async () => {
      const [velOracle, spotPrices] = await Promise.all([
        fetchVelocityOraclePrice(connection, sel.perpAsset).catch(() => null),
        fetchCoinGeckoSpotPrices().catch(() => ({} as Record<string, number>)),
      ]);
      if (!active) return;

      if (velOracle != null && velOracle > 0) {
        latestVelRef.current = velOracle;
        setOraclePrice(velOracle);
      }
      const cgSpot = spotPrices[sel.perpAsset];
      if (cgSpot != null && cgSpot > 0) {
        latestCgRef.current = cgSpot;
        setCgSpotPrice(cgSpot);
      }
      if (Object.keys(spotPrices).length > 0) {
        setMarkPrices((prev) => ({ ...prev, ...spotPrices }));
      }
      applyComposite();
    };

    pollAnchors();
    const anchorTimer = setInterval(() => {
      if (document.visibilityState === "visible") pollAnchors();
    }, 5000);
    return () => {
      active = false;
      unsubPyth();
      clearInterval(anchorTimer);
    };
  }, [sel.perpAsset, connection]);

  const quote = useMemo(
    () =>
      computeDriftHedgeQuote({
        asset: sel.perpAsset,
        side,
        entryPriceUsd: livePrice,
        leverage,
        collateralUsdc,
      }),
    [sel.perpAsset, side, livePrice, leverage, collateralUsdc]
  );

  const { liquidationGuardMarkets, eventCatalystMarkets } = useMemo(() => {
    const liq: Array<{ key: string; title: string; subtitle?: string; market: MarketListItem; rule: MarketRuleInfo }> = [];
    const evt: Array<{ key: string; title: string; subtitle?: string; market: MarketListItem; rule?: MarketRuleInfo }> = [];
    for (const m of markets) {
      if (!isMarketTradeable(m.account, onChainNowSec)) continue;
      const key = m.publicKey.toBase58();
      const title = decodeMarketName(m.account.name as any, key.slice(0, 8));
      const rule = marketRulesMap.get(key);
      const st = marketState(m.account, onChainNowSec);
      const depthUsd = (st.x + st.y) / 2_000_000;
      if (rule && (rule.ruleKind === 0 || rule.ruleKind === 1) && rule.targetPriceUsd > 0) {
        if (rule.asset !== sel.perpAsset) continue;
        liq.push({
          key,
          title,
          subtitle: `$${rule.targetPriceUsd.toLocaleString("en-US")} · $${depthUsd.toFixed(0)} LP`,
          market: m,
          rule,
        });
      } else {
        evt.push({
          key,
          title,
          subtitle: `${rule?.ruleKind === 2 ? "zkTLS" : "pm-AMM"} · $${depthUsd.toFixed(0)} LP`,
          market: m,
          rule,
        });
      }
    }
    return { liquidationGuardMarkets: liq, eventCatalystMarkets: evt };
  }, [markets, marketRulesMap, onChainNowSec, sel.perpAsset]);

  // Auto-select closest Price-Threshold market to liquidation price when Protection is checked
  useEffect(() => {
    if (!hedgeEnabled || hedgeManualPick) return;
    if (liquidationGuardMarkets.length === 0) {
      if (selectedMarketKey) {
        setSelectedMarketKey("");
        setHedgeSideOverride(null);
      }
      return;
    }
    const targetLiq = quote.estimatedLiquidationPriceUsd || livePrice;
    let best = liquidationGuardMarkets[0];
    let bestDiff = Math.abs(best.rule.targetPriceUsd - targetLiq);
    for (const item of liquidationGuardMarkets.slice(1)) {
      const diff = Math.abs(item.rule.targetPriceUsd - targetLiq);
      if (diff < bestDiff) {
        best = item;
        bestDiff = diff;
      }
    }
    if (best && best.key !== selectedMarketKey) {
      setSelectedMarketKey(best.key);
      setHedgeSideOverride(null);
    }
  }, [hedgeEnabled, hedgeManualPick, liquidationGuardMarkets, quote.estimatedLiquidationPriceUsd, livePrice, selectedMarketKey]);

  const selectedMarket = useMemo(
    () => markets.find((m) => m.publicKey.toBase58() === selectedMarketKey && isMarketTradeable(m.account, onChainNowSec)) ?? null,
    [markets, selectedMarketKey, onChainNowSec]
  );

  const selectedMarketRule = useMemo(
    () => (selectedMarket ? marketRulesMap.get(selectedMarket.publicKey.toBase58()) : undefined),
    [selectedMarket, marketRulesMap]
  );

  const isSelectedLiquidationGuard = Boolean(
    selectedMarketRule && (selectedMarketRule.ruleKind === 0 || selectedMarketRule.ruleKind === 1)
  );

  const effectiveHedgeSide: "yes" | "no" = useMemo(() => {
    if (hedgeSideOverride) return hedgeSideOverride;
    if (selectedMarketRule && (selectedMarketRule.ruleKind === 0 || selectedMarketRule.ruleKind === 1)) {
      if (side === "long") return selectedMarketRule.isGreaterOrEqual ? "no" : "yes";
      return selectedMarketRule.isGreaterOrEqual ? "yes" : "no";
    }
    return quote.recommendedOutcome;
  }, [hedgeSideOverride, selectedMarketRule, side, quote.recommendedOutcome]);

  const hedgeQuote = useMemo(() => {
    if (!selectedMarket || hedgeAmountMusdc <= 0) return null;
    const rawIn = Math.round(hedgeAmountMusdc * 1_000_000);
    try {
      return quoteSwap(
        selectedMarket.account,
        effectiveHedgeSide === "yes" ? "usdcToYes" : "usdcToNo",
        rawIn,
        onChainNowSec
      );
    } catch {
      return null;
    }
  }, [selectedMarket, hedgeAmountMusdc, effectiveHedgeSide, onChainNowSec]);

  const orderBookRows = useMemo(() => {
    if (cgBook) {
      return { asks: cgBook.asks, bids: cgBook.bids, spread: cgBook.spreadUsd, spreadPct: 0 };
    }
    return { asks: [], bids: [], spread: 0, spreadPct: 0 };
  }, [cgBook]);

  const handlePlaceOrder = async (opts?: {
    orderType: "market" | "limit";
    orderTypeCode?: number;
    limitPriceUsd?: number;
    tpPriceUsd?: number;
    slPriceUsd?: number;
    reduceOnly?: boolean;
    marginMode?: "Cross" | "Isolated";
    postOnly?: 0 | 1 | 2 | 3;
  }) => {
    const solUsd = sel.perpAsset === "SOL" ? livePrice : 140;
    const freeVelUsdt =
      filledPositions.length === 0
        ? velocityUsdt
        : Math.max(
            0,
            velocityUsdt -
              filledPositions.reduce(
                (acc, pos) =>
                  acc + (pos.entryNotionalUsd ?? pos.sizeUnits * (markPrices[pos.asset] ?? 0)) * 0.2,
                0
              )
          );
    const availUsdc =
      (agentWallet?.splBalances?.usdc ?? walletBalance?.usdc ?? 0) +
      (agentWallet?.splBalances?.usdt ?? walletBalance?.usdt ?? 0) +
      freeVelUsdt;
    const maxMarginUsd = availUsdc;
    if (!sel.equityAsset && collateralUsdc > maxMarginUsd) {
      showToast({
        variant: "error",
        title: "Insufficient Collateral",
        message: `Order margin ($${collateralUsdc.toFixed(2)}) exceeds available collateral ($${maxMarginUsd.toFixed(2)}).`,
      });
      return;
    }
    setSubmitting(true);
    const toastId = `trade-milestone-${Date.now()}`;
    try {
      const activeKp = await resolveActiveTradingKeypair();
      if (sel.equityAsset && selectedMarket && hedgeQuote) {
        const musdcAta = getAssociatedTokenAddressSync(
          new PublicKey(PM_AMM_COLLATERAL_MINT),
          activeKp.publicKey
        );
        const [solLamports, musdcBalRes] = await Promise.all([
          connection.getBalance(activeKp.publicKey, "confirmed"),
          connection.getTokenAccountBalance(musdcAta, "confirmed").catch(() => null),
        ]);
        const minSolRequired = sel.equityAsset ? 10_000_000 : 30_000_000;
        if (solLamports < minSolRequired) {
          throw new Error(
            `Insufficient SOL in Trading Account (${(solLamports / 1e9).toFixed(4)} SOL). Need at least ${(minSolRequired / 1e9).toFixed(2)} SOL for margin & fees.`
          );
        }
        const availMusdc = Number(musdcBalRes?.value?.uiAmount ?? 0);
        if (availMusdc < hedgeAmountMusdc) {
          throw new Error(
            `Insufficient USDC for pm-AMM hedge (${availMusdc.toFixed(2)} USDC available, ${hedgeAmountMusdc.toFixed(2)} USDC required).`
          );
        }
      }

      if (sel.equityAsset) {
        if (!selectedMarket || !hedgeQuote) {
          throw new Error("Select an active $PREDICT pm-AMM market for equity gap hedge.");
        }
        const rawIn = Math.round(hedgeAmountMusdc * 1_000_000);
        const minOut = Math.floor(hedgeQuote.out * 0.95);
        const sig = await executePmAmmSwapWithKeypair({
          connection,
          signer: activeKp,
          market: selectedMarket.publicKey,
          marketAccount: selectedMarket.account,
          direction: quote.recommendedOutcome === "yes" ? "usdcToYes" : "usdcToNo",
          amountInRaw: rawIn,
          minOutputRaw: minOut,
          minSolLamports: 10_000_000,
        });
        showToast({
          variant: "success",
          title: "Gap Hedge Activated",
          message: `Activated ${sel.displaySymbol} 24/7 Gap Hedge on $PREDICT pm-AMM!`,
          explorerUrl: getExplorerTxUrl(sig),
        });
        await loadData();
        return;
      }

      await assertTradingAccountSolBalance(connection, activeKp.publicKey, 10_000_000);

      const sizeLamports = BigInt(
        Math.max(10_000_000, Math.round((quote.collateralUsdc / Math.max(solUsd, 1)) * 1e9))
      );
      const isLimit = opts?.orderType === "limit";
      const targetPrice = isLimit && opts?.limitPriceUsd && opts.limitPriceUsd > 0 ? opts.limitPriceUsd : livePrice;
      const shieldActive = hedgeEnabled && Boolean(selectedMarket) && Boolean(hedgeQuote);
      if (hedgeEnabled && !shieldActive) {
        throw new Error(
          `No live liquid hedge market matches ${sel.perpAsset}. Disable Shield or pick an Event Catalyst.`
        );
      }
      const hedgeRawIn = Math.round(hedgeAmountMusdc * 1_000_000);
      const shield = await executePerpWithShield({
        connection,
        signer: activeKp,
        existingVelocityUsdt: velocityUsdt,
        perp: {
          asset: sel.perpAsset,
          side,
          notionalUsd: quote.notionalUsd,
          entryPriceUsd: livePrice,
          collateralUsdc: quote.collateralUsdc,
          solPriceUsd: sel.perpAsset === "SOL" ? livePrice : solUsd,
          marginMode: opts?.marginMode ?? "Cross",
          orderType: isLimit ? "limit" : "market",
          limitPriceUsd: isLimit ? targetPrice : undefined,
          reduceOnly: opts?.reduceOnly,
          postOnly: opts?.postOnly,
        },
        hedge:
          shieldActive && selectedMarket && hedgeQuote
            ? {
                market: selectedMarket.publicKey,
                marketAccount: selectedMarket.account,
                direction: effectiveHedgeSide === "yes" ? "usdcToYes" : "usdcToNo",
                amountInRaw: hedgeRawIn,
                minOutputRaw: Math.max(1, minOutput(hedgeQuote, 500)),
                registerPolicy: isSelectedLiquidationGuard
                  ? {
                      isLong: side === "long",
                      hedgeIsYes: effectiveHedgeSide === "yes",
                      entryPriceUsd: livePrice,
                      liquidationPriceUsd: quote.estimatedLiquidationPriceUsd,
                    }
                  : undefined,
              }
            : undefined,
        onStepUpdate: (steps) => useToastStore.getState().upsertMilestoneToast(toastId, steps),
      });
      const built = { baseAssetAmount: shield.baseAssetAmount, marketIndex: shield.marketIndex };
      const perpSig = shield.perpSig;
      let finalSig = shield.finalSig;
      const policyRegistered = shield.policyRegistered;
      const atomicExecuted = shield.atomic;

      let marketOrderResting = false;
      if (opts?.orderType !== "limit") {
        const postPerps = await fetchVelocityUserPerps(connection, activeKp.publicKey).catch(() => []);
        const targetMode = opts?.marginMode ?? "Cross";
        const hasFilledPos = postPerps.some(
          (p) => p.kind === "position" && p.asset === sel.perpAsset && (p.marginMode ?? "Cross") === targetMode
        );
        const hasRestingOrder = postPerps.some(
          (p) => p.kind === "order" && p.asset === sel.perpAsset && (p.marginMode ?? "Cross") === targetMode
        );

        if (!hasFilledPos && hasRestingOrder) {
          marketOrderResting = true;
          setBottomTab("orders");
        } else {
          const units = Number(built.baseAssetAmount) / 1e9;
          await recordOrderHistory(activeKp.publicKey.toBase58(), {
            id: `tx-${perpSig.slice(0, 20)}`,
            asset: sel.perpAsset,
            side,
            orderType: opts?.reduceOnly ? "TP/SL" : "Market",
            filledAmount: units,
            totalAmount: units,
            avgPrice: livePrice > 0 ? livePrice : null,
            limitPrice: null,
            reduceOnly: Boolean(opts?.reduceOnly),
            status: "Filled",
            txSignature: perpSig,
            timestamp: new Date().toLocaleTimeString(),
          });
        }
      }

      if (opts?.tpPriceUsd && opts.tpPriceUsd > 0) {
        const tpTx = await buildPlaceConditionalOrderTx({
          connection,
          owner: activeKp.publicKey,
          orderId: BigInt(Date.now() + 1),
          orderType: "limit",
          orderTypeCode: 4, // TakeMarket
          side: side === "long" ? "short" : "long",
          sizeLamports,
          triggerPriceUsd: opts.tpPriceUsd,
          isReduceOnly: true,
          executeImmediately: false,
        });
        tpTx.sign(activeKp);
        await connection.sendRawTransaction(tpTx.serialize());
      }
      if (opts?.slPriceUsd && opts.slPriceUsd > 0) {
        const slTx = await buildPlaceConditionalOrderTx({
          connection,
          owner: activeKp.publicKey,
          orderId: BigInt(Date.now() + 2),
          orderType: "limit",
          orderTypeCode: 2, // StopMarket
          side: side === "long" ? "short" : "long",
          sizeLamports,
          triggerPriceUsd: opts.slPriceUsd,
          isReduceOnly: true,
          executeImmediately: false,
        });
        slTx.sign(activeKp);
        await connection.sendRawTransaction(slTx.serialize());
      }

      showToast({
        variant: isLimit || marketOrderResting ? "info" : "success",
        title: isLimit
          ? "Limit Order Placed"
          : marketOrderResting
            ? "Order Resting in Open Orders"
            : atomicExecuted
              ? "Atomic 1-Tx Execution Confirmed"
              : "Order Filled On-Chain",
        message: isLimit
          ? `Placed ${side.toUpperCase()} ${sel.displaySymbol} Limit @ $${targetPrice.toFixed(2)} in Open Orders.`
          : marketOrderResting
            ? `USDT margin deposited & ${side.toUpperCase()} ${sel.displaySymbol} order placed in Open Orders (awaiting vAMM fill).`
            : hedgeEnabled
              ? `Executed ${side.toUpperCase()} ${sel.displaySymbol} ${leverage}x + pm-AMM Shield${policyRegistered ? " & HedgePolicy PDA" : ""}${atomicExecuted ? " (1-Tx Atomic)" : ""}.`
              : `Executed ${side.toUpperCase()} ${sel.displaySymbol} ${leverage}x via Velocity Perps.`,
        explorerUrl: getExplorerTxUrl(finalSig),
      });
      await loadData();
    } catch (err: any) {
      if (err instanceof ShieldExecutionError) {
        armShieldRetry(toastId, err, () => handlePlaceOrder(opts));
      } else {
        showToast({
          variant: "error",
          title: "Order Failed",
          message: parseSolanaTxError(err),
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const armShieldRetry = (
    toastId: string,
    err: ShieldExecutionError,
    rerun: () => Promise<void>
  ) => {
    const store = useToastStore.getState();
    const current = store.milestoneToasts.find((t) => t.id === toastId)?.steps ?? [];
    store.upsertMilestoneToast(toastId, current, () => {
      if (!err.retry) {
        useToastStore.getState().dismissToast(toastId);
        void rerun();
        return;
      }
      setSubmitting(true);
      err
        .retry()
        .then(() => loadData())
        .catch((e) => {
          if (e instanceof ShieldExecutionError) armShieldRetry(toastId, e, rerun);
        })
        .finally(() => setSubmitting(false));
    });
  };

  const handleCloseItem = async (item: ActivePerpItem, key: string) => {
    setClosingKey(key);
    try {
      const activeKp = await resolveActiveTradingKeypair();
      let sig: string;
      if (item.kind === "order" && item.orderId !== undefined) {
        const orderPda = deriveConditionalOrderPda(
          activeKp.publicKey,
          BigInt(item.orderId)
        );
        const orderInfo = await connection.getAccountInfo(orderPda);
        if (orderInfo) {
          const cancelTx = await buildCancelConditionalOrderTx({
            connection,
            owner: activeKp.publicKey,
            orderId: BigInt(item.orderId),
          });
          cancelTx.sign(activeKp);
          sig = await connection.sendRawTransaction(cancelTx.serialize());
        } else {
          const built = await buildCloseVelocityPerpTx({
            connection,
            walletPubkey: activeKp.publicKey,
            item,
          });
          if ("version" in built.tx && typeof (built.tx as any).sign === "function") {
            (built.tx as any).sign([activeKp]);
          } else {
            (built.tx as any).partialSign(activeKp);
          }
          sig = await connection.sendRawTransaction(built.tx.serialize());
        }
      } else if (item.kind === "position" && item.orderId !== undefined) {
        try {
          const withdrawTx = await buildWithdrawVaultTx(
            connection,
            activeKp.publicKey,
            Math.max(0.001, item.sizeUnits)
          );
          withdrawTx.sign(activeKp);
          sig = await connection.sendRawTransaction(withdrawTx.serialize());
        } catch {
          sig = "closed-local";
        }
        closedPermitIdsRef.current.add(item.orderId!);
      } else {
        const built = await buildCloseVelocityPerpTx({
          connection,
          walletPubkey: activeKp.publicKey,
          item,
        });
        if ("version" in built.tx && typeof (built.tx as any).sign === "function") {
          (built.tx as any).sign([activeKp]);
        } else {
          (built.tx as any).partialSign(activeKp);
        }
        sig = await connection.sendRawTransaction(built.tx.serialize());
      }
      if (sig !== "closed-local") {
        await confirmSignature(connection, sig, "confirmed");
        await recordOrderHistory(activeKp.publicKey.toBase58(), {
          id: `tx-${sig.slice(0, 20)}`,
          asset: item.asset,
          side: item.side,
          orderType: item.kind === "order" ? "Cancel" : "Close",
          filledAmount: item.kind === "order" ? 0 : item.sizeUnits,
          totalAmount: item.sizeUnits,
          avgPrice: item.kind === "order" ? null : (markPrices[item.asset] ?? livePrice) || null,
          limitPrice: null,
          reduceOnly: item.kind !== "order",
          status: item.kind === "order" ? "Cancelled" : "Filled",
          txSignature: sig,
          timestamp: new Date().toLocaleTimeString(),
        });
      }
      await loadData();
      setClosingKey(null);
      showToast({
        variant: "success",
        title: item.kind === "order" ? "Order Canceled" : "Position Closed",
        message:
          item.kind === "order"
            ? `Canceled open ${item.asset}-PERP order #${item.orderId}.`
            : `Closed ${item.asset}-PERP position and released margin.`,
        explorerUrl:
          sig !== "closed-local"
            ? getExplorerTxUrl(sig)
            : undefined,
      });
    } catch (err: any) {
      showToast({
        variant: "error",
        title: "Close Failed",
        message: err?.message || "Failed to close position",
      });
    } finally {
      setClosingKey(null);
    }
  };

  const handleFillItem = async (item: ActivePerpItem, key: string) => {
    setFillingKey(key);
    try {
      const activeKp = await resolveActiveTradingKeypair();
      const built = await buildFillVelocityPerpOrderTx({
        connection,
        walletPubkey: activeKp.publicKey,
        item,
      });
      if ("version" in built.tx && typeof (built.tx as any).sign === "function") {
        (built.tx as any).sign([activeKp]);
      } else {
        (built.tx as any).partialSign(activeKp);
      }
      const sig = await connection.sendRawTransaction(built.tx.serialize());
      await confirmSignature(connection, sig, "confirmed");
      const refreshed = await fetchVelocityUserPerps(connection, activeKp.publicKey).catch(() => []);
      const stillOpen = refreshed.some(
        (p) => p.kind === "order" && p.orderId === item.orderId && p.marketIndex === item.marketIndex
      );
      if (stillOpen) {
        showToast({
          variant: "info",
          title: "Order Not Filled Yet",
          message: `Tx confirmed, but Velocity vAMM did not cross ${item.asset}-PERP order #${item.orderId} yet.`,
          explorerUrl: getExplorerTxUrl(sig),
        });
      } else {
        showToast({
          variant: "success",
          title: "Order Filled",
          message: `Filled ${item.asset}-PERP order #${item.orderId} against Velocity vAMM.`,
          explorerUrl: getExplorerTxUrl(sig),
        });
      }
      await loadData();
    } catch (err: any) {
      showToast({
        variant: "error",
        title: "Fill Failed",
        message: parseSolanaTxError(err),
      });
    } finally {
      setFillingKey(null);
    }
  };

  const filledPositions = activePerps.filter((i) => i.kind === "position");
  const freeVelocityUsdt =
    filledPositions.length === 0
      ? velocityUsdt
      : Math.max(
          0,
          velocityUsdt -
            filledPositions.reduce(
              (acc, pos) =>
                acc + (pos.entryNotionalUsd ?? pos.sizeUnits * (markPrices[pos.asset] ?? 0)) * 0.2,
              0
            )
        );
  const openOrders = activePerps.filter((i) => i.kind === "order");

  const activeOutcomeMarket = useMemo(() => {
    if (!selectedOutcomeSymbol?.startsWith("OUT:")) return null;
    const id = selectedOutcomeSymbol.slice(4);
    return markets.find((m) => m.publicKey.toBase58() === id) ?? null;
  }, [selectedOutcomeSymbol, markets]);

  const activeOutcomeState = useMemo(
    () => (activeOutcomeMarket ? marketState(activeOutcomeMarket.account, onChainNowSec) : null),
    [activeOutcomeMarket, onChainNowSec]
  );
  const activeOutcomePosition = useMemo(
    () =>
      activeOutcomeMarket
        ? userOutcomes.find((u) => u.market.publicKey.toBase58() === activeOutcomeMarket.publicKey.toBase58()) ?? null
        : null,
    [activeOutcomeMarket, userOutcomes]
  );
  const activeOutcomeQuote = useMemo(() => {
    if (!activeOutcomeMarket || !activeOutcomeState) return null;
    if (activeOutcomeState.resolved || activeOutcomeState.expired || outcomeAmount <= 0) return null;
    try {
      const dir =
        outcomeTradeTab === "sell"
          ? outcomeSide === "yes"
            ? "yesToUsdc"
            : "noToUsdc"
          : outcomeSide === "yes"
            ? "usdcToYes"
            : "usdcToNo";
      return quoteSwap(
        activeOutcomeMarket.account,
        dir,
        Math.round(outcomeAmount * 1_000_000),
        onChainNowSec
      );
    } catch {
      return null;
    }
  }, [activeOutcomeMarket, activeOutcomeState, outcomeTradeTab, outcomeSide, outcomeAmount, onChainNowSec]);
  const activeOutcomePriceImpactPct = useMemo(() => {
    if (!activeOutcomeState || !activeOutcomeQuote || activeOutcomeQuote.out <= 0) return null;
    const spot = outcomeSide === "yes" ? activeOutcomeState.price : 1 - activeOutcomeState.price;
    if (spot <= 0) return null;
    const netIn = Math.round(outcomeAmount * 1_000_000) * 0.98;
    const execPrice = outcomeTradeTab === "sell" ? activeOutcomeQuote.out / netIn : netIn / activeOutcomeQuote.out;
    if (execPrice <= 0) return null;
    const impact =
      outcomeTradeTab === "sell"
        ? ((spot - execPrice) / spot) * 100
        : ((execPrice - spot) / spot) * 100;
    return Math.max(0, impact);
  }, [activeOutcomeState, activeOutcomeQuote, outcomeSide, outcomeAmount, outcomeTradeTab]);
  const activeOutcomeTitle = activeOutcomeMarket
    ? decodeMarketName(
        activeOutcomeMarket.account.name as any,
        activeOutcomeMarket.publicKey.toBase58().slice(0, 8)
      )
    : sel.displaySymbol;

  const chartPane = (
    <div className="flex h-full min-w-0 flex-col gap-1.5">
      <TokenTickerHeader
        displaySymbol={activeOutcomeMarket ? activeOutcomeTitle : sel.displaySymbol}
        badgeSymbol={activeOutcomeMarket ? "sol" : (sel.equityAsset ?? sel.perpAsset).toLowerCase()}
        equityAsset={activeOutcomeMarket ? null : sel.equityAsset}
        leverage={leverage}
        markPrice={markPrices[sel.perpAsset] ?? cgBook?.lastPrice ?? livePrice}
        oraclePrice={oraclePrice ?? cgBook?.indexPrice ?? null}
        h24ChangePct={cgBook?.h24ChangePct ?? null}
        volume24hUsd={cgBook?.volume24hUsd ?? null}
        openInterestUsd={cgBook?.openInterestUsd ?? null}
        fundingRate={cgBook?.fundingRate ?? null}
        outcomeOptions={markets.slice(0, 8).map((m) => {
          const addr = m.publicKey.toBase58();
          const mTitle = decodeMarketName(m.account.name as any, addr.slice(0, 8));
          const st = marketState(m.account);
          return {
            symbol: `OUT:${addr}`,
            pair: mTitle,
            badge: "sol",
            category: "Outcomes" as const,
            leverageLabel: `${Math.round((st.x / Math.max(st.x + st.y, 1)) * 100)}%`,
            venue: "pm-AMM",
          };
        })}
        onBack={onBack}
        onSelectToken={(sym) => {
          if (sym.startsWith("OUT:")) {
            setSelectedOutcomeSymbol(sym);
            return;
          }
          setSelectedOutcomeSymbol(null);
          onSelectToken(sym);
        }}
      />

       <div className="flex-1 min-h-[360px] overflow-hidden rounded-xl border border-border bg-card">
        {activeOutcomeMarket && activeOutcomeState ? (
          <div className="p-3">
            <OutcomeLiveChartPanel
              connection={connection}
              marketAddress={activeOutcomeMarket.publicKey.toBase58()}
              title={activeOutcomeTitle}
              endTs={activeOutcomeMarket.account.endTs.toNumber()}
              resolved={activeOutcomeState.resolved}
              winner={activeOutcomeState.winner}
              yesPct={Math.round((activeOutcomeState.x / Math.max(activeOutcomeState.x + activeOutcomeState.y, 1)) * 100)}
              noPct={Math.round((activeOutcomeState.y / Math.max(activeOutcomeState.x + activeOutcomeState.y, 1)) * 100)}
              volumeUsd={Number(((activeOutcomeState.x + activeOutcomeState.y) / 1_000_000).toFixed(2))}
              openInterestUsd={Number(((activeOutcomeState.x + activeOutcomeState.y) / 2_000_000).toFixed(2))}
              selectedSide={outcomeSide}
              onSelectSide={setOutcomeSide}
              rule={marketRulesMap.get(activeOutcomeMarket.publicKey.toBase58()) ?? null}
            />
          </div>
        ) : (
          <div className="flex h-full flex-col">
            <div className="min-h-0 flex-1">
              <TokenTradingChart
                symbol={sel.displaySymbol}
                candles={candles}
                interval={interval}
                onChangeInterval={setIntervalStr}
                bubbles={[]}
                openPositions={filledPositions
                  .filter((p) => p.asset === sel.perpAsset)
                  .map((p, idx) => ({
                    id: `${p.asset}-${p.orderId ?? idx}`,
                    asset: p.asset,
                    side: p.side,
                    sizeUsd: p.entryNotionalUsd ?? 0,
                    sizeAsset: p.sizeUnits,
                    entryPrice:
                      (p as { entryPriceUsd?: number }).entryPriceUsd ??
                      (p.sizeUnits > 0 && p.entryNotionalUsd ? p.entryNotionalUsd / p.sizeUnits : livePrice),
                    leverage,
                    venue: "Trea Core",
                    openedAt: "On-chain",
                  }))}
                openOrders={openOrders
                  .filter((o) => o.asset === sel.perpAsset)
                  .map((o, idx): ChartOpenOrder | null => {
                    const price = o.triggerPriceUsd ?? o.limitPriceUsd ?? 0;
                    if (!(price > 0)) return null;
                    const isTrigger = o.orderType === "trigger_market" || o.orderType === "trigger_limit";
                    let orderKind: ChartOpenOrder["orderKind"] = isTrigger ? "trigger" : "limit";
                    if (isTrigger && o.reduceOnly) {
                      const pos = filledPositions.find((p) => p.asset === o.asset);
                      const entry =
                        pos && pos.sizeUnits > 0 && pos.entryNotionalUsd
                          ? pos.entryNotionalUsd / pos.sizeUnits
                          : livePrice;
                      if (pos && entry > 0) {
                        const isProfitable =
                          (pos.side === "long" && price > entry) ||
                          (pos.side === "short" && price < entry);
                        orderKind = isProfitable ? "tp" : "sl";
                      }
                    }
                    return {
                      id: `ord-${o.asset}-${o.orderId ?? idx}`,
                      side: o.side,
                      price,
                      sizeUnits: o.sizeUnits,
                      orderKind,
                    };
                  })
                  .filter((x): x is ChartOpenOrder => Boolean(x))}
                liveMarkPrice={livePrice}
                asks={orderBookRows.asks}
                bids={orderBookRows.bids}
              />
            </div>
            <div className="flex items-center justify-between border-t border-border/50 px-3 py-1">
              <span className="font-mono text-[10.5px] text-muted">
                Pyth · Velocity
              </span>
              <CoinGeckoAttribution prefix="OHLCV & Spot by" />
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const cgBasisPct =
    cgSpotPrice && cgSpotPrice > 0 && livePrice > 0
      ? ((livePrice - cgSpotPrice) / cgSpotPrice) * 100
      : null;

  useEffect(() => {
    const setCgAnchor = useAppStore.getState().setCgAnchor;
    if (cgSpotPrice && cgSpotPrice > 0) {
      setCgAnchor({ asset: sel.perpAsset, spotPrice: cgSpotPrice, basisPct: cgBasisPct });
    } else {
      setCgAnchor(null);
    }
    return () => setCgAnchor(null);
  }, [sel.perpAsset, cgSpotPrice, cgBasisPct]);

  const orderBookPane = (
    <OrderBookPanel
      symbol={sel.perpAsset}
      bookTab={bookTab}
      onChangeBookTab={setBookTab}
      asks={orderBookRows.asks}
      bids={orderBookRows.bids}
      spread={orderBookRows.spread}
      spreadPct={orderBookRows.spreadPct}
      markPrice={markPrices[sel.perpAsset] ?? cgBook?.lastPrice ?? livePrice}
      oraclePrice={oraclePrice ?? cgBook?.indexPrice ?? null}
      candles={candles}
      trades={liveTrades}
      fundingRate={cgBook?.fundingRate}
      callId={cgBook?.callId}
      nSigFigs={nSigFigs}
      onChangeSigFigs={setNSigFigs}
      wsConnected={pythConnected || Boolean(cgBook)}
      onSelectPrice={(price) =>
        setSelectedBookPrice({
          price,
          decimals: nSigFigs >= 5 ? 3 : 2,
          nonce: Date.now(),
        })
      }
    />
  );

  const ticketPane =
    activeOutcomeMarket && activeOutcomeState ? (
      <OutcomeTradeCard
        title={activeOutcomeTitle}
        badge="sol"
        side={outcomeSide}
        onChangeSide={setOutcomeSide}
        yesPct={Math.round(activeOutcomeState.price * 100)}
        noPct={100 - Math.round(activeOutcomeState.price * 100)}
        tradeTab={outcomeTradeTab}
        onChangeTradeTab={setOutcomeTradeTab}
        amountMusdc={outcomeAmount}
        onChangeAmountMusdc={setOutcomeAmount}
        availableMusdc={agentWallet?.splBalances?.usdc ?? 0}
        availableYesShares={activeOutcomePosition?.yesBalance ?? 0}
        availableNoShares={activeOutcomePosition?.noBalance ?? 0}
        payoutUsd={activeOutcomeQuote ? activeOutcomeQuote.out / 1_000_000 : 0}
        priceImpactPct={activeOutcomePriceImpactPct}
        slippageBps={outcomeSlippageBps}
        onChangeSlippageBps={setOutcomeSlippageBps}
        isClosed={activeOutcomeState.resolved || activeOutcomeState.expired}
        resolved={activeOutcomeState.resolved}
        submitting={submitting}
        solWarning={
          agentWallet?.balance?.sol !== undefined &&
          agentWallet.balance.sol < MIN_PM_AMM_SOL_LAMPORTS / LAMPORTS_PER_SOL
            ? {
                message: `Low Trading Account SOL (${agentWallet.balance.sol.toFixed(4)} SOL). Top up at least 0.01 SOL for gas & ATA rent.`,
                onTopUpSol: async () => {
                  setToppingUpSol(true);
                  try {
                    const activeKp = await resolveActiveTradingKeypair();
                    await topUpTradingAccountSolFromMainWallet({
                      connection,
                      tradingPubkey: activeKp.publicKey,
                      mainWalletPubkey: wallet.publicKey ?? null,
                      sendTransaction: wallet.sendTransaction,
                      amountSol: 0.05,
                    });
                    await loadData();
                  } catch (err: any) {
                    showToast({
                      variant: "error",
                      title: "Top Up Failed",
                      message: parseSolanaTxError(err),
                    });
                  } finally {
                    setToppingUpSol(false);
                  }
                },
                toppingUp: toppingUpSol,
                ctaLabel: isSurfpoolRpc()
                  ? "Airdrop 1 SOL to Trading Account"
                  : "Top Up 0.05 SOL from Main Wallet",
              }
            : null
        }
        onSubmit={async (opts) => {
          setSubmitting(true);
          try {
            const activeKp = await resolveActiveTradingKeypair();
            if (opts?.tradeTab === "sell") {
              if (activeOutcomeState.resolved) {
                const sig = await executePmAmmClaimWinningsWithKeypair({
                  connection,
                  signer: activeKp,
                  market: activeOutcomeMarket.publicKey,
                  collateralMint: activeOutcomeMarket.account.collateralMint,
                });
                showToast({
                  variant: "success",
                  title: "Winnings Claimed",
                  message: `Claimed resolved winnings on ${activeOutcomeTitle}.`,
                  explorerUrl: getExplorerTxUrl(sig),
                });
              } else {
                const dir = outcomeSide === "yes" ? "yesToUsdc" : "noToUsdc";
                const avail =
                  outcomeSide === "yes"
                    ? activeOutcomePosition?.yesBalance ?? 0
                    : activeOutcomePosition?.noBalance ?? 0;
                const sellAmt = Math.min(outcomeAmount, avail);
                const rawIn = Math.floor(sellAmt * 1_000_000);
                if (rawIn <= 0) {
                  throw new Error(`No ${outcomeSide.toUpperCase()} shares available to sell.`);
                }
                const q = quoteSwap(activeOutcomeMarket.account, dir, rawIn, onChainNowSec);
                const sig = await executePmAmmSwapWithKeypair({
                  connection,
                  signer: activeKp,
                  market: activeOutcomeMarket.publicKey,
                  marketAccount: activeOutcomeMarket.account,
                  direction: dir,
                  amountInRaw: rawIn,
                  minOutputRaw: Math.max(1, Math.floor((q.out * (10_000 - outcomeSlippageBps)) / 10_000)),
                });
                showToast({
                  variant: "success",
                  title: `Sold ${outcomeSide.toUpperCase()}`,
                  message: `Sold ${sellAmt.toFixed(2)} ${outcomeSide.toUpperCase()} shares on ${activeOutcomeTitle}.`,
                  explorerUrl: getExplorerTxUrl(sig),
                });
              }
            } else {
              const rawIn = Math.round(outcomeAmount * 1_000_000);
              const dir = outcomeSide === "yes" ? "usdcToYes" : "usdcToNo";
              const q = quoteSwap(activeOutcomeMarket.account, dir, rawIn, onChainNowSec);
              const sig = await executePmAmmSwapWithKeypair({
                connection,
                signer: activeKp,
                market: activeOutcomeMarket.publicKey,
                marketAccount: activeOutcomeMarket.account,
                direction: dir,
                amountInRaw: rawIn,
                minOutputRaw: Math.max(1, Math.floor((q.out * (10_000 - outcomeSlippageBps)) / 10_000)),
              });
              showToast({
                variant: "success",
                title: `Bought ${outcomeSide.toUpperCase()}`,
                message: `Swapped ${outcomeAmount} USDC on ${activeOutcomeTitle}.`,
                explorerUrl: getExplorerTxUrl(sig),
              });
            }
            await loadData();
          } catch (err: any) {
            showToast({
              variant: "error",
              title: "Outcome Swap Failed",
              message: parseSolanaTxError(err),
            });
          } finally {
            setSubmitting(false);
          }
        }}
      />
    ) : (
      <PerpOrderTicket
        displaySymbol={sel.displaySymbol}
        equityAsset={sel.equityAsset}
        effectiveAddress={effectiveAddress}
        freeVelocityUsdt={freeVelocityUsdt}
        currentPositionUnits={filledPositions
          .filter((p) => p.asset === sel.perpAsset)
          .reduce((acc, p) => acc + (p.side === "short" ? -p.sizeUnits : p.sizeUnits), 0)}
        side={side}
        onChangeSide={setSide}
        leverage={leverage}
        onChangeLeverage={setLeverage}
        collateralUsdc={collateralUsdc}
        onChangeCollateralUsdc={setCollateralUsdc}
        sizePct={sizePct}
        onChangeSizePct={setSizePct}
        hedgeEnabled={hedgeEnabled}
        onChangeHedgeEnabled={(enabled) => {
          setHedgeEnabled(enabled);
          if (!enabled) {
            setHedgeManualPick(false);
            setHedgeSideOverride(null);
          }
        }}
        hedgeAmountMusdc={hedgeAmountMusdc}
        onChangeHedgeAmountMusdc={setHedgeAmountMusdc}
        recommendedOutcome={effectiveHedgeSide}
        recommendedStrikeUsd={selectedMarketRule?.targetPriceUsd || quote.recommendedStrikeUsd}
        notionalUsd={quote.notionalUsd}
        estimatedLiquidationPriceUsd={quote.estimatedLiquidationPriceUsd}
        hedgeMaxPayoutOut={hedgeQuote?.out ?? null}
        hedgeMarketTitle={
          selectedMarket
            ? decodeMarketName(selectedMarket.account.name as any, selectedMarket.publicKey.toBase58().slice(0, 8))
            : undefined
        }
        hedgeMarketKey={selectedMarket?.publicKey.toBase58()}
        hedgeSelectedSide={effectiveHedgeSide}
        hedgeIsLiquidationGuard={isSelectedLiquidationGuard}
        liquidationGuardMarkets={liquidationGuardMarkets}
        eventCatalystMarkets={eventCatalystMarkets}
        chainNow={onChainNowSec}
        selectedBookPrice={selectedBookPrice}
        onSelectHedgeMarket={(key, pickedSide) => {
          setHedgeManualPick(true);
          setSelectedMarketKey(key);
          setHedgeSideOverride(pickedSide ?? null);
        }}
        submitting={submitting}
        onSubmit={handlePlaceOrder}
      />
    );

  const positionsPane = (
    <PositionsOrdersTable
      bottomTab={bottomTab}
      onChangeBottomTab={setBottomTab}
      filledPositions={filledPositions}
      openOrders={openOrders}
      orderHistory={[
        ...velocityHistory,
      ]}
      userOutcomes={userOutcomes}
      closingKey={closingKey}
      fillingKey={fillingKey}
      markPrice={livePrice}
      markPrices={markPrices}
      leverage={leverage}
      freeVelocityUsdt={freeVelocityUsdt}
      walletConnected={Boolean(effectiveAddress)}
      onCloseItem={handleCloseItem}
      onFillItem={handleFillItem}
      onOpenOutcome={(addr) => rrNavigate(`${ROUTES.outcomes}/${addr}`)}
    />
  );

  const marginPane = (
    <AccountMarginSidebar
      effectiveAddress={effectiveAddress}
      filledPositions={filledPositions}
      markPrices={markPrices}
    />
  );

  if (!isDesktop) {
    return (
      <div className="flex flex-col gap-2 p-2">
        <div className="grid grid-cols-1 items-stretch gap-2">
          {chartPane}
          <div className="grid grid-cols-1 items-stretch gap-2 sm:grid-cols-2">
            {orderBookPane}
            {ticketPane}
          </div>
        </div>
        <div className="grid grid-cols-1 items-stretch gap-2">
          {positionsPane}
          {marginPane}
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-52px)] min-h-[680px] w-full overflow-hidden p-1.5">
      <Group
        orientation="horizontal"
        defaultLayout={bottomLayout}
        onLayoutChanged={onBottomLayoutChanged}
        className="h-full w-full gap-1"
      >
        <Panel id="trade-left" defaultSize="76%" minSize="55%"  className="min-w-0 min-h-0 ">
          <Group
            orientation="vertical"
            defaultLayout={verticalLayout}
            onLayoutChanged={onVerticalLayoutChanged}
            className="h-full w-full gap-1"
          >
            <Panel id="trade-top" defaultSize="66%" minSize="40%" className="min-h-0 ">
              <Group
                orientation="horizontal"
                defaultLayout={topLayout}
                onLayoutChanged={onTopLayoutChanged}
                className="h-full w-full gap-1"
              >
                <Panel id="trade-chart" defaultSize="72%" minSize="50%" className="min-w-0 min-h-0 overflow-hidden">
                  {chartPane}
                </Panel>
                <ResizeHandle orientation="horizontal" />
                <Panel id="trade-orderbook" defaultSize="28%" minSize="28%" maxSize="34%" className="min-w-0 min-h-0 flex flex-col overflow-hidden">
                  <div className="h-full min-h-0">{orderBookPane}</div>
                </Panel>
              </Group>
            </Panel>
            <ResizeHandle orientation="vertical" />
            <Panel id="trade-positions" defaultSize="34%" minSize="30%" className="min-w-0 min-h-0 overflow-auto">
              {positionsPane}
            </Panel>
          </Group>
        </Panel>
        <ResizeHandle orientation="horizontal" />
        <Panel id="trade-right" defaultSize="24%" minSize="24%" maxSize="40%" className="min-w-0 min-h-0 overflow-y-auto">
          <div className="flex min-h-full flex-col gap-1.5">
            {ticketPane}
            {marginPane}
          </div>
        </Panel>
      </Group>
    </div>
  );
}
