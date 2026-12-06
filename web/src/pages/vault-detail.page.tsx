import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Connection, PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { SOLANA_RPC_URL } from "../config";
import { useTradingSessionGate } from "../hooks/useTradingSessionGate";
import { useAllLpVaultsQuery, useLpVaultQuery, useVaultAllocationsQuery, useVaultDepositorQuery } from "../hooks/queries/useVaultQueries";
import { useChainNowQuery, usePmAmmClient, usePmAmmMarketsQuery } from "../hooks/queries/usePmAmmQueries";
import {
  useClaimOperatorFeesMutation,
  useDepositVaultMutation,
  useUpdateLpVaultConfigMutation,
  useWithdrawVaultMutation,
} from "../hooks/mutations/useVaultMutations";
import { computeWithdrawAmount } from "../lib/lpVault";
import { decodeMarketName } from "../lib/predictive";
import { getTradingKeypair, touchTradingSession } from "../lib/tradingAccount";
import { ROUTES } from "../router";
import { useAppStore } from "../store/useAppStore";
import { useToastStore } from "../store/useToastStore";
import { PageContainer } from "../components/layout/PageContainer";
import { Badge, Button, EmptyState, Input, Modal, ModalBody, ModalFooter, ModalHeader, StatusBadge, Tabs } from "../components/ui";
import { CheckIcon, CopyIcon } from "../components/ui/Icons";

interface VaultDetailViewProps {
  vaultId: number;
  onBack: () => void;
}

