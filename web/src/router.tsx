import React, { Suspense, lazy, useMemo } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { AgentWalletInfo, ExecutionMode, OnChainPermitInfo, PaperTrade } from "./types";

const TokenDetailView = lazy(() =>
  import("./pages/trade.page").then((m) => ({ default: m.TokenDetailView }))
);
const OutcomeDetailView = lazy(() =>
  import("./pages/outcome-detail.page").then((m) => ({ default: m.OutcomeDetailView }))
);
const TrySandboxView = lazy(() =>
  import("./pages/outcomes.page").then((m) => ({ default: m.TrySandboxView }))
);
const StatsView = lazy(() =>
  import("./pages/stats.page").then((m) => ({ default: m.StatsView }))
);
const LeaderboardView = lazy(() =>
  import("./pages/leaderboard.page").then((m) => ({ default: m.LeaderboardView }))
);
const VaultsView = lazy(() =>
  import("./pages/vaults.page").then((m) => ({ default: m.VaultsView }))
);
const VaultDetailView = lazy(() =>
  import("./pages/vault-detail.page").then((m) => ({ default: m.VaultDetailView }))
);

export type AppRoute = "trade" | "outcomes" | "vaults" | "leaderboard" | "stats";

export const ROUTES = {
  trade: "/trade",
  outcomes: "/outcomes",
  vaults: "/vaults",
  leaderboard: "/leaderboard",
  stats: "/stats",
} as const;

export interface NavItemConfig {
  route: AppRoute;
  path: string;
  label: string;
  requiresAgentWallet?: boolean;
}

export const NAV_ITEMS: NavItemConfig[] = [
  { route: "trade", path: ROUTES.trade, label: "Trade" },
  { route: "outcomes", path: ROUTES.outcomes, label: "Outcomes" },
  { route: "vaults", path: ROUTES.vaults, label: "Vaults" },
  { route: "leaderboard", path: ROUTES.leaderboard, label: "Leaderboard" },
  { route: "stats", path: ROUTES.stats, label: "Stats" },
];

export function useAppRouter() {
  const location = useLocation();
  const rrNavigate = useNavigate();

  const route: AppRoute = useMemo(() => {
    const clean = (location.pathname.replace(/\/+$/, "") || "/").toLowerCase();
    if (clean === "/outcomes" || clean.startsWith("/outcomes/")) return "outcomes";
    if (clean === "/vaults" || clean.startsWith("/vaults/")) return "vaults";
    if (clean === "/leaderboard") return "leaderboard";
    if (clean === "/stats") return "stats";
    return "trade";
  }, [location.pathname]);

  return {
    route,
    navigate: (to: string) => rrNavigate(to),
  };
}

interface MainViewportProps {
  route?: AppRoute;
  navigate: (to: string) => void;
  mainWalletAddress: string;
  agentWallet: AgentWalletInfo | null;
  onAgentWalletChange?: (wallet: AgentWalletInfo) => void;
  permitActive: boolean;
  executionMode: ExecutionMode;
  onChangeExecutionMode: (mode: ExecutionMode) => void;
  onChainPermit: OnChainPermitInfo | null;
  paperTrades: PaperTrade[];
  onRefreshWallet: () => void;
  onSendPrompt: (prompt: string) => void;
  onSaveSecuritySettings: (settings: { dailyBudgetUsd: number; slippageBps: number }) => Promise<void>;
  onRevokeSecurity: () => Promise<void>;
  securitySaving: boolean;
}

function TokenDetailRoute({
  mainWalletAddress,
  paperTrades,
  navigate,
  onSendPrompt,
}: {
  mainWalletAddress: string;
  paperTrades: PaperTrade[];
  navigate: (to: string) => void;
  onSendPrompt: (prompt: string) => void;
}) {
  const { symbol } = useParams<{ symbol: string }>();
  return (
    <TokenDetailView
      symbol={(symbol || "SOL").toUpperCase()}
      mainWalletAddress={mainWalletAddress}
      paperTrades={paperTrades}
      onBack={() => navigate(ROUTES.trade)}
      onSelectToken={(sym) => navigate(`${ROUTES.trade}/${sym}`)}
      onSendPrompt={onSendPrompt}
    />
  );
}

function OutcomeDetailRoute({ navigate }: { navigate: (to: string) => void }) {
  const { marketId } = useParams<{ marketId: string }>();
  const location = useLocation();
  const initialSide = (location.state as { side?: "yes" | "no" } | null)?.side || "yes";
  return (
    <OutcomeDetailView
      marketId={marketId || ""}
      initialSide={initialSide}
      onBack={() => navigate(ROUTES.outcomes)}
    />
  );
}

function VaultDetailRoute({ navigate }: { navigate: (to: string) => void }) {
  const { vaultId } = useParams<{ vaultId: string }>();
  const parsed = Number(vaultId);
  return (
    <VaultDetailView
      vaultId={Number.isFinite(parsed) && parsed >= 0 ? parsed : 0}
      onBack={() => navigate(ROUTES.vaults)}
    />
  );
}

export function MainViewport(props: MainViewportProps) {
  return (
    <Suspense
      fallback={
        <div className="flex h-full min-h-[240px] items-center justify-center text-xs text-muted">
          Loading view...
        </div>
      }
    >
      <Routes>
        <Route path="/" element={<Navigate to={ROUTES.trade} replace />} />
        <Route
          path={ROUTES.trade}
          element={
            <TokenDetailRoute
              mainWalletAddress={props.mainWalletAddress}
              paperTrades={props.paperTrades}
              navigate={props.navigate}
              onSendPrompt={props.onSendPrompt}
            />
          }
        />
        <Route
          path={`${ROUTES.trade}/:symbol`}
          element={
            <TokenDetailRoute
              mainWalletAddress={props.mainWalletAddress}
              paperTrades={props.paperTrades}
              navigate={props.navigate}
              onSendPrompt={props.onSendPrompt}
            />
          }
        />
        <Route path={ROUTES.outcomes} element={<TrySandboxView />} />
        <Route path={`${ROUTES.outcomes}/:marketId`} element={<OutcomeDetailRoute navigate={props.navigate} />} />
        <Route path={ROUTES.vaults} element={<VaultsView />} />
        <Route path={`${ROUTES.vaults}/:vaultId`} element={<VaultDetailRoute navigate={props.navigate} />} />
        <Route path={ROUTES.leaderboard} element={<LeaderboardView />} />
        <Route path={ROUTES.stats} element={<StatsView />} />
        <Route path="*" element={<Navigate to={ROUTES.trade} replace />} />
      </Routes>
    </Suspense>
  );
}
