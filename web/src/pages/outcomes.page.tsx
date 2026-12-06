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
} from "../lib/predictive";
import {
  useChainNowQuery,
  usePmAmmClient,
  usePmAmmMarketsQuery,
  usePmAmmUserPositionsQuery,
} from "../hooks/queries/usePmAmmQueries";
import { Button, EmptyState, SectionHeader, StatusBadge, Tabs } from "../components/ui";
import { PageContainer } from "../components/layout/PageContainer";
import { OutcomeCard } from "../components/outcomes/OutcomeCard";
import { PmAmmOutcomeCardSkeleton } from "../components/outcomes/PmAmmOutcomeCard.skeleton";
import { ROUTES } from "../router";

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

  const { data: allMarkets = [], isLoading: marketsLoading } = usePmAmmMarketsQuery(client, {
    refetchInterval: 12_000,
  });
  const { data: chainNow } = useChainNowQuery(connection, { refetchInterval: 12_000 });
  const liveMarkets = useMemo(
    () => allMarkets.filter((m) => isMarketTradeable(m.account, chainNow)),
    [allMarkets, chainNow]
  );
  const markets = filterMode === "live" ? liveMarkets : allMarkets;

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

  // Stable element identity: an unchanged `markets` array skips the whole card subtree.
  const marketCards = useMemo(
    () =>
      markets.slice(0, 12).map((m) => {
        const addr = m.publicKey.toBase58();
        return (
          <OutcomeCard
            key={addr}
            market={m}
            onSelect={() => navigate(`${ROUTES.outcomes}/${addr}`)}
            onPickOutcome={(outcome) =>
              navigate(`${ROUTES.outcomes}/${addr}`, { state: { side: outcome } })
            }
          />
        );
      }),
    [markets, navigate]
  );

  return (
    <PageContainer>
      <SectionHeader
        eyebrow="Prediction Markets"
        title="Outcomes"
        description="Pick an event to check the odds, see how results are verified, and trade YES or NO."
        rightSlot={
          <div className="flex flex-wrap items-center gap-2.5">
            <Tabs
              variant="segmented"
              value={filterMode}
              onChange={(v) => setFilterMode(v as "live" | "all")}
              items={[
                { value: "live", label: `Live (${liveMarkets.length})` },
                { value: "all", label: `All (${allMarkets.length})` },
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
            <Button
              variant="secondary"
              size="sm"
              className="bg-panel"
              onClick={() => navigate(ROUTES.trade)}
            >
              Your Outcomes
            </Button>
            <StatusBadge variant="emerald">
              <span className="h-1.5 w-1.5 rounded-full bg-long" />
              {liveMarkets.length} Live Markets
            </StatusBadge>
          </div>
        }
      />

      {marketsLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <PmAmmOutcomeCardSkeleton key={idx} />
          ))}
        </div>
      ) : markets.length === 0 ? (
        <EmptyState
          title={filterMode === "live" ? "No live liquid markets" : "No prediction markets yet"}
          description={
            filterMode === "live" && allMarkets.length > 0
              ? "All existing markets are either expired, resolved, or below $1 pool depth."
              : "Create a permissionless prediction market to start trading YES/NO."
          }
          action={
            <div className="flex items-center gap-2">
              <Button variant="primary" size="sm" onClick={openCreateModal}>
                Create Market
              </Button>
              {filterMode === "live" && allMarkets.length > 0 && (
                <Button variant="secondary" size="sm" onClick={() => setFilterMode("all")}>
                  Show All ({allMarkets.length})
                </Button>
              )}
            </div>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {marketCards}
        </div>
      )}

      {positions.length > 0 && (
        <div className="rounded-xl border border-border bg-panel p-5">
          <h3 className="text-sm font-semibold text-ink">Active Outcome Positions</h3>
          <div className="mt-3 flex flex-col gap-2">
            {positions.map((pos) => {
              const addr = pos.market.publicKey.toBase58();
              const title = decodeMarketName(pos.market.account.name as any, addr.slice(0, 8));
              return (
                <button
                  key={addr}
                  type="button"
                  onClick={() => navigate(`${ROUTES.outcomes}/${addr}`)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5 text-left text-xs transition-colors hover:border-mint/60"
                >
                  <div>
                    <div className="font-semibold text-ink">{title}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-muted">
                      {pos.yesBalance > 0.001 && `YES: ${pos.yesBalance.toFixed(2)} `}
                      {pos.noBalance > 0.001 && `NO: ${pos.noBalance.toFixed(2)}`}
                    </div>
                  </div>
                  <span className="font-semibold text-mint">Open →</span>
                </button>
              );
            })}
          </div>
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
