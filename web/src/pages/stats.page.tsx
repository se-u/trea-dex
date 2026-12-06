import React, { useEffect, useMemo, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { i80f48ToNumber } from "@pm-amm/sdk/math";
import {
  PERP_PM_RESOLVER_PROGRAM_ID,
  PM_AMM_COLLATERAL_MINT,
  PM_AMM_PROGRAM_ID,
  SOLANA_RPC_URL,
} from "../config";
import { Badge, Card } from "../components/ui";
import { PageContainer } from "../components/layout/PageContainer";
import { CheckCircleIcon, ExternalLinkIcon, ShieldIcon } from "../components/ui/Icons";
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

const READONLY_WALLET = {
  publicKey: PublicKey.default,
  signTransaction: async <T,>(tx: T) => tx,
  signAllTransactions: async <T,>(txs: T[]) => txs,
} as unknown as Wallet;

function shortenAddr(addr: string): string {
  if (!addr || addr.length < 10) return addr;
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

function formatUsd(val: number): string {
  if (!Number.isFinite(val)) return "$0.00";
  if (Math.abs(val) >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (Math.abs(val) >= 1_000) return `$${(val / 1_000).toFixed(2)}K`;
  return `$${val.toFixed(2)}`;
}

interface LeaderboardRow {
  wallet: string;
  hedgedVolumeUsd: number;
  activeShields: number;
  tvlProtectedUsd: number;
  netProtectedPnlUsd: number;
}

interface SettlementItem {
  marketPubkey: string;
  name: string;
  source: "Velocity Oracle" | "zkTLS Ed25519 Proof";
  outcome: "YES" | "NO";
  resolvedAt: number | null;
  txSignature: string | null;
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

  const [markets, setMarkets] = useState<MarketListItem[]>([]);
  const [rulesMap, setRulesMap] = useState<Map<string, MarketRuleInfo>>(new Map());
  const [policies, setPolicies] = useState<HedgePolicyInfo[]>([]);
  const [orders, setOrders] = useState<GlobalOrderHistoryRow[]>([]);
  const [settlementTxs, setSettlementTxs] = useState<Record<string, string | null>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadStats() {
      try {
        const [mList, rMap, hPolicies, gOrders] = await Promise.all([
          fetchAllPmAmmMarkets(client).catch(() => []),
          fetchMarketRulesMap(connection).catch(() => new Map<string, MarketRuleInfo>()),
          fetchAllHedgePolicies(connection).catch(() => []),
          fetchGlobalOrderHistory(200).catch(() => []),
        ]);
        if (!active) return;
        setMarkets(mList);
        setRulesMap(rMap);
        setPolicies(hPolicies);
        setOrders(gOrders);

        const resolvedMarkets = mList.filter((m) => {
          const st = marketState(m.account);
          const rule = rMap.get(m.publicKey.toBase58());
          return st.resolved || Boolean(rule?.resolved);
        });

        const sigEntries = await Promise.all(
          resolvedMarkets.slice(0, 12).map(async (m) => {
            const key = m.publicKey.toBase58();
            try {
              const sigs = await connection.getSignaturesForAddress(m.publicKey, { limit: 1 });
              return [key, sigs[0]?.signature ?? null] as const;
            } catch {
              return [key, null] as const;
            }
          })
        );
        if (active) {
          setSettlementTxs(Object.fromEntries(sigEntries));
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    loadStats();
    return () => {
      active = false;
    };
  }, [client, connection]);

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

  const totalVolumeUsd = perpsVolumeUsd + pmAmmReservesUsd;

  const activePolicies = useMemo(() => {
    const resolvedSet = new Set(
      markets
        .filter((m) => {
          const st = marketState(m.account);
          const rule = rulesMap.get(m.publicKey.toBase58());
          return st.resolved || Boolean(rule?.resolved);
        })
        .map((m) => m.publicKey.toBase58())
    );
    return policies.filter((p) => !resolvedSet.has(p.pmMarket));
  }, [markets, policies, rulesMap]);

  const tvlProtectedUsd = useMemo(
    () => activePolicies.reduce((acc, p) => acc + p.hedgeStakeUsdc, 0),
    [activePolicies]
  );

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
      .map((m) => {
        const key = m.publicKey.toBase58();
        const st = marketState(m.account);
        const rule = rulesMap.get(key);
        const isResolved = st.resolved || Boolean(rule?.resolved);
        if (!isResolved) return null;

        const outcome: "YES" | "NO" =
          st.winner === "yes"
            ? "YES"
            : st.winner === "no"
              ? "NO"
              : rule?.winningYes
                ? "YES"
                : "NO";
        const source: "Velocity Oracle" | "zkTLS Ed25519 Proof" =
          rule?.ruleKind === 2 ? "zkTLS Ed25519 Proof" : "Velocity Oracle";

        return {
          marketPubkey: key,
          name: decodeMarketName((m.account as { name?: string | number[] }).name, shortenAddr(key)),
          source,
          outcome,
          resolvedAt: rule?.resolvedAt ?? null,
          txSignature: settlementTxs[key] ?? null,
        };
      })
      .filter((x): x is SettlementItem => Boolean(x))
      .sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0));
  }, [markets, rulesMap, settlementTxs]);

  const leaderboard = useMemo<LeaderboardRow[]>(() => {
    const map = new Map<string, LeaderboardRow>();
    const ensureRow = (wallet: string) => {
      let row = map.get(wallet);
      if (!row) {
        row = {
          wallet,
          hedgedVolumeUsd: 0,
          activeShields: 0,
          tvlProtectedUsd: 0,
          netProtectedPnlUsd: 0,
        };
        map.set(wallet, row);
      }
      return row;
    };

    for (const p of policies) {
      const row = ensureRow(p.user);
      const isActive = activePolicies.some((ap) => ap.pubkey === p.pubkey);
      if (isActive) row.activeShields += 1;
      row.tvlProtectedUsd += p.hedgeStakeUsdc;
      row.hedgedVolumeUsd += p.hedgeStakeUsdc;

      const m = markets.find((mk) => mk.publicKey.toBase58() === p.pmMarket);
      if (m) {
        const st = marketState(m.account);
        const rule = rulesMap.get(p.pmMarket);
        const isResolved = st.resolved || Boolean(rule?.resolved);
        if (isResolved) {
          const winnerYes = st.winner ? st.winner === "yes" : Boolean(rule?.winningYes);
          const won = winnerYes === p.hedgeIsYes;
          row.netProtectedPnlUsd += won ? p.hedgeStakeUsdc * 0.96 : -p.hedgeStakeUsdc;
        }
      }
    }

    for (const o of orders) {
      if (o.status !== "Filled" || !o.walletAddress) continue;
      const row = ensureRow(o.walletAddress);
      const notional = o.totalAmount > 0 ? o.totalAmount : o.filledAmount * (o.avgPrice ?? 0);
      row.hedgedVolumeUsd += Number.isFinite(notional) ? notional : 0;
    }

    return Array.from(map.values())
      .sort((a, b) => b.hedgedVolumeUsd - a.hedgedVolumeUsd || b.activeShields - a.activeShields)
      .slice(0, 15);
  }, [activePolicies, markets, orders, policies, rulesMap]);

  return (
    <PageContainer>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Badge variant="mint" className="uppercase">
            On-Chain Telemetry
          </Badge>
          <h1 className="mt-2 text-xl sm:text-2xl font-semibold tracking-tight text-ink">
            Protocol Traction &amp; Shield Analytics
          </h1>
          <p className="mt-1 text-sm text-muted">
            Live Solana state across Velocity Perps, pm-AMM pools, and trea_hedge liquidation shields.
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono text-muted">
          <a
            href={`https://explorer.solana.com/address/${PM_AMM_PROGRAM_ID}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:text-mint transition-colors"
          >
            <span>pm-AMM: {shortenAddr(PM_AMM_PROGRAM_ID)}</span>
            <ExternalLinkIcon size={11} />
          </a>
          <span>·</span>
          <a
            href={`https://explorer.solana.com/address/${PERP_PM_RESOLVER_PROGRAM_ID}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:text-mint transition-colors"
          >
            <span>trea_hedge: {shortenAddr(PERP_PM_RESOLVER_PROGRAM_ID)}</span>
            <ExternalLinkIcon size={11} />
          </a>
        </div>
      </div>

      {/* Bagian Atas: Compact Metrics Strip */}
      <div className="grid grid-cols-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3">
          <div className="text-[11px] text-muted">Total Protected Perp Volume</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-ink">
            {loading ? "..." : formatUsd(totalVolumeUsd)}
          </div>
          <div className="text-[11px] text-muted">
            {loading ? "" : `Perps ${formatUsd(perpsVolumeUsd)} · PM-AMM ${formatUsd(pmAmmReservesUsd)}`}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-muted">pm-AMM Liquidity &amp; Fees</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-ink">
            {loading ? "..." : `L₀ ${formatUsd(liquidityStats.totalL0)}`}
          </div>
          <div className="text-[11px] text-muted">
            {loading ? "" : `L_eff ${formatUsd(liquidityStats.totalLEff)} · 2% Fee`}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-muted">Active Liquidation Shields</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-ink">
            {loading ? "..." : `${activePolicies.length} Shields`}
          </div>
          <div className="text-[11px] text-muted">
            {loading ? "" : `TVL Protected: ${formatUsd(tvlProtectedUsd)}`}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-muted">Trustless Settlements</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-ink">
            {loading ? "..." : settlements.length}
          </div>
          <div className="text-[11px] text-muted">
            {loading ? "" : `${markets.length} Total PM-AMM Markets`}
          </div>
        </div>
      </div>

      {/* Bagian Tengah: Top Protected Traders Leaderboard */}
      <Card variant="card" className="p-0 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <span className="text-mint">
              <ShieldIcon size={15} />
            </span>
            <h2 className="text-sm font-semibold text-ink">Top Protected Traders Leaderboard</h2>
          </div>
          <span className="text-[11px] font-mono text-muted">
            Supabase + On-Chain HedgePolicy
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-surface/60 text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Rank</th>
                <th className="px-4 py-2.5 font-medium">Trader</th>
                <th className="px-4 py-2.5 font-medium text-right">Hedged Volume</th>
                <th className="px-4 py-2.5 font-medium text-right">Active Shields</th>
                <th className="px-4 py-2.5 font-medium text-right">TVL Protected</th>
                <th className="px-4 py-2.5 font-medium text-right">Net Protected PnL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-muted">
                    Loading leaderboard data...
                  </td>
                </tr>
              ) : leaderboard.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-muted">
                    No protected trader activity indexed yet.
                  </td>
                </tr>
              ) : (
                leaderboard.map((row, idx) => (
                  <tr key={row.wallet} className="hover:bg-hover/40 transition-colors">
                    <td className="px-4 py-2.5 font-mono text-muted">#{idx + 1}</td>
                    <td className="px-4 py-2.5 font-mono text-ink">
                      <a
                        href={`https://explorer.solana.com/address/${row.wallet}`}
                        target="_blank"
                        rel="noreferrer"
                        className="hover:text-mint transition-colors"
                      >
                        {shortenAddr(row.wallet)}
                      </a>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-ink">
                      {formatUsd(row.hedgedVolumeUsd)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-mint">
                      {row.activeShields}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-ink">
                      {formatUsd(row.tvlProtectedUsd)}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono ${
                        row.netProtectedPnlUsd >= 0 ? "text-mint" : "text-red"
                      }`}
                    >
                      {row.netProtectedPnlUsd >= 0 ? "+" : ""}
                      {formatUsd(row.netProtectedPnlUsd)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Bagian Bawah: Recent Trustless Settlements Feed */}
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
                            ? `https://explorer.solana.com/tx/${item.txSignature}`
                            : `https://explorer.solana.com/address/${item.marketPubkey}`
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
    </PageContainer>
  );
};