export function VaultDetailView({ vaultId, onBack }: VaultDetailViewProps) {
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
  const { gateState, openConnectWallet, openEstablishModal } = useTradingSessionGate();

  const { data: vault, isLoading } = useLpVaultQuery(connection, vaultId);
  useAllLpVaultsQuery(connection);
  const { data: depositor } = useVaultDepositorQuery(
    connection,
    vault?.publicKey ?? null,
    tradingKeypair?.publicKey ?? null
  );
  const { data: allocations = [] } = useVaultAllocationsQuery(connection, vault?.publicKey ?? null);
  const { data: allMarkets = [] } = usePmAmmMarketsQuery(pmClient, { refetchInterval: 20_000 });
  useChainNowQuery(connection);

  const [leftTab, setLeftTab] = useState<"overview" | "keeper" | "admin">("overview");
  const [modalAction, setModalAction] = useState<"deposit" | "withdraw" | null>(null);
  const [amountInput, setAmountInput] = useState("50");
  const [keeperInput, setKeeperInput] = useState("");
  const [copiedCmd, setCopiedCmd] = useState(false);

  const depositMutation = useDepositVaultMutation();
  const withdrawMutation = useWithdrawVaultMutation();
  const updateConfigMutation = useUpdateLpVaultConfigMutation();
  const claimFeesMutation = useClaimOperatorFeesMutation();

  const marketNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of allMarkets) {
      const addr = m.publicKey.toBase58();
      map.set(addr, decodeMarketName(m.account.name as any, addr.slice(0, 8)));
    }
    return map;
  }, [allMarkets]);

  if (isLoading) {
    return (
      <PageContainer>
        <div className="py-12 text-center text-xs text-muted">Loading vault #{vaultId}...</div>
      </PageContainer>
    );
  }

  if (!vault) {
    return (
      <PageContainer>
        <EmptyState
          title={`Vault #${vaultId} Not Found`}
          description="This vault has not been initialized on the active Solana cluster."
          action={
            <Button variant="primary" size="sm" onClick={onBack}>
              Back to Vaults
            </Button>
          }
        />
      </PageContainer>
    );
  }

  const tvlUsd = Number(vault.totalAssetsRaw) / 1e6;
  const idleUsd = Number(vault.idleUsdcRaw) / 1e6;
  const allocatedUsd = Number(vault.allocatedUsdcRaw) / 1e6;
  const pnlUsd = Number(vault.realizedPnlRaw) / 1e6;
  const userDepositsUsd = depositor ? Number(depositor.depositedUsdcRaw) / 1e6 : 0;
  const userShares = depositor?.shares ?? 0n;
  const userEquityUsd =
    userShares > 0n
      ? Number(computeWithdrawAmount(userShares, vault.totalAssetsRaw, vault.totalShares)) / 1e6
      : 0;
  const isAdmin =
    Boolean(tradingKeypair) && vault.adminAuthority.equals(tradingKeypair!.publicKey);

  const keeperCmd = `LP_VAULT_ID=${vault.vaultId} KEEPER_KEYPAIR_PATH=~/.config/solana/id.json npx tsx scripts/lp-vault-keeper.ts`;

  const resolveSigner = () => {
    if (!tradingKeypair) {
      throw new Error("Trading session locked. Click 'Establish Connection' first.");
    }
    touchTradingSession(ownerAddress);
    return tradingKeypair;
  };

  const handleModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalAction) return;
    const amt = Number(amountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast({ variant: "error", title: "Invalid Amount", message: "Enter a positive USDC amount." });
      return;
    }
    try {
      const signer = resolveSigner();
      if (modalAction === "deposit") {
        const sig = await depositMutation.mutateAsync({
          connection,
          signer,
          vaultId: vault.vaultId,
          amountUsdc: amt,
        });
        showToast({
          variant: "success",
          title: "Deposited into Vault",
          message: `Deposited $${amt.toFixed(2)} USDC into ${vault.name}.`,
          explorerUrl: `https://explorer.solana.com/tx/${sig}`,
        });
      } else {
        if (userShares <= 0n || userEquityUsd <= 0) {
          throw new Error("You have no vault shares to withdraw.");
        }
        const frac = Math.min(1, amt / userEquityUsd);
        const sharesToBurn = BigInt(Math.max(1, Math.floor(Number(userShares) * frac)));
        const sig = await withdrawMutation.mutateAsync({
          connection,
          signer,
          vaultId: vault.vaultId,
          sharesToBurn: sharesToBurn > userShares ? userShares : sharesToBurn,
        });
        showToast({
          variant: "success",
          title: "Withdrew from Vault",
          message: `Withdrew ~$${Math.min(amt, userEquityUsd).toFixed(2)} USDC from ${vault.name}.`,
          explorerUrl: `https://explorer.solana.com/tx/${sig}`,
        });
      }
      setModalAction(null);
    } catch (err: any) {
      showToast({
        variant: "error",
        title: "Transaction Failed",
        message: err?.message || "Vault action failed",
      });
    }
  };

  const busy =
    depositMutation.isPending ||
    withdrawMutation.isPending ||
    updateConfigMutation.isPending ||
    claimFeesMutation.isPending;

  return (
    <PageContainer>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-muted">
            <button type="button" onClick={onBack} className="cursor-pointer hover:text-ink">
              AUTO-LP VAULTS
            </button>
            <span>/</span>
            <span>{vault.isProtocol ? "PROTOCOL" : "COMMUNITY"}</span>
            <span>/</span>
            <span>
              {vault.publicKey.toBase58().slice(0, 6)}...{vault.publicKey.toBase58().slice(-4)}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold text-ink sm:text-2xl">{vault.name}</h1>
            <Badge variant={vault.isProtocol ? "mint" : "amber"}>
              {vault.isProtocol ? "TREA PROTOCOL" : "COMMUNITY"}
            </Badge>
            <StatusBadge variant={vault.paused ? "amber" : "emerald"}>
              {vault.paused ? "Paused" : "Active"}
            </StatusBadge>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setModalAction("withdraw")}>
            Withdraw -
          </Button>
          <Button variant="primary" size="sm" onClick={() => setModalAction("deposit")}>
            Deposit +
          </Button>
        </div>
      </div>

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3">
          <div className="text-[11px] uppercase tracking-wider text-muted">Share Price</div>
          <div className="mt-1 font-mono text-lg font-semibold text-mint">${vault.sharePrice.toFixed(4)}</div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] uppercase tracking-wider text-muted">TVL</div>
          <div className="mt-1 font-mono text-lg font-semibold text-ink">${tvlUsd.toFixed(2)}</div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] uppercase tracking-wider text-muted">Your Deposits</div>
          <div className="mt-1 font-mono text-lg font-semibold text-ink">
            {userDepositsUsd > 0 ? `$${userDepositsUsd.toFixed(2)}` : "-"}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] uppercase tracking-wider text-muted">Your Equity</div>
          <div className="mt-1 font-mono text-lg font-semibold text-ink">
            {userEquityUsd > 0 ? `$${userEquityUsd.toFixed(2)}` : "-"}
          </div>
        </div>
      </div>

      {/* Middle 2-Column Overview & Capital Split */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-xl border border-border bg-card p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] lg:col-span-6">
          <Tabs
            variant="underline"
            value={leftTab}
            onChange={(v) => setLeftTab(v as "overview" | "keeper" | "admin")}
            items={[
              { value: "overview", label: "Overview" },
              { value: "keeper", label: "Keeper Bot" },
              ...(isAdmin ? [{ value: "admin", label: "Admin Controls" }] : []),
            ]}
          />

          {leftTab === "overview" ? (
            <div className="mt-4 space-y-2.5 text-xs">
              <p className="leading-relaxed text-muted">
                {vault.isProtocol
                  ? "Protocol-operated Auto-LP Vault supplying passive USDC liquidity to verified pm-AMM prediction markets."
                  : "Community-operated Auto-LP Vault bounded by on-chain MarketRule whitelists, per-market caps, and idle liquidity guards."}
              </p>
              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex justify-between">
                  <span className="text-muted">Operator (Admin)</span>
                  <span className="font-mono text-ink">
                    {vault.adminAuthority.toBase58().slice(0, 6)}...{vault.adminAuthority.toBase58().slice(-4)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Keeper Bot</span>
                  <span className="font-mono text-ink">
                    {vault.keeperAuthority.toBase58().slice(0, 6)}...{vault.keeperAuthority.toBase58().slice(-4)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Operator Fee</span>
                  <span className="font-mono text-ink">{(vault.operatorFeeBps / 100).toFixed(1)}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Max Allocation / Market</span>
                  <span className="font-mono text-ink">
                    {(vault.maxAllocationPerMarketBps / 100).toFixed(0)}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Min Idle Buffer</span>
                  <span className="font-mono text-ink">{(vault.minIdleBufferBps / 100).toFixed(0)}%</span>
                </div>
              </div>
            </div>
          ) : leftTab === "keeper" ? (
            <div className="mt-4 space-y-3 text-xs">
              <p className="text-muted">
                Run your own keeper bot using the designated keeper keypair to automatically rebalance idle USDC into thin pm-AMM pools:
              </p>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 font-mono text-[11px] text-mint">
                <span className="truncate">{keeperCmd}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(keeperCmd);
                    setCopiedCmd(true);
                    setTimeout(() => setCopiedCmd(false), 1500);
                  }}
                  className="shrink-0 cursor-pointer text-muted hover:text-ink"
                  aria-label="Copy keeper command"
                >
                  {copiedCmd ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-3 text-xs">
              <div className="flex items-center gap-2">
                <Input
                  placeholder="New keeper pubkey..."
                  value={keeperInput}
                  onChange={(e) => setKeeperInput(e.target.value)}
                  className="h-8 font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy || !keeperInput.trim()}
                  onClick={async () => {
                    try {
                      const signer = resolveSigner();
                      const newKeeper = new PublicKey(keeperInput.trim());
                      const sig = await updateConfigMutation.mutateAsync({
                        connection,
                        signer,
                        vaultId: vault.vaultId,
                        newKeeper,
                      });
                      setKeeperInput("");
                      showToast({
                        variant: "success",
                        title: "Keeper Updated",
                        message: `Authorized ${newKeeper.toBase58().slice(0, 8)}...`,
                        explorerUrl: `https://explorer.solana.com/tx/${sig}`,
                      });
                    } catch (err: any) {
                      showToast({
                        variant: "error",
                        title: "Update Failed",
                        message: err?.message || "Invalid keeper pubkey",
                      });
                    }
                  }}
                >
                  Set Keeper
                </Button>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-surface/60 px-3 py-2">
                <div>
                  <div className="text-[11px] text-muted">Accrued Performance Fees</div>
                  <div className="font-mono font-semibold text-mint">
                    ${(Number(vault.accruedOperatorFeesRaw) / 1e6).toFixed(2)} USDC
                  </div>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={busy || vault.accruedOperatorFeesRaw <= 0n}
                  onClick={async () => {
                    try {
                      const signer = resolveSigner();
                      const sig = await claimFeesMutation.mutateAsync({
                        connection,
                        signer,
                        vaultId: vault.vaultId,
                      });
                      showToast({
                        variant: "success",
                        title: "Operator Fees Claimed",
                        message: `Claimed $${(Number(vault.accruedOperatorFeesRaw) / 1e6).toFixed(2)} USDC.`,
                        explorerUrl: `https://explorer.solana.com/tx/${sig}`,
                      });
                    } catch (err: any) {
                      showToast({
                        variant: "error",
                        title: "Claim Failed",
                        message: err?.message || "Failed to claim operator fees",
                      });
                    }
                  }}
                >
                  Claim Fees
                </Button>
              </div>
              <Button
                type="button"
                variant={vault.paused ? "primary" : "secondary"}
                size="sm"
                disabled={busy}
                className="w-full"
                onClick={async () => {
                  try {
                    const signer = resolveSigner();
                    const sig = await updateConfigMutation.mutateAsync({
                      connection,
                      signer,
                      vaultId: vault.vaultId,
                      paused: !vault.paused,
                    });
                    showToast({
                      variant: "success",
                      title: vault.paused ? "Vault Resumed" : "Vault Paused",
                      message: vault.paused
                        ? "Keeper allocations are re-enabled."
                        : "Allocations halted. Withdrawals remain open.",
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
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] lg:col-span-6">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-ink">Capital Utilization</span>
            <span className={`font-mono text-xs font-semibold ${pnlUsd >= 0 ? "text-mint" : "text-red"}`}>
              Realized PnL: {pnlUsd >= 0 ? "+" : ""}${pnlUsd.toFixed(2)}
            </span>
          </div>
          <div className="my-4 space-y-3">
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-muted">Deployed in pm-AMM Pools</span>
                <span className="font-mono text-ink">${allocatedUsd.toFixed(2)}</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface">
                <div
                  className="h-full bg-mint transition-all"
                  style={{ width: `${tvlUsd > 0 ? Math.min(100, (allocatedUsd / tvlUsd) * 100) : 0}%` }}
                />
              </div>
            </div>
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-muted">Instant Idle Liquidity</span>
                <span className="font-mono text-ink">${idleUsd.toFixed(2)}</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface">
                <div
                  className="h-full bg-gold transition-all"
                  style={{ width: `${tvlUsd > 0 ? Math.min(100, (idleUsd / tvlUsd) * 100) : 0}%` }}
                />
              </div>
            </div>
          </div>
          <div className="flex justify-between border-t border-border pt-3 text-[11px] text-muted">
            <span>Total Shares: {vault.totalShares.toString()}</span>
            <span>Active Markets: {allocations.filter((a) => a.active).length}</span>
          </div>
        </div>
      </div>

      {/* Bottom Positions & Allocations Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold text-ink">
            Positions &amp; Allocations ({allocations.length})
          </h3>
        </div>
        {allocations.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-muted">
            No active allocations yet. Run the keeper bot to deploy excess idle USDC into thin pm-AMM pools.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-surface/60 text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Market</th>
                  <th className="px-4 py-2.5 font-medium">Pubkey</th>
                  <th className="px-4 py-2.5 text-right font-medium">Principal (USDC)</th>
                  <th className="px-4 py-2.5 text-right font-medium">Share of TVL</th>
                  <th className="px-4 py-2.5 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {allocations.map((a) => {
                  const addr = a.market.toBase58();
                  const principal = Number(a.principalUsdcRaw) / 1e6;
                  const sharePct = tvlUsd > 0 ? (principal / tvlUsd) * 100 : 0;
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
                        ${principal.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-muted">
                        {sharePct.toFixed(1)}%
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Badge variant={a.active ? "mint" : "amber"}>
                          {a.active ? "Active" : "Closed"}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Deposit / Withdraw Modal */}
      <Modal open={modalAction !== null} onClose={() => setModalAction(null)} size="sm">
        <ModalHeader
          title={modalAction === "deposit" ? `Deposit to ${vault.name}` : `Withdraw from ${vault.name}`}
          onClose={() => setModalAction(null)}
          closeLabel="Close modal"
        />
        <form onSubmit={handleModalSubmit}>
          <ModalBody className="space-y-3">
            <div>
              <label className="mb-1 block text-[11px] text-muted">Amount (USDC)</label>
              <Input
                type="number"
                step="any"
                min="0"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="font-mono"
                required
              />
            </div>
            <div className="space-y-1 rounded-lg border border-border bg-surface/60 px-3 py-2 text-xs text-muted">
              <div className="flex justify-between">
                <span>Your Equity</span>
                <span className="font-mono text-ink">${userEquityUsd.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Available Instant Idle</span>
                <span className="font-mono text-ink">${idleUsd.toFixed(2)}</span>
              </div>
            </div>
          </ModalBody>
          <ModalFooter>
            <Button type="button" variant="secondary" size="sm" onClick={() => setModalAction(null)}>
              Cancel
            </Button>
            {gateState === "disconnected" ? (
              <Button type="button" variant="primary" size="sm" onClick={openConnectWallet}>
                Connect Wallet
              </Button>
            ) : gateState === "locked" ? (
              <Button type="button" variant="primary" size="sm" onClick={openEstablishModal}>
                Establish Connection
              </Button>
            ) : (
              <Button type="submit" variant="primary" size="sm" disabled={busy}>
                {busy ? "Submitting..." : modalAction === "deposit" ? "Confirm Deposit" : "Confirm Withdraw"}
              </Button>
            )}
          </ModalFooter>
        </form>
      </Modal>
    </PageContainer>
  );
}
