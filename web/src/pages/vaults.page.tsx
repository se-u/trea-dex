import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Connection } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { SOLANA_RPC_URL } from "../config";
import { getTradingKeypair, touchTradingSession } from "../lib/tradingAccount";
import { decodeMarketName, isMarketTradeable, marketState } from "../lib/predictive";
import { computeWithdrawAmount, type LpVaultState } from "../lib/lpVault";
import { useAppStore } from "../store/useAppStore";
import { useToastStore } from "../store/useToastStore";
import {
  useChainNowQuery,
  usePmAmmClient,
  usePmAmmMarketsQuery,
} from "../hooks/queries/usePmAmmQueries";
import {
  useAllLpVaultsQuery,
  useDirectLpPositionsQuery,
} from "../hooks/queries/useVaultQueries";
import {
  useDirectDepositLiquidityMutation,
  useDirectWithdrawLiquidityMutation,
  useInitializeLpVaultMutation,
} from "../hooks/mutations/useVaultMutations";
import {
  Badge,
  Button,
  EmptyState,
  Input,
  SectionHeader,
  Tabs,
} from "../components/ui";
import { ROUTES } from "../router";
import { useTradingSessionGate } from "../hooks/useTradingSessionGate";
import { PageContainer } from "../components/layout/PageContainer";
import { CreateVaultModal } from "../components/vaults/CreateVaultModal";

