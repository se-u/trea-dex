import React, { useMemo, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { useQuery } from "@tanstack/react-query";
import { PM_AMM_COLLATERAL_MINT, PM_AMM_PROGRAM_ID, SOLANA_RPC_URL, getExplorerAddressUrl } from "../config";
import { Badge, Card, CoinGeckoAttribution, Input } from "../components/ui";
import { PageContainer } from "../components/layout/PageContainer";
import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  SearchIcon,
  ShieldIcon,
  SortIcon,
} from "../components/ui/Icons";
import { fetchCoinGeckoSpotPrices } from "../lib/coingecko";
import {
  marketState,
  type MarketListItem,
} from "../lib/predictive";
import { useChainNowQuery, usePmAmmMarketsQuery } from "../hooks/queries/usePmAmmQueries";
import {
  fetchAllHedgePolicies,
  fetchMarketRulesMap,
  type HedgePolicyInfo,
  type MarketRuleInfo,
} from "../lib/trea-hedge";
import { fetchGlobalOrderHistory } from "../lib/supabase";

const READONLY_WALLET = {
  publicKey: PublicKey.default,
  signTransaction: async <T,>(tx: T) => tx,
  signAllTransactions: async <T,>(txs: T[]) => txs,
} as unknown as Wallet;

type TimeWindow = "24h" | "7d" | "30d" | "all";
type SortField = "totalPnl" | "perpsPnl" | "pmPnl" | "volume";

interface LeaderboardEntry {
  wallet: string;
  perpsPnlUsd: number;
  pmPnlUsd: number;
  totalPnlUsd: number;
  volumeUsd: number;
  activeShields: number;
  tradeCount: number;
}

function shortenAddr(addr: string): string {
  if (!addr || addr.length < 10) return addr;
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

function formatUsd(val: number): string {
  if (!Number.isFinite(val)) return "$0.00";
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(2)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

function formatSignedUsd(val: number): string {
  if (!Number.isFinite(val) || Math.abs(val) < 0.005) return "$0.00";
  return `${val > 0 ? "+" : ""}${formatUsd(val)}`;
}

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) {
    return (
      <span className="inline-flex items-center rounded-md border border-amber-400/40 bg-amber-400/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
        NO.1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="inline-flex items-center rounded-md border border-slate-300/35 bg-slate-300/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-200">
        NO.2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span className="inline-flex items-center rounded-md border border-purple-400/35 bg-purple-400/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-purple-300">
        NO.3
      </span>
    );
  }
  return <span className="font-mono text-xs text-muted">#{rank}</span>;
}

