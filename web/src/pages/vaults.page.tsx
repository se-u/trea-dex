import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Connection, PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { SOLANA_RPC_URL } from "../config";
import { getTradingKeypair, touchTradingSession } from "../lib/tradingAccount";
import { useTradingSessionGate } from "../hooks/useTradingSessionGate";
import { PageContainer } from "../components/layout/PageContainer";
import { decodeMarketName, isMarketTradeable, marketState } from "../lib/predictive";
import { computeWithdrawAmount } from "../lib/lpVault";
import { useAppStore } from "../store/useAppStore";
import { useToastStore } from "../store/useToastStore";
import {
  useChainNowQuery,
  usePmAmmClient,
  usePmAmmMarketsQuery,
} from "../hooks/queries/usePmAmmQueries";
import {
  useDirectLpPositionsQuery,
  useLpVaultQuery,
  useVaultAllocationsQuery,
  useVaultDepositorQuery,
} from "../hooks/queries/useVaultQueries";
import {
  useDepositVaultMutation,
  useDirectDepositLiquidityMutation,
  useDirectWithdrawLiquidityMutation,
  useInitializeLpVaultMutation,
  useUpdateLpVaultConfigMutation,
  useWithdrawVaultMutation,
} from "../hooks/mutations/useVaultMutations";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  SectionHeader,
  StatusBadge,
  Tabs,
} from "../components/ui";
import { ROUTES } from "../router";

