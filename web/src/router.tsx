import React, { Suspense, lazy, useMemo } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { AgentWalletInfo, ExecutionMode, OnChainPermitInfo, PaperTrade } from "./types";

const TokenDetailView = lazy(() =>
  import("./pages/trade.page").then((m) => ({ default: m.TokenDetailView }))
);
const OutcomeDetailView = lazy(() =>
  import("./pages/outcome-detail.page").then((m) => ({ default: m.OutcomeDetailView }))
);
const AgentWalletView = lazy(() =>
  import("./pages/wallet.page").then((m) => ({ default: m.AgentWalletView }))
);
const TrySandboxView = lazy(() =>
  import("./pages/outcomes.page").then((m) => ({ default: m.TrySandboxView }))
);
const StatsView = lazy(() =>
  import("./pages/stats.page").then((m) => ({ default: m.StatsView }))
);
const VaultsView = lazy(() =>
  import("./pages/vaults.page").then((m) => ({ default: m.VaultsView }))
);

export type AppRoute = "trade" | "outcomes" | "vaults" | "stats" | "wallet";

export const ROUTES = {
  trade: "/trade",
  outcomes: "/outcomes",
  vaults: "/vaults",
  stats: "/stats",
  wallet: "/wallet",
  walletSecurity: "/wallet/security",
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
  { route: "stats", path: ROUTES.stats, label: "Stats" },
];

export function useAppRouter() {
  const location = useLocation();
  const rrNavigate = useNavigate();

  const route: AppRoute = useMemo(() => {
    const clean = (location.pathname.replace(/\/+$/, "") || "/").toLowerCase();
    if (clean === "/outcomes" || clean.startsWith("/outcomes/")) return "outcomes";
    if (clean === "/vaults") return "vaults";
    if (clean === "/stats") return "stats";
    if (clean === "/wallet" || clean === "/wallet/security") return "wallet";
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

export function MainViewport(props: MainViewportProps) {
  const renderWalletView = (initialBottomTab: "positions" | "security") => (
    <AgentWalletView
      mainWalletAddress={props.mainWalletAddress}
      agentWallet={props.agentWallet}
      onAgentWalletChange={props.onAgentWalletChange}
      permitActive={props.permitActive}
      executionMode={props.executionMode}
      onChangeExecutionMode={props.onChangeExecutionMode}
      onChainPermit={props.onChainPermit}
      initialBottomTab={initialBottomTab}
      paperTrades={props.paperTrades}
      onRefreshWallet={props.onRefreshWallet}
      onSendPrompt={props.onSendPrompt}
      onSaveSecuritySettings={props.onSaveSecuritySettings}
      onRevokeSecurity={props.onRevokeSecurity}
      securitySaving={props.securitySaving}
      onOpenToken={(sym) => props.navigate(`${ROUTES.trade}/${sym}`)}
    />
  );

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
        <Route path={ROUTES.stats} element={<StatsView />} />
        <Route path={ROUTES.wallet} element={renderWalletView("positions")} />
        <Route path={ROUTES.walletSecurity} element={renderWalletView("security")} />
        <Route path="*" element={<Navigate to={ROUTES.trade} replace />} />
      </Routes>
    </Suspense>
  );
}
