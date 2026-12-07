import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Connection, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { i80f48ToNumber } from "@pm-amm/sdk/math";
import {
  PERP_PM_RESOLVER_PROGRAM_ID,
  PM_AMM_COLLATERAL_MINT,
  PM_AMM_PROGRAM_ID,
  SOLANA_RPC_URL,
  getExplorerAddressUrl,
  getExplorerTxUrl,
} from "../config";
import { Badge, Button, Card } from "../components/ui";
import { CoinGeckoAttribution } from "../components/ui/CoinGeckoAttribution";
import { PageContainer } from "../components/layout/PageContainer";
import { CheckCircleIcon, ExternalLinkIcon, ShieldIcon } from "../components/ui/Icons";
import { useAllLpVaultsQuery } from "../hooks/queries/useVaultQueries";
import { pmAmmKeys, statsKeys } from "../lib/queryKeys";
import {
  fetchCoinGeckoOhlc,
  fetchCoinGeckoPerpOrderBook,
  fetchCoinGeckoSpotPrices,
  type CoinGeckoPerpBook,
} from "../lib/coingecko";
import {
  decodeMarketName,
  fetchAllPmAmmMarkets,
  marketState,
  type MarketListItem,
} from "../lib/predictive";
import {
  fetchAllHedgePolicies,
  fetchMarketRulesMap,
  type HedgePolicyInfo,
  type MarketRuleInfo,
} from "../lib/trea-hedge";
import { fetchGlobalOrderHistory, type GlobalOrderHistoryRow } from "../lib/supabase";
import type { TokenChartCandle } from "../components/trade/TokenTradingChart";

const READONLY_WALLET = {
  publicKey: PublicKey.default,
  signTransaction: async <T,>(tx: T) => tx,
  signAllTransactions: async <T,>(txs: T[]) => txs,
} as unknown as Wallet;

const PERP_ASSETS = ["SOL", "BTC", "ETH"] as const;
type PerpAsset = (typeof PERP_ASSETS)[number];
type StatsTab = "telemetry" | "shields" | "settlements";
type OhlcPeriod = "15m" | "1h" | "4h";