export function VaultsView() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const sessionVersion = useAppStore((s) => s.sessionVersion);
  const agentWallet = useAppStore((s) => s.agentWallet);
  const showToast = useToastStore((s) => s.showToast);

  const ownerAddress = wallet.publicKey?.toBase58() || agentWallet?.ownerAddress || "";
  const connection = useMemo(() => new Connection(SOLANA_RPC_URL, "confirmed"), []);
  const tradingKeypair = useMemo(
    () => getTradingKeypair(ownerAddress),
    [ownerAddress, sessionVersion]
  );
  const pmClient = usePmAmmClient(connection, tradingKeypair);

  const [activeTab, setActiveTab] = useState<"auto" | "pools">("auto");
  const [vaultAction, setVaultAction] = useState<"deposit" | "withdraw">("deposit");
  const [amountInput, setAmountInput] = useState("50");
  const [keeperInput, setKeeperInput] = useState("");
  const [directAmounts, setDirectAmounts] = useState<Record<string, string>>({});

  const { data: vault, isLoading: vaultLoading } = useLpVaultQuery(connection);
  const { data: depositor } = useVaultDepositorQuery(
    connection,
    vault?.publicKey ?? null,
    tradingKeypair?.publicKey ?? null
  );
  const { data: allocations = [] } = useVaultAllocationsQuery(
    connection,
    vault?.publicKey ?? null
  );
  const { data: allMarkets = [] } = usePmAmmMarketsQuery(pmClient, { refetchInterval: 15_000 });
  const { data: chainNow } = useChainNowQuery(connection, { refetchInterval: 15_000 });
  const liveMarkets = useMemo(
    () => allMarkets.filter((m) => isMarketTradeable(m.account, chainNow)),
    [allMarkets, chainNow]
  );
  const { data: directLpMap = new Map<string, bigint>() } = useDirectLpPositionsQuery(
    pmClient,
    tradingKeypair?.publicKey ?? null,
    liveMarkets
  );

  const { gateState, openConnectWallet, openEstablishModal } = useTradingSessionGate();
  const initVaultMutation = useInitializeLpVaultMutation();
  const updateConfigMutation = useUpdateLpVaultConfigMutation();
  const depositVaultMutation = useDepositVaultMutation();
  const withdrawVaultMutation = useWithdrawVaultMutation();
  const directDepositMutation = useDirectDepositLiquidityMutation();
  const directWithdrawMutation = useDirectWithdrawLiquidityMutation();

  const resolveSigner = async () => {
    if (!tradingKeypair) {
      throw new Error("Trading session locked. Click 'Establish Connection' first.");
    }
    touchTradingSession(ownerAddress);
    return tradingKeypair;
  };

  const marketNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of allMarkets) {
      const addr = m.publicKey.toBase58();
      map.set(addr, decodeMarketName(m.account.name as any, addr.slice(0, 8)));
    }
    return map;
  }, [allMarkets]);

  const vaultTvlUsd = vault ? Number(vault.totalAssetsRaw) / 1e6 : 0;
  const vaultIdleUsd = vault ? Number(vault.idleUsdcRaw) / 1e6 : 0;
  const vaultAllocatedUsd = vault ? Number(vault.allocatedUsdcRaw) / 1e6 : 0;
  const vaultPnlUsd = vault ? Number(vault.realizedPnlRaw) / 1e6 : 0;
  const userShareValueUsd =
    vault && depositor && depositor.shares > 0n
      ? Number(computeWithdrawAmount(depositor.shares, vault.totalAssetsRaw, vault.totalShares)) / 1e6
      : 0;

  const handleVaultSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amountInput);
    if (!Number.isFinite(num) || num <= 0) {
      showToast({ variant: "error", title: "Invalid Amount", message: "Enter an amount greater than 0." });
      return;
    }
    try {
      const signer = await resolveSigner();
      if (vaultAction === "deposit") {
        const sig = await depositVaultMutation.mutateAsync({ connection, signer, amountUsdc: num });
        showToast({
          variant: "success",
          title: "Deposited into Auto-LP Vault",
          message: `Deposited $${num.toFixed(2)} USDC into Auto-LP Vault.`,
          explorerUrl: `https://explorer.solana.com/tx/${sig}`,
        });
      } else {
        if (!vault || !depositor || depositor.shares === 0n) {
          throw new Error("No vault shares to withdraw.");
        }
        const rawTarget = BigInt(Math.round(num * 1_000_000));
        const maxShares = depositor.shares;
        const estShares =
          userShareValueUsd > 0
            ? (maxShares * rawTarget) / BigInt(Math.max(1, Math.round(userShareValueUsd * 1_000_000)))
            : maxShares;
        const sharesToBurn = estShares > maxShares ? maxShares : estShares > 0n ? estShares : maxShares;
        const sig = await withdrawVaultMutation.mutateAsync({ connection, signer, sharesToBurn });
        showToast({
          variant: "success",
          title: "Withdrew from Auto-LP Vault",
          message: `Redeemed vault shares for USDC.`,
          explorerUrl: `https://explorer.solana.com/tx/${sig}`,
        });
      }
    } catch (err: any) {
      showToast({
        variant: "error",
        title: vaultAction === "deposit" ? "Vault Deposit Failed" : "Vault Withdraw Failed",
        message: err?.message || "Transaction failed",
      });
    }
  };

  const handleDirectAdd = async (marketIdx: number) => {
    const m = liveMarkets[marketIdx];
    if (!m) return;
    const addr = m.publicKey.toBase58();
    const amt = Number(directAmounts[addr] ?? "25");
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast({ variant: "error", title: "Invalid Amount", message: "Enter a USDC amount > 0." });
      return;
    }
    try {
      const signer = await resolveSigner();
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
        message: `Added $${amt.toFixed(2)} USDC to ${marketNameMap.get(addr) || addr.slice(0, 8)}.`,
        explorerUrl: `https://explorer.solana.com/tx/${sig}`,
      });
    } catch (err: any) {
      showToast({
        variant: "error",
        title: "Add Liquidity Failed",
        message: err?.message || "Failed to add liquidity",
      });
    }
  };

  const handleDirectRemove = async (marketIdx: number) => {
    const m = liveMarkets[marketIdx];
    if (!m) return;
    const addr = m.publicKey.toBase58();
    const shares = directLpMap.get(addr) ?? 0n;
    if (shares === 0n) return;
    try {
      const signer = await resolveSigner();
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

  const vaultBusy =
    initVaultMutation.isPending ||
    updateConfigMutation.isPending ||
    depositVaultMutation.isPending ||
    withdrawVaultMutation.isPending;

  return (
    <PageContainer>
      <SectionHeader
        eyebrow="Liquidity & Yield"
        title="Vaults & Market Pools"
        description="Supply USDC passively via the Auto-LP Vault or provide liquidity directly into individual pm-AMM pools."
        rightSlot={
          <div className="flex items-center gap-2.5">
            <Tabs
              variant="segmented"
              value={activeTab}
              onChange={(v) => setActiveTab(v as "auto" | "pools")}
              items={[
                { value: "auto", label: "Auto-LP Vault" },
                { value: "pools", label: `Market Pools (${liveMarkets.length})` },
              ]}
            />
            <StatusBadge variant={vault?.paused ? "amber" : "emerald"}>
              <span className={`h-1.5 w-1.5 rounded-full ${vault?.paused ? "bg-amber-400" : "bg-long"}`} />
              {vault ? (vault.paused ? "Paused" : "Active") : "Not Initialized"}
            </StatusBadge>
          </div>
        }
      />

      <div className="grid grid-cols-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3">
          <div className="text-[11px] text-muted">Vault TVL</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-ink">${vaultTvlUsd.toFixed(2)}</div>
          <div className="text-[11px] text-muted">Idle: ${vaultIdleUsd.toFixed(2)}</div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-muted">Share Price</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-ink">${(vault?.sharePrice ?? 1).toFixed(4)}</div>
          <div className="text-[11px] text-muted">Deployed: ${vaultAllocatedUsd.toFixed(2)}</div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-muted">Idle Buffer Guard</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-ink">
            {((vault?.minIdleBufferBps ?? 1500) / 100).toFixed(0)}%
          </div>
          <div className="text-[11px] text-muted">
            Max/Market: {((vault?.maxAllocationPerMarketBps ?? 1500) / 100).toFixed(0)}%
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] text-muted">Realized PnL</div>
          <div className={`mt-0.5 font-mono text-base font-semibold ${vaultPnlUsd >= 0 ? "text-mint" : "text-red"}`}>
            {vaultPnlUsd >= 0 ? "+" : ""}${vaultPnlUsd.toFixed(2)}
          </div>
          <div className="text-[11px] text-muted">Your Pos: ${userShareValueUsd.toFixed(2)}</div>
        </div>
      </div>

      {activeTab === "auto" ? (
        !vaultLoading && !vault ? (
          <EmptyState
            title="Auto-LP Vault Not Initialized"
            description="Initialize the on-chain Auto-LP Vault PDA on this cluster to start accepting USDC deposits."
            action={
              <Button
                variant="primary"
                size="sm"
                disabled={vaultBusy}
                onClick={async () => {
                  try {
                    const signer = await resolveSigner();
                    const sig = await initVaultMutation.mutateAsync({ connection, signer });
                    showToast({
                      variant: "success",
                      title: "Auto-LP Vault Initialized",
                      message: "On-chain LpVault PDA is now active.",
                      explorerUrl: `https://explorer.solana.com/tx/${sig}`,
                    });
                  } catch (err: any) {
                    showToast({
                      variant: "error",
                      title: "Initialization Failed",
                      message: err?.message || "Failed to initialize LpVault",
                    });
                  }
                }}
              >
                {initVaultMutation.isPending ? "Initializing..." : "Initialize Auto-LP Vault"}
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="p-5 lg:col-span-5">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink">Manage Vault Position</h3>
                <Tabs
                  variant="segmented"
                  value={vaultAction}
                  onChange={(v) => setVaultAction(v as "deposit" | "withdraw")}
                  items={[
                    { value: "deposit", label: "Deposit" },
                    { value: "withdraw", label: "Withdraw" },
                  ]}
                />
              </div>

              <form onSubmit={handleVaultSubmit} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted">
                    {vaultAction === "deposit" ? "Amount (USDC)" : "Withdraw Value (USDC)"}
                  </label>
                  <Input
                    type="number"
                    step="any"
                    min="0"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                  />
                </div>
                <div className="rounded-lg border border-border bg-surface/50 px-3 py-2.5 text-xs text-muted space-y-1">
                  <div className="flex justify-between">
                    <span>Your Vault Value</span>
                    <span className="font-mono text-ink">${userShareValueUsd.toFixed(2)} USDC</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Available Instant Idle</span>
                    <span className="font-mono text-ink">${vaultIdleUsd.toFixed(2)} USDC</span>
                  </div>
                </div>
                {gateState === "disconnected" ? (
                  <Button type="button" variant="primary" className="w-full" onClick={openConnectWallet}>
                    Connect Wallet
                  </Button>
                ) : gateState === "locked" ? (
                  <Button type="button" variant="primary" className="w-full" onClick={openEstablishModal}>
                    Establish Connection
                  </Button>
                ) : (
                  <Button type="submit" variant="primary" className="w-full" disabled={vaultBusy}>
                    {vaultBusy
                      ? "Submitting..."
                      : vaultAction === "deposit"
                      ? "Deposit USDC into Vault"
                      : "Withdraw USDC from Vault"}
                  </Button>
                )}
              </form>

              {vault && (
                <div className="mt-5 border-t border-border pt-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">Keeper Authority (Admin Only)</span>
                    <span className="font-mono text-[11px] text-muted">
                      {vault.keeperAuthority.toBase58().slice(0, 8)}...{vault.keeperAuthority.toBase58().slice(-6)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      placeholder="New keeper pubkey..."
                      value={keeperInput}
                      onChange={(e) => setKeeperInput(e.target.value)}
                      className="h-8 text-xs font-mono"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={vaultBusy || !keeperInput.trim()}
                      onClick={async () => {
                        try {
                          const newKeeper = new PublicKey(keeperInput.trim());
                          const signer = await resolveSigner();
                          const sig = await updateConfigMutation.mutateAsync({
                            connection,
                            signer,
                            newKeeper,
                          });
                          setKeeperInput("");
                          showToast({
                            variant: "success",
                            title: "Keeper Updated",
                            message: `Authorized keeper ${newKeeper.toBase58().slice(0, 8)}...`,
                            explorerUrl: `https://explorer.solana.com/tx/${sig}`,
                          });
                        } catch (err: any) {
                          showToast({
                            variant: "error",
                            title: "Update Keeper Failed",
                            message: err?.message || "Invalid pubkey or transaction failed",
                          });
                        }
                      }}
                    >
                      Set Keeper
                    </Button>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    disabled={vaultBusy}
                    onClick={async () => {
                      try {
                        const nextPaused = !vault.paused;
                        const signer = await resolveSigner();
                        const sig = await updateConfigMutation.mutateAsync({
                          connection,
                          signer,
                          paused: nextPaused,
                        });
                        showToast({
                          variant: "success",
                          title: nextPaused ? "Vault Paused" : "Vault Resumed",
                          message: nextPaused
                            ? "New deposits and keeper allocations are paused."
                            : "Vault is active again.",
                          explorerUrl: `https://explorer.solana.com/tx/${sig}`,
                        });
                      } catch (err: any) {
                        showToast({
                          variant: "error",
                          title: "Pause Toggle Failed",
                          message: err?.message || "Failed to update pause state",
                        });
                      }
                    }}
                  >
                    {vault.paused ? "Resume Vault (Unpause)" : "Emergency Pause Vault"}
                  </Button>
                </div>
              )}
            </Card>

            <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] lg:col-span-7">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold text-ink">Vault Allocations Across Markets</h3>
                <Badge variant="mint">{allocations.filter((a) => a.active).length} Active</Badge>
              </div>
              {allocations.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-muted">
                  No active allocations yet. Run the LP Vault Keeper to deploy excess idle USDC into thin pm-AMM pools.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-surface/50 text-[11px] uppercase tracking-wider text-muted">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Market</th>
                        <th className="px-4 py-2.5 font-medium">Pubkey</th>
                        <th className="px-4 py-2.5 text-right font-medium">Principal (USDC)</th>
                        <th className="px-4 py-2.5 text-right font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {allocations.map((a) => {
                        const addr = a.market.toBase58();
                        return (
                          <tr key={addr} className="hover:bg-hover/40 transition-colors">
                            <td className="px-4 py-2.5">
                              <button
                                type="button"
                                onClick={() => navigate(`${ROUTES.outcomes}/${addr}`)}
                                className="cursor-pointer font-semibold text-ink hover:text-mint"
                              >
                                {marketNameMap.get(addr) || addr.slice(0, 12)}
                              </button>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-[11px] text-muted">
                              {addr.slice(0, 8)}...{addr.slice(-6)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono font-semibold text-ink">
                              ${(Number(a.principalUsdcRaw) / 1e6).toFixed(2)}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <Badge variant={a.active ? "mint" : "amber"}>{a.active ? "Active" : "Closed"}</Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )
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
              <thead className="border-b border-border bg-surface/50 text-[11px] uppercase tracking-wider text-muted">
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
    </PageContainer>
  );
}
