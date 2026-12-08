import React, { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Connection } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { getTradingKeypair, touchTradingSession } from "../lib/tradingAccount";
import { CreatePredictionMarketModal } from "../components/outcomes/CreatePredictionMarketModal";
import { useAppStore } from "../store/useAppStore";
import { SOLANA_RPC_URL } from "../config";
import {
  decodeMarketName,
  isMarketTradeable,
  marketState,
} from "../lib/predictive";
import {
  useChainNowQuery,
  usePmAmmClient,
  usePmAmmMarketsQuery,
  usePmAmmUserPositionsQuery,
} from "../hooks/queries/usePmAmmQueries";
import { Button, EmptyState, SectionHeader, StatusBadge, Tabs } from "../components/ui";
import { TokenBadge } from "../components/ui/Icons";
import { PageContainer } from "../components/layout/PageContainer";
import { OutcomeCard } from "../components/outcomes/OutcomeCard";
import { PmAmmOutcomeCardSkeleton } from "../components/outcomes/PmAmmOutcomeCard.skeleton";
import { ROUTES } from "../router";

type AssetFilter = "ALL" | "SOL" | "BTC" | "ETH" | "EVENT";

const MARKETS_PAGE_SIZE = 25;

function inferBadgeSymbol(title: string): string {
  const upper = title.toUpperCase();
  if (upper.includes("BTC")) return "btc";
  if (upper.includes("ETH")) return "eth";
  if (upper.includes("NVDA")) return "nvda";
  if (upper.includes("TSLA")) return "tsla";
  if (upper.includes("AAPL")) return "aapl";
  return "sol";
}

function matchesAssetFilter(title: string, filter: AssetFilter): boolean {
  if (filter === "ALL") return true;
  const upper = title.toUpperCase();
  if (filter === "EVENT") {
    return !upper.includes("SOL") && !upper.includes("BTC") && !upper.includes("ETH");
  }
  return upper.includes(filter);
}

function formatExpiry(resolved: boolean, expired: boolean, secondsLeft: number): string {
  if (resolved) return "Resolved";
  if (expired || secondsLeft <= 0) return "Expired";
  if (secondsLeft < 3600) return `${Math.ceil(secondsLeft / 60)}m`;
  if (secondsLeft < 86400) return `${Math.floor(secondsLeft / 3600)}h ${Math.floor((secondsLeft % 3600) / 60)}m`;
  return `${Math.floor(secondsLeft / 86400)}d`;
}