function shortenAddr(addr: string): string {
  if (!addr || addr.length < 10) return addr;
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

function formatUsd(val: number): string {
  if (!Number.isFinite(val)) return "$0.00";
  if (Math.abs(val) >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (Math.abs(val) >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (Math.abs(val) >= 1_000) return `$${(val / 1_000).toFixed(2)}K`;
  return `$${val.toFixed(2)}`;
}

function formatPrice(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "-";
  return val >= 1000
    ? `$${val.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
    : `$${val.toFixed(2)}`;
}

interface SettlementItem {
  marketPubkey: string;
  name: string;
  source: "Velocity Oracle" | "zkTLS Ed25519 Proof";
  outcome: "YES" | "NO";
  resolvedAt: number | null;
  txSignature: string | null;
}

function OhlcRangeChart({ candles, asset }: { candles: TokenChartCandle[]; asset: PerpAsset }) {
  if (candles.length < 2) {
    return (
      <div className="flex h-48 items-center justify-center text-xs text-muted">
        Waiting for {asset}/USD OHLCV data...
      </div>
    );
  }

  const width = 760;
  const height = 190;
  const padX = 12;
  const padY = 16;

  const lows = candles.map((c) => c.low);
  const highs = candles.map((c) => c.high);
  const min = Math.min(...lows);
  const max = Math.max(...highs);
  const span = Math.max(max - min, 0.0001);

  const toX = (i: number) => padX + (i / (candles.length - 1)) * (width - padX * 2);
  const toY = (v: number) => height - padY - ((v - min) / span) * (height - padY * 2);

  const linePoints = candles.map((c, i) => `${toX(i).toFixed(1)},${toY(c.close).toFixed(1)}`).join(" ");
  const areaPath = [
    `M ${toX(0).toFixed(1)},${(height - padY).toFixed(1)}`,
    ...candles.map((c, i) => `L ${toX(i).toFixed(1)},${toY(c.close).toFixed(1)}`),
    `L ${toX(candles.length - 1).toFixed(1)},${(height - padY).toFixed(1)}`,
    "Z",
  ].join(" ");

  const first = candles[0].close;
  const last = candles[candles.length - 1].close;
  const up = last >= first;
  const stroke = up ? "#34d399" : "#f87171";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-muted">
        <span>
          Range Low <strong className="text-ink">{formatPrice(min)}</strong> · Range High{" "}
          <strong className="text-ink">{formatPrice(max)}</strong>
        </span>
        <span>
          Swing Spread:{" "}
          <strong className="text-amber-300">
            {(((max - min) / Math.max(min, 0.0001)) * 100).toFixed(2)}%
          </strong>
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-48 w-full overflow-visible">
        <defs>
          <linearGradient id="cgAreaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill="url(#cgAreaFill)" />
        <polyline
          fill="none"
          stroke={stroke}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={linePoints}
        />
      </svg>
    </div>
  );
}

export const StatsView: React.FC = () => {
  const connection = useMemo(() => new Connection(SOLANA_RPC_URL, "confirmed"), []);
  const client = useMemo(() => {
    const provider = new AnchorProvider(connection, READONLY_WALLET, { commitment: "confirmed" });
    return PmAmmClient.fromProvider(
      provider,
      new PublicKey(PM_AMM_PROGRAM_ID),
      new PublicKey(PM_AMM_COLLATERAL_MINT)
    );
  }, [connection]);

  const vaultsQuery = useAllLpVaultsQuery(connection);

  const [activeTab, setActiveTab] = useState<StatsTab>("telemetry");
  const [selectedAsset, setSelectedAsset] = useState<PerpAsset>("SOL");
  const [ohlcPeriod, setOhlcPeriod] = useState<OhlcPeriod>("1h");

  const marketsQuery = useQuery({
    queryKey: pmAmmKeys.markets(),
    queryFn: () => fetchAllPmAmmMarkets(client).catch(() => [] as MarketListItem[]),
    staleTime: 30_000,
  });

  const rulesQuery = useQuery({
    queryKey: statsKeys.rules(),
    queryFn: () => fetchMarketRulesMap(connection).catch(() => new Map<string, MarketRuleInfo>()),
    staleTime: 30_000,
  });

  const policiesQuery = useQuery({
    queryKey: statsKeys.policies(),
    queryFn: () => fetchAllHedgePolicies(connection).catch(() => [] as HedgePolicyInfo[]),
    staleTime: 30_000,
  });

  const ordersQuery = useQuery({
    queryKey: statsKeys.orders(),
    queryFn: () => fetchGlobalOrderHistory(200).catch(() => [] as GlobalOrderHistoryRow[]),
    staleTime: 30_000,
  });

  const markets = marketsQuery.data ?? [];
  const rulesMap = rulesQuery.data ?? new Map<string, MarketRuleInfo>();
  const policies = policiesQuery.data ?? [];
  const orders = ordersQuery.data ?? [];
  const loading =
    marketsQuery.isLoading || rulesQuery.isLoading || policiesQuery.isLoading || ordersQuery.isLoading;

  const resolvedMarketKeys = useMemo(() => {
    return markets
      .filter((m) => {
        const st = marketState(m.account);
        const rule = rulesMap.get(m.publicKey.toBase58());
        return st.resolved || Boolean(rule?.resolved);
      })
      .slice(0, 12)
      .map((m) => m.publicKey.toBase58());
  }, [markets, rulesMap]);

  const settlementTxsQuery = useQuery({
    queryKey: statsKeys.settlementTxs(resolvedMarketKeys),
    enabled: activeTab === "settlements" && resolvedMarketKeys.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const entries = await Promise.all(
        resolvedMarketKeys.map(async (key) => {
          try {
            const sigs = await connection.getSignaturesForAddress(new PublicKey(key), { limit: 1 });
            return [key, sigs[0]?.signature ?? null] as const;
          } catch {
            return [key, null] as const;
          }
        })
      );
      return Object.fromEntries(entries) as Record<string, string | null>;
    },
  });
  const settlementTxs = settlementTxsQuery.data ?? {};

  const telemetryQuery = useQuery({
    queryKey: statsKeys.telemetry(),
    staleTime: 30_000,
    queryFn: async () => {
      const [solBook, btcBook, ethBook, spots] = await Promise.all([
        fetchCoinGeckoPerpOrderBook("SOL").catch(() => null),
        fetchCoinGeckoPerpOrderBook("BTC").catch(() => null),
        fetchCoinGeckoPerpOrderBook("ETH").catch(() => null),
        fetchCoinGeckoSpotPrices().catch(() => ({} as Record<string, number>)),
      ]);
      const nextBooks: Partial<Record<PerpAsset, CoinGeckoPerpBook>> = {};
      if (solBook) nextBooks.SOL = solBook;
      if (btcBook) nextBooks.BTC = btcBook;
      if (ethBook) nextBooks.ETH = ethBook;
      return { perpBooks: nextBooks, spotPrices: spots };
    },
  });
  const perpBooks = telemetryQuery.data?.perpBooks ?? {};
  const spotPrices = telemetryQuery.data?.spotPrices ?? {};

  const ohlcQuery = useQuery({
    queryKey: statsKeys.ohlc(selectedAsset, ohlcPeriod),
    staleTime: 30_000,
    queryFn: () => fetchCoinGeckoOhlc(selectedAsset, ohlcPeriod).catch(() => [] as TokenChartCandle[]),
  });
  const candles = ohlcQuery.data ?? [];

  const filledOrdersCount = useMemo(
    () => orders.filter((o) => o.status === "Filled").length,
    [orders]
  );

  const perpsVolumeUsd = useMemo(() => {
    return orders.reduce((acc, o) => {
      if (o.status !== "Filled") return acc;
      const notional = o.totalAmount > 0 ? o.totalAmount : o.filledAmount * (o.avgPrice ?? 0);
      return acc + (Number.isFinite(notional) ? notional : 0);
    }, 0);
  }, [orders]);

  const pmAmmReservesUsd = useMemo(() => {
    return markets.reduce((acc, m) => {
      const st = marketState(m.account);
      return acc + (st.x + st.y) / 2_000_000;
    }, 0);
  }, [markets]);

  const resolvedSet = useMemo(() => {
    return new Set(
      markets
        .filter((m) => {
          const st = marketState(m.account);
          const rule = rulesMap.get(m.publicKey.toBase58());
          return st.resolved || Boolean(rule?.resolved);
        })
        .map((m) => m.publicKey.toBase58())
    );
  }, [markets, rulesMap]);

  const activePolicies = useMemo(
    () => policies.filter((p) => !resolvedSet.has(p.pmMarket)),
    [policies, resolvedSet]
  );

  const tvlProtectedUsd = useMemo(
    () => activePolicies.reduce((acc, p) => acc + p.hedgeStakeUsdc, 0),
    [activePolicies]
  );

  const totalVaultTvlUsd = useMemo(() => {
    const vaults = vaultsQuery.data ?? [];
    return vaults.reduce((acc, v) => acc + Number(v.totalAssetsRaw) / 1_000_000, 0);
  }, [vaultsQuery.data]);

  const liquidityStats = useMemo(() => {
    let totalL0 = 0;
    let totalLEff = 0;
    for (const m of markets) {
      const st = marketState(m.account);
      if (st.resolved) continue;
      totalL0 += i80f48ToNumber(m.account.lZero) / 1_000_000;
      totalLEff += st.lEff / 1_000_000;
    }
    return { totalL0, totalLEff };
  }, [markets]);

  const settlements = useMemo<SettlementItem[]>(() => {
    return markets
      .map((m): SettlementItem | null => {
        const key = m.publicKey.toBase58();
        const st = marketState(m.account);
        const rule = rulesMap.get(key);
        const isResolved = st.resolved || Boolean(rule?.resolved);
        if (!isResolved) return null;

        const outcome: "YES" | "NO" = st.winner
          ? st.winner === "yes"
            ? "YES"
            : "NO"
          : rule?.winningYes
          ? "YES"
          : "NO";
        const source: "Velocity Oracle" | "zkTLS Ed25519 Proof" =
          rule?.ruleKind === 2 ? "zkTLS Ed25519 Proof" : "Velocity Oracle";

        return {
          marketPubkey: key,
          name: decodeMarketName(m.account.name, `Market ${shortenAddr(key)}`),
          source,
          outcome,
          resolvedAt: rule?.resolvedAt ?? null,
          txSignature: settlementTxs[key] ?? null,
        };
      })
      .filter((x): x is SettlementItem => Boolean(x))
      .sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0));
  }, [markets, rulesMap, settlementTxs]);

  const selectedBook = perpBooks[selectedAsset];
  const selectedSpot = spotPrices[selectedAsset] ?? selectedBook?.indexPrice ?? 0;
  const selectedBasisPct =
    selectedBook && selectedSpot > 0
      ? ((selectedBook.lastPrice - selectedSpot) / selectedSpot) * 100
      : null;

  return (
    <PageContainer>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Badge variant="mint" className="uppercase">
            Protocol Telemetry
          </Badge>
          <h1 className="mt-2 text-xl sm:text-2xl font-semibold tracking-tight text-ink">
            Market, Funding &amp; Shield Stats
          </h1>
          <p className="mt-1 text-sm text-muted">
            Live Velocity Perps funding, CoinGecko spot basis, pm-AMM depth, and on-chain settlements.
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono text-muted">
          <a
            href={getExplorerAddressUrl(PM_AMM_PROGRAM_ID)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:text-mint transition-colors"
          >
            <span>pm-AMM: {shortenAddr(PM_AMM_PROGRAM_ID)}</span>
            <ExternalLinkIcon size={11} />
          </a>
          <span>·</span>
          <a
            href={getExplorerAddressUrl(PERP_PM_RESOLVER_PROGRAM_ID)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:text-mint transition-colors"
          >
            <span>trea_hedge: {shortenAddr(PERP_PM_RESOLVER_PROGRAM_ID)}</span>
            <ExternalLinkIcon size={11} />
          </a>
        </div>
      </div>

      {/* 3-KPI Header Strip */}
      <div className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3">
          <div className="text-[11px] text-muted">Perps Volume</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-ink">
            {ordersQuery.isLoading ? "..." : formatUsd(perpsVolumeUsd)}
          </div>
          <div className="text-[11px] text-muted">
            {ordersQuery.isLoading ? "" : `${filledOrdersCount} Filled Orders`}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-muted">Prediction Market</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-ink">
            {marketsQuery.isLoading ? "..." : formatUsd(pmAmmReservesUsd)}
          </div>
          <div className="text-[11px] text-muted">
            {marketsQuery.isLoading
              ? ""
              : `${markets.length} Markets · L₀ ${formatUsd(liquidityStats.totalL0)}`}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-muted">Vault TVL</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-ink">
            {vaultsQuery.isLoading ? "..." : formatUsd(totalVaultTvlUsd)}
          </div>
          <div className="text-[11px] text-muted">
            {vaultsQuery.isLoading
              ? ""
              : `${(vaultsQuery.data ?? []).length} ${(vaultsQuery.data ?? []).length === 1 ? "Vault" : "Vaults"} · ${activePolicies.length} ${activePolicies.length === 1 ? "Shield" : "Shields"}`}
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
        {(
          [
            { id: "telemetry", label: "Market & Basis Telemetry" },
            { id: "shields", label: `Liquidation Shields (${policies.length})` },
            { id: "settlements", label: `Oracle & zkTLS Settlements (${settlements.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === tab.id
                ? "bg-card text-ink border border-border shadow-sm"
                : "text-muted hover:text-ink"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "telemetry" && (
        <div className="space-y-4">
          <Card variant="card" className="p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                {PERP_ASSETS.map((asset) => (
                  <button
                    key={asset}
                    type="button"
                    onClick={() => setSelectedAsset(asset)}
                    className={`rounded-lg px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                      selectedAsset === asset
                        ? "bg-mint/15 text-mint border border-mint/30"
                        : "bg-surface text-muted border border-border hover:text-ink"
                    }`}
                  >
                    {asset}-PERP
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center rounded-lg border border-border bg-surface p-0.5 font-mono text-[11px]">
                  {(
                    [
                      { id: "15m", label: "1D" },
                      { id: "1h", label: "7D" },
                      { id: "4h", label: "14D" },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setOhlcPeriod(p.id)}
                      className={`rounded px-2.5 py-1 transition-colors ${
                        ohlcPeriod === p.id ? "bg-card text-ink" : "text-muted hover:text-ink"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <Link to={`/trade/${selectedAsset}`}>
                  <Button variant="primary" size="sm">
                    Trade {selectedAsset}-PERP
                  </Button>
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-surface/50 p-3 sm:grid-cols-5">
              <div>
                <div className="text-[11px] text-muted">Mark Price</div>
                <div className="font-mono text-sm font-semibold text-ink">
                  {selectedBook ? formatPrice(selectedBook.lastPrice) : "-"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">CoinGecko Spot</div>
                <div className="font-mono text-sm font-semibold text-ink">
                  {selectedSpot > 0 ? formatPrice(selectedSpot) : "-"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">Perp-Spot Basis</div>
                <div
                  className={`font-mono text-sm font-semibold ${
                    selectedBasisPct === null
                      ? "text-muted"
                      : Math.abs(selectedBasisPct) >= 0.35
                      ? "text-amber-300"
                      : "text-mint"
                  }`}
                >
                  {selectedBasisPct === null
                    ? "-"
                    : `${selectedBasisPct >= 0 ? "+" : ""}${selectedBasisPct.toFixed(3)}%`}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">Funding Rate</div>
                <div
                  className={`font-mono text-sm font-semibold ${
                    !selectedBook
                      ? "text-muted"
                      : selectedBook.fundingRate >= 0
                      ? "text-mint"
                      : "text-red"
                  }`}
                >
                  {selectedBook ? `${(selectedBook.fundingRate * 100).toFixed(4)}%` : "-"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">Open Interest</div>
                <div className="font-mono text-sm font-semibold text-ink">
                  {selectedBook ? formatUsd(selectedBook.openInterestUsd) : "-"}
                </div>
              </div>
            </div>

            <OhlcRangeChart candles={candles} asset={selectedAsset} />

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-border pt-2.5">
              <CoinGeckoAttribution prefix="OHLCV & Spot Anchor provided by" className="whitespace-nowrap" />
              <span className="text-[11px] font-mono text-muted">
                Wick Risk triggers when |Basis| ≥ 0.35% or est. liq enters OHLCV swing
              </span>
            </div>
          </Card>

          <Card variant="card" className="p-0 overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold text-ink">Perp Markets Funding &amp; Basis</h2>
              <CoinGeckoAttribution />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-surface/60 text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Market</th>
                    <th className="px-4 py-2.5 text-right font-medium">Mark</th>
                    <th className="px-4 py-2.5 text-right font-medium">Spot</th>
                    <th className="px-4 py-2.5 text-right font-medium">Basis</th>
                    <th className="px-4 py-2.5 text-right font-medium">Funding</th>
                    <th className="px-4 py-2.5 text-right font-medium">Open Interest</th>
                    <th className="px-4 py-2.5 text-right font-medium">24h Volume</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {PERP_ASSETS.map((asset) => {
                    const book = perpBooks[asset];
                    const spot = spotPrices[asset] ?? book?.indexPrice ?? 0;
                    const basis =
                      book && spot > 0 ? ((book.lastPrice - spot) / spot) * 100 : null;
                    return (
                      <tr
                        key={asset}
                        onClick={() => setSelectedAsset(asset)}
                        className="cursor-pointer hover:bg-hover/40 transition-colors"
                      >
                        <td className="px-4 py-2.5 font-mono font-semibold text-ink">
                          {asset}-PERP
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-ink">
                          {book ? formatPrice(book.lastPrice) : "-"}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-muted">
                          {spot > 0 ? formatPrice(spot) : "-"}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono ${
                            basis === null
                              ? "text-muted"
                              : Math.abs(basis) >= 0.35
                              ? "text-amber-300"
                              : "text-mint"
                          }`}
                        >
                          {basis === null ? "-" : `${basis >= 0 ? "+" : ""}${basis.toFixed(3)}%`}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono ${
                            !book
                              ? "text-muted"
                              : book.fundingRate >= 0
                              ? "text-mint"
                              : "text-red"
                          }`}
                        >
                          {book ? `${(book.fundingRate * 100).toFixed(4)}%` : "-"}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-ink">
                          {book ? formatUsd(book.openInterestUsd) : "-"}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-ink">
                          {book ? formatUsd(book.volume24hUsd) : "-"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {activeTab === "shields" && (
        <Card variant="card" className="p-0 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <div className="flex items-center gap-2">
              <span className="text-mint">
                <ShieldIcon size={15} />
              </span>
              <h2 className="text-sm font-semibold text-ink">On-Chain Liquidation Shields</h2>
            </div>
            <span className="text-[11px] font-mono text-muted">trea_hedge::HedgePolicy PDAs</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-surface/60 text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Trader</th>
                  <th className="px-4 py-2.5 font-medium">Pair</th>
                  <th className="px-4 py-2.5 font-medium">PM Market</th>
                  <th className="px-4 py-2.5 text-right font-medium">Stake</th>
                  <th className="px-4 py-2.5 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-muted">
                      Loading HedgePolicy accounts...
                    </td>
                  </tr>
                ) : policies.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-muted">
                      No on-chain HedgePolicy shields registered yet.
                    </td>
                  </tr>
                ) : (
                  policies.map((p) => {
                    const isResolved = resolvedSet.has(p.pmMarket);
                    return (
                      <tr key={p.pubkey} className="hover:bg-hover/40 transition-colors">
                        <td className="px-4 py-2.5 font-mono text-ink">{shortenAddr(p.user)}</td>
                        <td className="px-4 py-2.5 font-mono">
                          <Badge variant={p.isLong ? "mint" : "red"} className="text-[10px]">
                            {p.isLong ? "LONG + NO" : "SHORT + YES"}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-muted">
                          <Link
                            to={`/outcomes/${p.pmMarket}`}
                            className="hover:text-mint transition-colors"
                          >
                            {shortenAddr(p.pmMarket)}
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-ink">
                          {formatUsd(p.hedgeStakeUsdc)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Badge variant={isResolved ? "neutral" : "mint"} className="text-[10px]">
                            {isResolved ? "Settled" : "Active"}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {activeTab === "settlements" && (
        <Card variant="card" className="p-0 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <div className="flex items-center gap-2">
              <span className="text-mint">
                <CheckCircleIcon size={15} />
              </span>
              <h2 className="text-sm font-semibold text-ink">Recent Trustless Settlements Feed</h2>
            </div>
            <span className="text-[11px] font-mono text-muted">
              {settlements.length} Resolved Markets
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-surface/60 text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Market</th>
                  <th className="px-4 py-2.5 font-medium">Oracle</th>
                  <th className="px-4 py-2.5 font-medium">Outcome</th>
                  <th className="px-4 py-2.5 font-medium">Resolved</th>
                  <th className="px-4 py-2.5 text-right font-medium">Explorer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-muted">
                      Loading settled markets...
                    </td>
                  </tr>
                ) : settlements.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-muted">
                      No resolved PM-AMM markets found yet.
                    </td>
                  </tr>
                ) : (
                  settlements.map((item) => (
                    <tr key={item.marketPubkey} className="hover:bg-hover/40 transition-colors">
                      <td className="px-4 py-2.5 font-semibold text-ink">{item.name}</td>
                      <td className="px-4 py-2.5">
                        <Badge
                          variant={item.source === "zkTLS Ed25519 Proof" ? "amber" : "mint"}
                          className="text-[10px]"
                        >
                          {item.source}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge
                          variant={item.outcome === "YES" ? "mint" : "red"}
                          className="text-[10px] font-mono"
                        >
                          {item.outcome}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-muted">
                        {item.resolvedAt && item.resolvedAt > 0
                          ? new Date(item.resolvedAt * 1000).toLocaleDateString()
                          : "-"}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <a
                          href={
                            item.txSignature
                              ? getExplorerTxUrl(item.txSignature)
                              : getExplorerAddressUrl(item.marketPubkey)
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-mint hover:underline"
                        >
                          <span>
                            {item.txSignature
                              ? `Tx ${shortenAddr(item.txSignature)}`
                              : `Market ${shortenAddr(item.marketPubkey)}`}
                          </span>
                          <ExternalLinkIcon size={11} />
                        </a>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </PageContainer>
  );
};