export function VaultsView() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const showToast = useToastStore((s) => s.showToast);
  const sessionVersion = useAppStore((s) => s.sessionVersion);
  const agentWallet = useAppStore((s) => s.agentWallet);
  const ownerAddress = wallet.publicKey?.toBase58() || agentWallet?.ownerAddress || "";
  const connection = useMemo(() => new Connection(SOLANA_RPC_URL, "confirmed"), []);
  const tradingKeypair = useMemo(
    () => (void sessionVersion, getTradingKeypair(ownerAddress)),
    [ownerAddress, sessionVersion]
  );
  const pmClient = usePmAmmClient(connection, tradingKeypair);

  const [activeTab, setActiveTab] = useState<"public" | "pools">("public");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [directAmounts, setDirectAmounts] = useState<Record<string, string>>({});

  const { data: vaults = [], isLoading: vaultsLoading } = useAllLpVaultsQuery(connection);
  const { data: allMarkets = [] } = usePmAmmMarketsQuery(pmClient, { refetchInterval: 15_000 });
  const { data: chainNow } = useChainNowQuery(connection, { refetchInterval: 15_000 });
  const liveMarkets = useMemo(
    () =>
      allMarkets
        .filter((m) => isMarketTradeable(m.account, chainNow))
        .sort((a, b) => {
          const sa = marketState(a.account, chainNow);
          const sb = marketState(b.account, chainNow);
          return sa.x + sa.y - (sb.x + sb.y);
        }),
    [allMarkets, chainNow]
  );
  const { data: directLpMap = new Map<string, bigint>() } = useDirectLpPositionsQuery(
    pmClient,
    tradingKeypair?.publicKey ?? null,
    liveMarkets
  );

  const { gateState, openConnectWallet, openEstablishModal } = useTradingSessionGate();
  const initProtocolMutation = useInitializeLpVaultMutation();
  const directDepositMutation = useDirectDepositLiquidityMutation();
  const directWithdrawMutation = useDirectWithdrawLiquidityMutation();

  const protocolVaults = useMemo(() => vaults.filter((v) => v.isProtocol), [vaults]);
  const communityVaults = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vaults
      .filter((v) => !v.isProtocol)
      .filter((v) => !q || v.name.toLowerCase().includes(q) || v.adminAuthority.toBase58().toLowerCase().includes(q));
  }, [vaults, search]);

  const nextCommunityVaultId = useMemo(() => {
    const maxId = vaults.reduce((acc, v) => Math.max(acc, v.vaultId), 0);
    return Math.max(1, maxId + 1);
  }, [vaults]);

  const marketNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of allMarkets) {
      const addr = m.publicKey.toBase58();
      map.set(addr, decodeMarketName(m.account.name as any, addr.slice(0, 8)));
    }
    return map;
  }, [allMarkets]);

  const resolveSigner = () => {
    if (!tradingKeypair) {
      throw new Error("Trading session locked. Click 'Establish Connection' first.");
    }
    touchTradingSession(ownerAddress);
    return tradingKeypair;
  };

  const handleDirectAdd = async (idx: number) => {
    const m = liveMarkets[idx];
    if (!m) return;
    const addr = m.publicKey.toBase58();
    const amt = Number(directAmounts[addr] ?? "25");
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast({ variant: "error", title: "Invalid Amount", message: "Enter a positive USDC amount." });
      return;
    }
    try {
      const signer = resolveSigner();
      const sig = await directDepositMutation.mutateAsync({
        connection,
        signer,
        market: m.publicKey,
        amountUsdc: amt,
        collateralMint: m.account.collateralMint,
      });
      showToast({
        variant: "success",
        title: "Added Pool Liquidity",
        message: `Deposited $${amt.toFixed(2)} USDC into ${marketNameMap.get(addr) || addr.slice(0, 8)}.`,
        explorerUrl: `https://explorer.solana.com/tx/${sig}`,
      });
    } catch (err: any) {
      showToast({
        variant: "error",
        title: "Add LP Failed",
        message: err?.message || "Failed to add liquidity",
      });
    }
  };

  const handleDirectRemove = async (idx: number) => {
    const m = liveMarkets[idx];
    if (!m) return;
    const addr = m.publicKey.toBase58();
    const shares = directLpMap.get(addr) ?? 0n;
    if (shares <= 0n) return;
    try {
      const signer = resolveSigner();
      const sig = await directWithdrawMutation.mutateAsync({
        connection,
        signer,
        market: m.publicKey,
        sharesToBurn: shares,
        collateralMint: m.account.collateralMint,
      });
      showToast({
        variant: "success",
        title: "Withdrew Pool Liquidity",
        message: `Withdrew LP shares from ${marketNameMap.get(addr) || addr.slice(0, 8)}.`,
        explorerUrl: `https://explorer.solana.com/tx/${sig}`,
      });
    } catch (err: any) {
      showToast({
        variant: "error",
        title: "Withdraw Failed",
        message: err?.message || "Failed to withdraw LP shares",
      });
    }
  };

  const renderVaultRow = (v: LpVaultState) => {
    const tvlUsd = Number(v.totalAssetsRaw) / 1e6;
    const ageDays = v.createdAt > 0 ? Math.max(0, Math.floor((Date.now() / 1000 - v.createdAt) / 86400)) : 0;
    const opAddr = v.adminAuthority.toBase58();
    return (
      <tr
        key={v.publicKey.toBase58()}
        onClick={() => navigate(`${ROUTES.vaults}/${v.vaultId}`)}
        className="cursor-pointer hover:bg-hover/40 transition-colors"
      >
        <td className="px-4 py-3 font-semibold text-ink">{v.name}</td>
        <td className="px-4 py-3">
          <div className="flex items-center gap-2">
            {!v.isProtocol && (
              <span className="font-mono text-[11px] text-muted">
                {opAddr.slice(0, 4)}...{opAddr.slice(-4)}
              </span>
            )}
            <Badge variant={v.isProtocol ? "mint" : "amber"}>
              {v.isProtocol ? "TREA" : "COMMUNITY"}
            </Badge>
          </div>
        </td>
        <td className="px-4 py-3 text-right font-mono text-ink">
          {(v.operatorFeeBps / 100).toFixed(0)}%
        </td>
        <td className="px-4 py-3 text-right font-mono text-mint">
          ${v.sharePrice.toFixed(4)}
        </td>
        <td className="px-4 py-3 text-right font-mono font-semibold text-ink">
          ${tvlUsd.toFixed(2)}
        </td>
        <td className="px-4 py-3 text-right font-mono text-muted">{ageDays}d</td>
        <td className="px-4 py-3 text-right">
          <Badge variant={v.paused ? "amber" : "mint"}>{v.paused ? "Paused" : "Active"}</Badge>
        </td>
      </tr>
    );
  };

  return (
    <PageContainer>
      <SectionHeader
        eyebrow="Liquidity & Keeper Vaults"
        title="Auto-LP Vaults"
        description="Deposit into protocol or community-operated Auto-LP vaults, or deploy your own keeper bot."
        rightSlot={
          <div className="flex flex-wrap items-center gap-2.5">
            <Tabs
              variant="segmented"
              value={activeTab}
              onChange={(v) => setActiveTab(v as "public" | "pools")}
              items={[
                { value: "public", label: `Auto-LP Vaults (${vaults.length})` },
                { value: "pools", label: `Direct Market Pools (${liveMarkets.length})` },
              ]}
            />
            <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              + Create Vault
            </Button>
          </div>
        }
      />

      {activeTab === "public" ? (
        <div className="space-y-5">
          {/* Protocol Public Pools */}
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold text-ink">Protocol Vaults</h3>
              {protocolVaults.length === 0 && !vaultsLoading && (
                gateState === "disconnected" ? (
                  <Button variant="primary" size="sm" onClick={openConnectWallet}>
                    Connect Wallet
                  </Button>
                ) : gateState === "locked" ? (
                  <Button variant="primary" size="sm" onClick={openEstablishModal}>
                    Establish Connection
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={initProtocolMutation.isPending}
                    onClick={async () => {
                      try {
                        const signer = resolveSigner();
                        const sig = await initProtocolMutation.mutateAsync({
                          connection,
                          signer,
                          vaultId: 0,
                          name: "Trea Auto-LP Vault",
                          operatorFeeBps: 0,
                        });
                        showToast({
                          variant: "success",
                          title: "Protocol Vault #0 Initialized",
                          message: "Trea Auto-LP Vault is now active.",
                          explorerUrl: `https://explorer.solana.com/tx/${sig}`,
                        });
                      } catch (err: any) {
                        showToast({
                          variant: "error",
                          title: "Initialization Failed",
                          message: err?.message || "Failed to initialize protocol vault",
                        });
                      }
                    }}
                  >
                    {initProtocolMutation.isPending ? "Initializing..." : "Initialize Protocol Vault #0"}
                  </Button>
                )
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-surface/60 text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Vault</th>
                    <th className="px-4 py-2.5 font-medium">Operator</th>
                    <th className="px-4 py-2.5 text-right font-medium">Fee</th>
                    <th className="px-4 py-2.5 text-right font-medium">Share Price</th>
                    <th className="px-4 py-2.5 text-right font-medium">TVL</th>
                    <th className="px-4 py-2.5 text-right font-medium">Age</th>
                    <th className="px-4 py-2.5 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {vaultsLoading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-muted">
                        Loading protocol pools...
                      </td>
                    </tr>
                  ) : protocolVaults.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-muted">
                        Protocol Vault #0 is not initialized on this cluster yet.
                      </td>
                    </tr>
                  ) : (
                    protocolVaults.map(renderVaultRow)
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* User Public Pools */}
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold text-ink">
                Community Vaults ({communityVaults.length})
              </h3>
              <Input
                placeholder="Search vaults or operator..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 w-56 text-xs"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-surface/60 text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Vault</th>
                    <th className="px-4 py-2.5 font-medium">Operator</th>
                    <th className="px-4 py-2.5 text-right font-medium">Fee</th>
                    <th className="px-4 py-2.5 text-right font-medium">Share Price</th>
                    <th className="px-4 py-2.5 text-right font-medium">TVL</th>
                    <th className="px-4 py-2.5 text-right font-medium">Age</th>
                    <th className="px-4 py-2.5 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {communityVaults.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-muted">
                        No community vaults found. Click "+ Create Vault" to launch your own keeper vault.
                      </td>
                    </tr>
                  ) : (
                    communityVaults.map(renderVaultRow)
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : liveMarkets.length === 0 ? (
        <EmptyState
          title="No Live Market Pools"
          description="Create a prediction market first to provide direct LP liquidity."
          action={
            <Button variant="primary" size="sm" onClick={() => navigate(ROUTES.outcomes)}>
              Go to Outcomes
            </Button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-surface/60 text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Market</th>
                  <th className="px-4 py-2.5 text-right font-medium">YES Odds</th>
                  <th className="px-4 py-2.5 text-right font-medium">Pool Depth</th>
                  <th className="px-4 py-2.5 text-right font-medium">Your Shares</th>
                  <th className="px-4 py-2.5 font-medium">Amount (USDC)</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {liveMarkets.map((m, idx) => {
                  const addr = m.publicKey.toBase58();
                  const st = marketState(m.account, chainNow);
                  const depth = (st.x + st.y) / 2_000_000;
                  const myShares = directLpMap.get(addr) ?? 0n;
                  return (
                    <tr key={addr} className="hover:bg-hover/40 transition-colors">
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => navigate(`${ROUTES.outcomes}/${addr}`)}
                          className="cursor-pointer text-left font-semibold text-ink hover:text-mint"
                        >
                          {marketNameMap.get(addr) || addr.slice(0, 8)}
                        </button>
                        <div className="font-mono text-[10.5px] text-muted">{addr.slice(0, 12)}...</div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Badge variant="mint">{Math.round(st.price * 100)}%</Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-ink">
                        ${depth.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-ink">
                        {myShares > 0n ? myShares.toString() : "0"}
                      </td>
                      <td className="px-4 py-2.5">
                        <Input
                          type="number"
                          min="1"
                          step="any"
                          value={directAmounts[addr] ?? "25"}
                          onChange={(e) => setDirectAmounts((prev) => ({ ...prev, [addr]: e.target.value }))}
                          className="h-8 w-24 text-xs"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-end gap-2">
                          {gateState === "disconnected" ? (
                            <Button variant="primary" size="sm" onClick={openConnectWallet}>
                              Connect Wallet
                            </Button>
                          ) : gateState === "locked" ? (
                            <Button variant="primary" size="sm" onClick={openEstablishModal}>
                              Establish Connection
                            </Button>
                          ) : (
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={directDepositMutation.isPending}
                              onClick={() => handleDirectAdd(idx)}
                            >
                              Add LP
                            </Button>
                          )}
                          {myShares > 0n && gateState === "unlocked" && (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={directWithdrawMutation.isPending}
                              onClick={() => handleDirectRemove(idx)}
                            >
                              Withdraw
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <CreateVaultModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        connection={connection}
        nextVaultId={nextCommunityVaultId}
        defaultKeeperPubkey={tradingKeypair?.publicKey.toBase58() ?? ""}
        onCreated={(id) => navigate(`${ROUTES.vaults}/${id}`)}
      />
    </PageContainer>
  );
}