export function TrySandboxView() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const sessionVersion = useAppStore((s) => s.sessionVersion);
  const agentWallet = useAppStore((s) => s.agentWallet);
  const ownerAddress = wallet.publicKey?.toBase58() || agentWallet?.ownerAddress || "";
  const connection = useMemo(() => new Connection(SOLANA_RPC_URL, "confirmed"), []);
  const tradingKeypair = useMemo(
    () => getTradingKeypair(ownerAddress),
    [ownerAddress, sessionVersion]
  );
  const client = usePmAmmClient(connection, tradingKeypair);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [filterMode, setFilterMode] = useState<"live" | "all">("live");
  const [assetFilter, setAssetFilter] = useState<AssetFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "grid">("grid");
  const [page, setPage] = useState(1);

  const { data: allMarkets = [], isLoading: marketsLoading } = usePmAmmMarketsQuery(client, {
    refetchInterval: 12_000,
  });
  const { data: chainNow } = useChainNowQuery(connection, { refetchInterval: 12_000 });
  const liveMarkets = useMemo(
    () => allMarkets.filter((m) => isMarketTradeable(m.account, chainNow)),
    [allMarkets, chainNow]
  );
  const baseMarkets = filterMode === "live" ? liveMarkets : allMarkets;
  const markets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return baseMarkets.filter((m) => {
      const addr = m.publicKey.toBase58();
      const title = decodeMarketName(m.account.name as any, addr.slice(0, 8));
      if (!matchesAssetFilter(title, assetFilter)) return false;
      if (q && !title.toLowerCase().includes(q) && !addr.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [baseMarkets, assetFilter, searchQuery]);

  const { data: positions = [] } = usePmAmmUserPositionsQuery(
    connection,
    tradingKeypair?.publicKey ?? null,
    allMarkets
  );

  const openCreateModal = useCallback(() => setCreateModalOpen(true), []);
  const closeCreateModal = useCallback(() => setCreateModalOpen(false), []);
  const getSigner = useCallback(async () => {
    if (!tradingKeypair) {
      throw new Error("Trading session locked. Click 'Establish Connection' first.");
    }
    touchTradingSession(ownerAddress);
    return tradingKeypair;
  }, [tradingKeypair, ownerAddress]);
  const handleMarketCreated = useCallback(() => {}, []);

  const totalPages = Math.max(1, Math.ceil(markets.length / MARKETS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedMarkets = useMemo(
    () =>
      markets.slice(
        (safePage - 1) * MARKETS_PAGE_SIZE,
        safePage * MARKETS_PAGE_SIZE
      ),
    [markets, safePage]
  );

  const marketCards = useMemo(
    () =>
      pagedMarkets.map((m) => {
        const addr = m.publicKey.toBase58();
        const paginationBar =
    markets.length > MARKETS_PAGE_SIZE ? (
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
        <span>
          Showing {(safePage - 1) * MARKETS_PAGE_SIZE + 1}–
          {Math.min(safePage * MARKETS_PAGE_SIZE, markets.length)} of {markets.length} markets
        </span>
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
    ) : null;

  return (
          <OutcomeCard
            key={addr}
            market={m}
            chainNow={chainNow}
            onSelect={() => navigate(`${ROUTES.outcomes}/${addr}`)}
            onPickOutcome={(outcome) =>
              navigate(`${ROUTES.outcomes}/${addr}`, { state: { side: outcome } })
            }
          />
        );
      }),
    [pagedMarkets, chainNow, navigate]
  );

  const paginationBar =
    markets.length > MARKETS_PAGE_SIZE ? (
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
        <span>
          Showing {(safePage - 1) * MARKETS_PAGE_SIZE + 1}–
          {Math.min(safePage * MARKETS_PAGE_SIZE, markets.length)} of {markets.length} markets
        </span>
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
    ) : null;

  return (
    <PageContainer>
      <SectionHeader
        eyebrow="Prediction Markets"
        title="Outcomes"
        description="Permissionless pm-AMM binary markets settled on-chain via Velocity Oracle or Reclaim zkTLS."
        rightSlot={
          <div className="flex flex-wrap items-center gap-2">
            <Tabs
              variant="segmented"
              value={filterMode}
              onChange={(v) => {
                setFilterMode(v as "live" | "all");
                setPage(1);
              }}
              items={[
                { value: "live", label: `Live (${liveMarkets.length})` },
                { value: "all", label: `All (${allMarkets.length})` },
              ]}
            />
            <Tabs
              variant="segmented"
              value={viewMode}
              onChange={(v) => setViewMode(v as "table" | "grid")}
              items={[
                { value: "table", label: "Table" },
                { value: "grid", label: "Grid" },
              ]}
            />
            <Button
              variant="primary"
              size="sm"
              className="gap-1.5"
              onClick={openCreateModal}
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              Create Market
            </Button>
          </div>
        }
      />

      {positions.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              Active Positions ({positions.length})
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate(ROUTES.trade)}
              className="text-mint hover:text-mint"
            >
              Trade Perps
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border/70 bg-panel/40 text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Market</th>
                  <th className="px-4 py-2 font-medium">Holdings</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {positions.map((pos) => {
                  const addr = pos.market.publicKey.toBase58();
                  const title = decodeMarketName(pos.market.account.name as any, addr.slice(0, 8));
                  const st = marketState(pos.market.account, chainNow);
                  const paginationBar =
    markets.length > MARKETS_PAGE_SIZE ? (
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
        <span>
          Showing {(safePage - 1) * MARKETS_PAGE_SIZE + 1}–
          {Math.min(safePage * MARKETS_PAGE_SIZE, markets.length)} of {markets.length} markets
        </span>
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
    ) : null;

  return (
                    <tr
                      key={addr}
                      onClick={() => navigate(`${ROUTES.outcomes}/${addr}`)}
                      className="cursor-pointer transition-colors hover:bg-hover/40"
                    >
                      <td className="px-4 py-2.5 font-medium text-ink">{title}</td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-ink">
                        <div className="flex items-center gap-2">
                          {pos.yesBalance > 0.001 && (
                            <span className="rounded bg-mint/10 px-1.5 py-0.5 text-mint">
                              YES {pos.yesBalance.toFixed(2)}
                            </span>
                          )}
                          {pos.noBalance > 0.001 && (
                            <span className="rounded bg-short/10 px-1.5 py-0.5 text-short">
                              NO {pos.noBalance.toFixed(2)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge variant={st.resolved ? "neutral" : st.expired ? "amber" : "emerald"}>
                          {st.resolved ? "Resolved" : st.expired ? "Expired" : "Live"}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span className="font-semibold text-mint">
                          {st.resolved ? "Claim" : "Manage"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {paginationBar && (
            <div className="border-t border-border px-4 py-2.5">
              {paginationBar}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["ALL", "SOL", "BTC", "ETH", "EVENT"] as AssetFilter[]).map((item) => (
            <Button
              key={item}
              variant={assetFilter === item ? "warmGold" : "secondary"}
              size="sm"
              onClick={() => {
                setAssetFilter(item);
                setPage(1);
              }}
            >
              {(item === "SOL" || item === "BTC" || item === "ETH") && (
                <TokenBadge symbol={item.toLowerCase()} size={14} />
              )}
              <span>{item === "ALL" ? "All Markets" : item === "EVENT" ? "Events" : item}</span>
            </Button>
          ))}
        </div>
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setPage(1);
          }}
          placeholder="Filter by title or PDA..."
          className="h-8 w-full rounded-lg border border-border bg-card px-3 text-xs text-ink placeholder:text-muted focus:border-mint/60 focus:outline-none sm:w-64"
        />
      </div>

      {marketsLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <PmAmmOutcomeCardSkeleton key={idx} />
          ))}
        </div>
      ) : markets.length === 0 ? (
        <EmptyState
          icon={
            <svg
              className="h-14 w-14 text-muted"
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="32"
                cy="32"
                r="26"
                className="stroke-border-hover"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
              <rect x="20" y="34" width="5" height="10" rx="1.5" className="fill-border-hover" />
              <rect x="29" y="27" width="5" height="17" rx="1.5" className="fill-mint/45" />
              <rect x="38" y="21" width="5" height="23" rx="1.5" className="fill-border-hover" />
              <path
                d="M19 25l10-5 12-4"
                className="stroke-mint"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="41" cy="16" r="2.5" className="fill-mint" />
            </svg>
          }
          title={filterMode === "live" ? "No matching live markets" : "No prediction markets found"}
          description={
            filterMode === "live" && allMarkets.length > 0
              ? "Try switching to All or clearing the active filter."
              : "Create a permissionless prediction market to start trading YES/NO."
          }
          action={
            <div className="flex items-center gap-2">
              <Button variant="primary" size="sm" onClick={openCreateModal}>
                Create Market
              </Button>
              {filterMode === "live" && allMarkets.length > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setFilterMode("all");
                    setPage(1);
                  }}
                >
                  Show All ({allMarkets.length})
                </Button>
              )}
            </div>
          }
        />
      ) : viewMode === "grid" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {marketCards}
          </div>
          {paginationBar && (
            <div className="rounded-xl border border-border bg-card px-4 py-2.5">
              {paginationBar}
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-panel/40 text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Market</th>
                  <th className="px-4 py-2.5 font-medium">Odds (YES / NO)</th>
                  <th className="px-4 py-2.5 text-right font-medium">Pool Depth</th>
                  <th className="px-4 py-2.5 text-right font-medium">Expiry</th>
                  <th className="px-4 py-2.5 text-right font-medium">Trade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {pagedMarkets.map((m) => {
                  const addr = m.publicKey.toBase58();
                  const st = marketState(m.account, chainNow);
                  const title = decodeMarketName(m.account.name as any, addr.slice(0, 8));
                  const badge = inferBadgeSymbol(title);
                  const yesPct = Math.max(1, Math.min(99, Math.round(st.price * 100)));
                  const noPct = 100 - yesPct;
                  const depthUsd = ((st.x + st.y) / 1_000_000) * 0.5;
                  const expiryLabel = formatExpiry(st.resolved, st.expired, st.secondsLeft);

                  const paginationBar =
    markets.length > MARKETS_PAGE_SIZE ? (
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
        <span>
          Showing {(safePage - 1) * MARKETS_PAGE_SIZE + 1}–
          {Math.min(safePage * MARKETS_PAGE_SIZE, markets.length)} of {markets.length} markets
        </span>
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
    ) : null;

  return (
                    <tr
                      key={addr}
                      onClick={() => navigate(`${ROUTES.outcomes}/${addr}`)}
                      className="cursor-pointer transition-colors hover:bg-hover/40"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <TokenBadge symbol={badge} size={20} />
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-ink">{title}</div>
                            <div className="font-mono text-[11px] text-muted">
                              {addr.slice(0, 6)}...{addr.slice(-4)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex w-44 flex-col gap-1">
                          <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                            <span className="font-semibold text-mint">YES {yesPct}%</span>
                            <span className="font-semibold text-short">NO {noPct}%</span>
                          </div>
                          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-short/25">
                            <div
                              className="h-full bg-mint"
                              style={{ width: `${yesPct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-ink">
                        ${depthUsd.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-muted">
                        <span
                          className={
                            st.resolved
                              ? "text-muted"
                              : st.expired
                                ? "text-amber-400"
                                : "text-ink"
                          }
                        >
                          {expiryLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="warmGold"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`${ROUTES.outcomes}/${addr}`, { state: { side: "yes" } });
                            }}
                            className="px-2.5 py-1 font-mono text-[11px]"
                          >
                            YES {yesPct}¢
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`${ROUTES.outcomes}/${addr}`, { state: { side: "no" } });
                            }}
                            className="px-2.5 py-1 font-mono text-[11px]"
                          >
                            NO {noPct}¢
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {paginationBar && (
            <div className="border-t border-border px-4 py-2.5">
              {paginationBar}
            </div>
          )}
        </div>
      )}

      <CreatePredictionMarketModal
        open={createModalOpen}
        onClose={closeCreateModal}
        connection={connection}
        getSigner={getSigner}
        onCreated={handleMarketCreated}
      />
    </PageContainer>
  );
}