export const LeaderboardView: React.FC = () => {
  const connection = useMemo(() => new Connection(SOLANA_RPC_URL, "confirmed"), []);
  const client = useMemo(() => {
    const provider = new AnchorProvider(connection, READONLY_WALLET, { commitment: "confirmed" });
    return PmAmmClient.fromProvider(
      provider,
      new PublicKey(PM_AMM_PROGRAM_ID),
      new PublicKey(PM_AMM_COLLATERAL_MINT)
    );
  }, [connection]);

  const [windowFilter, setWindowFilter] = useState<TimeWindow>("30d");
  const [sortBy, setSortBy] = useState<SortField>("totalPnl");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [copiedWallet, setCopiedWallet] = useState<string | null>(null);
  const pageSize = 10;

  const { data: markets = [], isLoading: marketsLoading } = usePmAmmMarketsQuery(client);
  const { data: chainNow } = useChainNowQuery(connection);

  const { data: rulesMap = new Map<string, MarketRuleInfo>(), isLoading: rulesLoading } = useQuery({
    queryKey: ["resolver", "marketRules"],
    queryFn: () => fetchMarketRulesMap(connection),
    staleTime: 60_000,
    retry: 1,
    retryDelay: 400,
  });

  const { data: policies = [], isLoading: policiesLoading } = useQuery<HedgePolicyInfo[]>({
    queryKey: ["resolver", "hedgePolicies"],
    queryFn: () => fetchAllHedgePolicies(connection),
    staleTime: 60_000,
    retry: 1,
    retryDelay: 400,
  });

  const { data: orders = [], isLoading: ordersLoading } = useQuery({
    queryKey: ["leaderboard", "globalOrders"],
    queryFn: () => fetchGlobalOrderHistory(500),
    staleTime: 60_000,
    retry: 1,
    retryDelay: 400,
  });

  const { data: spotPrices = {}, isLoading: spotsLoading } = useQuery<Record<string, number>>({
    queryKey: ["coingecko", "spotPrices"],
    queryFn: () => fetchCoinGeckoSpotPrices(),
    staleTime: 60_000,
    retry: 1,
    retryDelay: 400,
  });

  const syncing = marketsLoading || rulesLoading || policiesLoading || ordersLoading || spotsLoading;
  const loading = ordersLoading && policiesLoading;

  const entries = useMemo<LeaderboardEntry[]>(() => {
    const nowMs = Date.now();
    const cutoffMs =
      windowFilter === "24h"
        ? nowMs - 24 * 3600_000
        : windowFilter === "7d"
        ? nowMs - 7 * 24 * 3600_000
        : windowFilter === "30d"
        ? nowMs - 30 * 24 * 3600_000
        : 0;

    const pmNowMs = chainNow ? chainNow * 1000 : nowMs;
    const pmCutoffMs =
      windowFilter === "24h"
        ? pmNowMs - 24 * 3600_000
        : windowFilter === "7d"
        ? pmNowMs - 7 * 24 * 3600_000
        : windowFilter === "30d"
        ? pmNowMs - 30 * 24 * 3600_000
        : 0;
    const marketsByKey = new Map<string, MarketListItem>();
    for (const mk of markets) {
      marketsByKey.set(mk.publicKey.toBase58(), mk);
    }

    const map = new Map<string, LeaderboardEntry>();
    const ensure = (wallet: string) => {
      let row = map.get(wallet);
      if (!row) {
        row = {
          wallet,
          perpsPnlUsd: 0,
          pmPnlUsd: 0,
          totalPnlUsd: 0,
          volumeUsd: 0,
          activeShields: 0,
          tradeCount: 0,
        };
        map.set(wallet, row);
      }
      return row;
    };

    for (const o of orders) {
      if (o.status !== "Filled" || !o.walletAddress) continue;
      if (cutoffMs > 0 && o.createdAt) {
        const ts = Date.parse(o.createdAt);
        if (Number.isFinite(ts) && ts < cutoffMs) continue;
      }
      const row = ensure(o.walletAddress);
      const notional = o.totalAmount > 0 ? o.totalAmount : o.filledAmount * (o.avgPrice ?? 0);
      if (Number.isFinite(notional) && notional > 0) {
        row.volumeUsd += notional;
      }
      row.tradeCount += 1;

      const assetKey = o.asset.replace(/-PERP$/i, "").toUpperCase();
      const mark = spotPrices[assetKey];
      if (mark && o.avgPrice && o.avgPrice > 0) {
        const baseQty = o.filledAmount > 0 ? o.filledAmount : notional / o.avgPrice;
        const delta = o.side === "long" ? mark - o.avgPrice : o.avgPrice - mark;
        if (Number.isFinite(baseQty * delta)) {
          row.perpsPnlUsd += baseQty * delta;
        }
      }
    }

    for (const p of policies) {
      if (pmCutoffMs > 0 && p.createdAt > 0 && p.createdAt * 1000 < pmCutoffMs) continue;
      const row = ensure(p.user);
      row.volumeUsd += p.hedgeStakeUsdc;
      row.tradeCount += 1;

      const m = marketsByKey.get(p.pmMarket);
      const rule = rulesMap.get(p.pmMarket);
      if (m || rule) {
        const st = m ? marketState(m.account, chainNow) : null;
        const isResolved = Boolean(st?.resolved || rule?.resolved);
        if (!isResolved) {
          row.activeShields += 1;
        } else {
          const winnerYes = st?.winner ? st.winner === "yes" : Boolean(rule?.winningYes);
          const won = winnerYes === p.hedgeIsYes;
          row.pmPnlUsd += won ? p.hedgeStakeUsdc * 0.96 : -p.hedgeStakeUsdc;
        }
      }
    }

    for (const row of map.values()) {
      row.totalPnlUsd = row.perpsPnlUsd + row.pmPnlUsd;
    }

    let list = Array.from(map.values());

    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((r) => r.wallet.toLowerCase().includes(q));
    }

    list.sort((a, b) => {
      if (sortBy === "perpsPnl") {
        return b.perpsPnlUsd - a.perpsPnlUsd || b.volumeUsd - a.volumeUsd || a.wallet.localeCompare(b.wallet);
      }
      if (sortBy === "pmPnl") {
        return b.pmPnlUsd - a.pmPnlUsd || b.activeShields - a.activeShields || b.volumeUsd - a.volumeUsd || a.wallet.localeCompare(b.wallet);
      }
      if (sortBy === "volume") {
        return b.volumeUsd - a.volumeUsd || b.totalPnlUsd - a.totalPnlUsd || a.wallet.localeCompare(b.wallet);
      }
      return b.totalPnlUsd - a.totalPnlUsd || b.volumeUsd - a.volumeUsd || a.wallet.localeCompare(b.wallet);
    });

    return list;
  }, [chainNow, markets, orders, policies, rulesMap, search, sortBy, spotPrices, windowFilter]);

  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = entries.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleSort = (field: SortField) => {
    setSortBy(field);
    setPage(1);
  };

  const handleCopy = (addr: string) => {
    navigator.clipboard?.writeText(addr).catch(() => {});
    setCopiedWallet(addr);
    setTimeout(() => setCopiedWallet(null), 1400);
  };

  return (
    <PageContainer>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Badge variant="mint" className="uppercase">
            Cross-Market PnL
          </Badge>
          <h1 className="mt-2 text-xl sm:text-2xl font-semibold tracking-tight text-ink">
            Traders Leaderboard
          </h1>
          <p className="mt-1 text-sm text-muted">
            Top wallets ranked by Perps and Prediction Market PnL across Velocity &amp; pm-AMM.
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg border border-border bg-surface p-1">
          {(["24h", "7d", "30d", "all"] as TimeWindow[]).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => {
                setWindowFilter(w);
                setPage(1);
              }}
              className={`rounded-md px-2.5 py-1 text-xs font-mono uppercase transition-colors ${
                windowFilter === w
                  ? "bg-card text-ink shadow-sm border border-border"
                  : "text-muted hover:text-ink"
              }`}
            >
              {w === "all" ? "All-time" : w}
            </button>
          ))}
        </div>
      </div>

      <Card variant="card" className="p-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <span className="text-xs font-medium text-muted">
            Click any column header to sort by Total, Perps, Prediction Market PnL, or Volume
          </span>

          <div className="relative w-full sm:w-64">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted">
              <SearchIcon size={14} />
            </span>
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by wallet address..."
              className="pl-8"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-surface/60 text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Ranking</th>
                <th className="px-4 py-2.5 font-medium">Wallet</th>
                <th className="px-4 py-2.5 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("perpsPnl")}
                    className={`inline-flex items-center gap-1 hover:text-ink ${
                      sortBy === "perpsPnl" ? "text-mint" : ""
                    }`}
                  >
                    <span>Perps PnL</span>
                    <SortIcon size={12} />
                  </button>
                </th>
                <th className="px-4 py-2.5 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("pmPnl")}
                    className={`inline-flex items-center gap-1 hover:text-ink ${
                      sortBy === "pmPnl" ? "text-mint" : ""
                    }`}
                  >
                    <span>Prediction Market PnL</span>
                    <SortIcon size={12} />
                  </button>
                </th>
                <th className="px-4 py-2.5 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("totalPnl")}
                    className={`inline-flex items-center gap-1 hover:text-ink ${
                      sortBy === "totalPnl" ? "text-mint" : ""
                    }`}
                  >
                    <span>Total PnL</span>
                    <SortIcon size={12} />
                  </button>
                </th>
                <th className="px-4 py-2.5 font-medium text-right">
                  <button
                    type="button"
                    onClick={() => handleSort("volume")}
                    className={`inline-flex items-center gap-1 hover:text-ink ${
                      sortBy === "volume" ? "text-mint" : ""
                    }`}
                  >
                    <span>Volume</span>
                    <SortIcon size={12} />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    Loading leaderboard...
                  </td>
                </tr>
              ) : paged.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    No trader PnL records match your filter yet.
                  </td>
                </tr>
              ) : (
                paged.map((row, idx) => {
                  const rank = (safePage - 1) * pageSize + idx + 1;
                  return (
                    <tr key={row.wallet} className="hover:bg-hover/40 transition-colors">
                      <td className="px-4 py-3">
                        <RankBadge rank={rank} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 font-mono text-ink">
                          <a
                            href={getExplorerAddressUrl(row.wallet)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 hover:text-mint transition-colors"
                          >
                            <span>{shortenAddr(row.wallet)}</span>
                            <ExternalLinkIcon size={11} />
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopy(row.wallet)}
                            title="Copy wallet address"
                            className="text-muted hover:text-ink transition-colors"
                          >
                            {copiedWallet === row.wallet ? (
                              <CheckIcon size={12} />
                            ) : (
                              <CopyIcon size={12} />
                            )}
                          </button>
                          {row.activeShields > 0 && (
                            <span className="inline-flex items-center gap-1 rounded bg-mint/10 px-1.5 py-0.5 text-[10px] text-mint">
                              <ShieldIcon size={10} />
                              {row.activeShields}
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono ${
                          row.perpsPnlUsd >= 0 ? "text-mint" : "text-red"
                        }`}
                      >
                        {formatSignedUsd(row.perpsPnlUsd)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono ${
                          row.pmPnlUsd >= 0 ? "text-mint" : "text-red"
                        }`}
                      >
                        {formatSignedUsd(row.pmPnlUsd)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold ${
                          row.totalPnlUsd >= 0 ? "text-mint" : "text-red"
                        }`}
                      >
                        {formatSignedUsd(row.totalPnlUsd)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-ink">
                        {formatUsd(row.volumeUsd)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-[11px] text-muted">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              Showing {paged.length} of {entries.length} wallets · Perps PnL marked vs CoinGecko Spot
            </span>
            {syncing && (
              <>
                <span className="text-border">·</span>
                <span className="text-mint">Syncing live data...</span>
              </>
            )}
            <span className="text-border">·</span>
            <CoinGeckoAttribution prefix="Spot prices by" />
          </div>
          <div className="flex items-center gap-1.5 font-mono">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-border px-2 py-1 text-ink disabled:opacity-40 hover:bg-hover/40"
            >
              Prev
            </button>
            <span className="px-2">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border border-border px-2 py-1 text-ink disabled:opacity-40 hover:bg-hover/40"
            >
              Next
            </button>
          </div>
        </div>
      </Card>
    </PageContainer>
  );
};
