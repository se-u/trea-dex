import React, { useState, useEffect, useCallback, useRef } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { MetalFx } from "metal-fx";
import { AgentWalletInfo, ExecutionMode, OnChainPermitInfo, OpenPositionDetail, PaperTrade } from "../types";
import { useNowMs, formatWillRunIn } from "../hooks/useCountdown";
import { usePollarAuth } from "../components/layout/PollarAuthBridge";
import { Button, Tabs } from "../components/ui";
import {
  DEPOSIT_ASSETS,
  PollarDepositModal,
  TRANSFER_ASSETS,
  WalletActivityTab,
  WalletLogsTab,
  WalletPositionsTab,
  WalletSecurityTab,
  WalletStrategiesTab,
  WalletTransferModal,
  toAtomicBaseUnits,
  type BackendStrategy,
  type CronLogItem,
  type PollarDepositResult,
  type WalletTransferAsset as TransferAsset,
  type WalletTransferResponse as TransferResponse,
} from "../components/wallet";
import { API_BASE, DEVNET_SPL_MINTS } from "../config";
import {
  CopyIcon,
  CheckIcon,
  SwapArrowsIcon,
  ShieldIcon,
  PlusIcon,
  RefreshIcon,
  SendIcon,
  DepositIcon,
  InfoIcon,
  WalletIcon,
  CloseIcon,
  ExternalLinkIcon,
  MoreHorizontalIcon,
  EditIcon,
  TrashIcon,
  CheckCircleIcon,
  XCircleIcon,
  ClockIcon,
  ArrowRightIcon,
  SolanaMark,
  TokenBadge,
} from "../components/ui/Icons";

type WalletBottomTab = "strategies" | "positions" | "activity" | "logs" | "security";

interface AgentWalletViewProps {
  mainWalletAddress: string;
  agentWallet: AgentWalletInfo | null;
  onAgentWalletChange?: (wallet: AgentWalletInfo) => void;
  permitActive: boolean;
  executionMode: ExecutionMode;
  onChangeExecutionMode: (mode: ExecutionMode) => void;
  onChainPermit?: OnChainPermitInfo | null;
  initialBottomTab?: WalletBottomTab;
  paperTrades: PaperTrade[];
  onSaveSecuritySettings: (settings: { dailyBudgetUsd: number; slippageBps: number }) => Promise<void>;
  onRevokeSecurity: () => Promise<void>;
  securitySaving?: boolean;
  onSendPrompt: (prompt: string) => void;
  onRefreshWallet: () => void;
  onOpenToken?: (symbol: string) => void;
}

type OpenPosition = OpenPositionDetail;

export function AgentWalletView({
  mainWalletAddress,
  agentWallet,
  onAgentWalletChange,
  permitActive,
  executionMode,
  onChangeExecutionMode,
  onChainPermit,
  initialBottomTab = "strategies",
  paperTrades,
  onSaveSecuritySettings,
  onRevokeSecurity,
  securitySaving = false,
  onSendPrompt,
  onRefreshWallet,
  onOpenToken,
}: AgentWalletViewProps) {
  const pollarAuth = usePollarAuth();
  const { connected: walletAdapterConnected } = useWallet();
  const { setVisible: setWalletModalVisible } = useWalletModal();
  const isPollarSession = pollarAuth.isAuthenticated && Boolean(pollarAuth.solanaAddress);
  const isPollarOnlySession = isPollarSession && !walletAdapterConnected;

  const [bottomTab, setBottomTab] = useState<WalletBottomTab>(initialBottomTab);
  const [dailyLimitInput, setDailyLimitInput] = useState<string>(
    String(onChainPermit?.maxDailyBudgetUsd ?? 200)
  );
  const [slippagePctInput, setSlippagePctInput] = useState<string>(
    ((onChainPermit?.maxSlippageBps ?? 50) / 100).toFixed(2)
  );
  const [securityNotice, setSecurityNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);
  const [wallets, setWallets] = useState<AgentWalletInfo[]>([]);
  const [strategies, setStrategies] = useState<BackendStrategy[]>([]);
  const [positions, setPositions] = useState<OpenPosition[]>([]);
  const [activityTrades, setActivityTrades] = useState<PaperTrade[]>(paperTrades);
  const [cronLogs, setCronLogs] = useState<CronLogItem[]>([]);
  const [markPrices, setMarkPrices] = useState<{ sol: number; btc: number }>({ sol: 70, btc: 59000 });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadingPortfolio, setLoadingPortfolio] = useState(true);
  const [creatingWallet, setCreatingWallet] = useState(false);
  const [switchingWalletAddr, setSwitchingWalletAddr] = useState<string | null>(null);
  const [walletMenuAddr, setWalletMenuAddr] = useState<string | null>(null);
  const [renamingWalletAddr, setRenamingWalletAddr] = useState<string | null>(null);
  const [walletRenameDraft, setWalletRenameDraft] = useState("");
  const [walletActionError, setWalletActionError] = useState<string | null>(null);
  const walletListRef = useRef<HTMLDivElement>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferAsset, setTransferAsset] = useState<TransferAsset>("SOL");
  const [transferDest, setTransferDest] = useState("");
  const [transferAmount, setTransferAmount] = useState("");
  const [transferSendAll, setTransferSendAll] = useState(false);
  const [transferStep, setTransferStep] = useState<"edit" | "confirm">("edit");
  const [transferLoading, setTransferLoading] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferResult, setTransferResult] = useState<TransferResponse | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [depositAsset, setDepositAsset] = useState<TransferAsset>("USDC");
  const [depositAmount, setDepositAmount] = useState("10");
  const [depositLoading, setDepositLoading] = useState(false);
  const [depositError, setDepositError] = useState<string | null>(null);
  const [depositResult, setDepositResult] = useState<PollarDepositResult | null>(null);
  const hasActiveCountdown = strategies.some((s) => s.cronStatus === "active" && Boolean(s.nextRunAt));
  const nowMs = useNowMs(hasActiveCountdown);

  const loadPortfolioData = useCallback(async () => {
    try {
      const [walletsRes, stratRes, posRes, tradesRes, cronRes, priceRes] = await Promise.all([
        mainWalletAddress ? fetch(`${API_BASE}/agent-wallet/${mainWalletAddress}/list`) : Promise.resolve(null),
        fetch(`${API_BASE}/strategy/list`),
        mainWalletAddress ? fetch(`${API_BASE}/positions/${mainWalletAddress}`) : Promise.resolve(null),
        fetch(`${API_BASE}/paper-trades/all`),
        fetch(`${API_BASE}/cron/status`),
        fetch(`${API_BASE}/market/prices`),
      ]);

      if (walletsRes && walletsRes.ok) {
        const wData = await walletsRes.json();
        if (Array.isArray(wData.wallets)) {
          setWallets(
            wData.wallets.map((w: any) => ({
              ownerAddress: w.ownerAddress,
              agentAddress: w.agentAddress,
              label: w.label,
              shortTag: w.shortTag,
              isActive: w.isActive,
              balance: {
                sol: w.balance?.solBalance ?? 0,
                usdc: w.balance?.usdcBalance ?? 0,
                isLiveRpc: w.balance?.isLiveRpc,
              },
              splBalances: w.splBalances || null,
              pacificaAccount: w.pacificaAccount || null,
            }))
          );
        }
      }

      if (stratRes.ok) {
        const list = await stratRes.json();
        if (Array.isArray(list)) setStrategies(list);
      }
      if (posRes && posRes.ok) {
        const posData = await posRes.json();
        if (Array.isArray(posData.positions)) {
          setPositions(posData.positions.filter((p: OpenPositionDetail) => p.venue === "pacifica"));
        }
      }
      if (tradesRes.ok) {
        const raw = await tradesRes.json();
        if (Array.isArray(raw)) {
          setActivityTrades(
            raw.map((t: any) => ({
              id: t.id || `trade-${t.timestamp}`,
              timestamp: new Date(t.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
              type: (t.type || "TRADE").toString().toUpperCase().replace(/_/g, " "),
              pair: t.asset ? `${t.asset}` : "SOL",
              price: Number(t.entryPrice ?? 0),
              amount: Number(t.amount ?? 0),
              venue: t.venue === "pacifica" ? "Pacifica" : "Raydium",
              pnlUsd: Number(t.pnlUsd ?? 0),
              pnlPercent: Number(t.pnlPercent ?? 0),
            }))
          );
        }
      }
      if (cronRes.ok) {
        const cronData = await cronRes.json();
        if (Array.isArray(cronData.recentLogs)) setCronLogs(cronData.recentLogs);
      }
      if (priceRes.ok) {
        const pData = await priceRes.json();
        const solP = pData?.data?.sol?.mark ? parseFloat(pData.data.sol.mark) : 70;
        const btcP = pData?.data?.btc?.mark ? parseFloat(pData.data.btc.mark) : 59000;
        setMarkPrices({ sol: solP, btc: btcP });
      }
    } catch {
      // retain existing state
    } finally {
      setLoadingPortfolio(false);
    }
  }, [mainWalletAddress]);

  useEffect(() => {
    setBottomTab(initialBottomTab);
  }, [initialBottomTab]);

  useEffect(() => {
    if (onChainPermit?.maxDailyBudgetUsd != null) {
      setDailyLimitInput(String(onChainPermit.maxDailyBudgetUsd));
    }
    if (onChainPermit?.maxSlippageBps != null) {
      setSlippagePctInput((onChainPermit.maxSlippageBps / 100).toFixed(2));
    }
  }, [onChainPermit?.maxDailyBudgetUsd, onChainPermit?.maxSlippageBps]);

  const handleSaveSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    const daily = Number(dailyLimitInput);
    const slipPct = Number(slippagePctInput);
    if (!Number.isFinite(daily) || daily < 1 || daily > 100000) {
      setSecurityNotice({ kind: "err", text: "Daily limit must be between $1 and $100,000." });
      return;
    }
    if (!Number.isFinite(slipPct) || slipPct < 0.05 || slipPct > 5) {
      setSecurityNotice({ kind: "err", text: "Max slippage must be between 0.05% and 5.00%." });
      return;
    }
    setSecurityNotice(null);
    try {
      await onSaveSecuritySettings({
        dailyBudgetUsd: Number(daily.toFixed(2)),
        slippageBps: Math.round(slipPct * 100),
      });
      setSecurityNotice({
        kind: "ok",
        text: `Security active: max $${daily.toFixed(0)}/day · ${slipPct.toFixed(2)}% slippage.`,
      });
    } catch (err: any) {
      setSecurityNotice({ kind: "err", text: err?.message || "Failed to save security limits." });
    }
  };

  const handleDisableSecurity = async () => {
    setSecurityNotice(null);
    try {
      await onRevokeSecurity();
      setSecurityNotice({ kind: "ok", text: "Security protection disabled." });
    } catch (err: any) {
      setSecurityNotice({ kind: "err", text: err?.message || "Failed to disable security." });
    }
  };

  useEffect(() => {
    setLoadingPortfolio(true);
    loadPortfolioData();
    const timer = setInterval(loadPortfolioData, 8000);
    return () => clearInterval(timer);
  }, [loadPortfolioData]);

  useEffect(() => {
    if (!walletMenuAddr) return;
    const handleOutside = (e: MouseEvent) => {
      if (walletListRef.current && !walletListRef.current.contains(e.target as Node)) {
        setWalletMenuAddr(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWalletMenuAddr(null);
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [walletMenuAddr]);

  const handleCopy = (e: React.MouseEvent, addr: string) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(addr);
    setCopiedAddr(addr);
    setTimeout(() => setCopiedAddr(null), 1400);
  };

  const handleCreateWallet = async () => {
    if (!mainWalletAddress || creatingWallet) return;
    setCreatingWallet(true);
    setWalletActionError(null);
    try {
      const res = await fetch(`${API_BASE}/agent-wallet/${mainWalletAddress}/create`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        if (data?.wallet) {
          const w = data.wallet;
          const mapped: AgentWalletInfo = {
            ownerAddress: w.ownerAddress,
            agentAddress: w.agentAddress,
            label: w.label,
            shortTag: w.shortTag,
            isActive: true,
            isNew: true,
            balance: {
              sol: w.balance?.solBalance ?? 0,
              usdc: w.balance?.usdcBalance ?? 0,
              isLiveRpc: w.balance?.isLiveRpc,
            },
            splBalances: w.splBalances || null,
            pacificaAccount: w.pacificaAccount || null,
          };
          setWallets((prev) => [...prev.map((item) => ({ ...item, isActive: false })), mapped]);
          onAgentWalletChange?.(mapped);
        }
      }
    } finally {
      setCreatingWallet(false);
    }
  };

  const handleSelectWallet = async (agentAddr: string) => {
    if (!mainWalletAddress || renamingWalletAddr === agentAddr) return;
    const currentlyActive = wallets.find((w) => w.isActive)?.agentAddress;
    if (currentlyActive === agentAddr) return;

    setWalletActionError(null);
    setWalletMenuAddr(null);
    setSwitchingWalletAddr(agentAddr);

    // Optimistic active switch so UI reacts immediately without RPC waterfall lag
    const optimisticTarget = wallets.find((w) => w.agentAddress === agentAddr);
    setWallets((prev) => prev.map((w) => ({ ...w, isActive: w.agentAddress === agentAddr })));
    if (optimisticTarget) {
      onAgentWalletChange?.({ ...optimisticTarget, isActive: true });
    }

    try {
      const res = await fetch(`${API_BASE}/agent-wallet/${mainWalletAddress}/select`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentAddress: agentAddr }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.success && data.agentAddress) {
          const updated: AgentWalletInfo = {
            ownerAddress: data.ownerAddress,
            agentAddress: data.agentAddress,
            label: data.label,
            shortTag: data.shortTag,
            isActive: true,
            balance: {
              sol: data.balance?.solBalance ?? 0,
              usdc: data.balance?.usdcBalance ?? 0,
              isLiveRpc: data.balance?.isLiveRpc,
            },
            splBalances: data.splBalances || null,
            pacificaAccount: data.pacificaAccount || null,
          };
          setWallets((prev) =>
            prev.map((w) => (w.agentAddress === data.agentAddress ? updated : { ...w, isActive: false }))
          );
          onAgentWalletChange?.(updated);
        }
      }
    } catch {
      // keep optimistic active state; background poll reconciles
    } finally {
      setSwitchingWalletAddr(null);
    }
  };

  const commitRenameWallet = async (agentAddr: string) => {
    const trimmed = walletRenameDraft.trim();
    setRenamingWalletAddr(null);
    setWalletRenameDraft("");
    if (!trimmed || !mainWalletAddress) return;

    const existing = wallets.find((w) => w.agentAddress === agentAddr);
    if (existing && existing.label === trimmed) return;

    setWalletActionError(null);
    setWallets((prev) =>
      prev.map((w) => (w.agentAddress === agentAddr ? { ...w, label: trimmed } : w))
    );
    if (existing?.isActive || activeWallet?.agentAddress === agentAddr) {
      onAgentWalletChange?.({ ...(existing || activeWallet!), label: trimmed });
    }

    try {
      const res = await fetch(`${API_BASE}/agent-wallet/${mainWalletAddress}/rename`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentAddress: agentAddr, label: trimmed }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setWalletActionError(data?.error || "Failed to rename wallet");
        loadPortfolioData();
      }
    } catch {
      setWalletActionError("Failed to rename wallet");
      loadPortfolioData();
    }
  };

  const handleDeleteWallet = async (agentAddr: string) => {
    if (!mainWalletAddress || displayWallets.length <= 1) return;
    setWalletMenuAddr(null);
    setWalletActionError(null);

    try {
      const res = await fetch(
        `${API_BASE}/agent-wallet/${encodeURIComponent(mainWalletAddress)}/${encodeURIComponent(agentAddr)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setWalletActionError(data?.error || "Failed to delete wallet");
        return;
      }

      const nextActiveAddr: string | undefined = data.activeWallet?.agentAddress;
      const aw = data.activeWallet;
      const mappedActive: AgentWalletInfo | undefined = aw
        ? {
            ownerAddress: aw.ownerAddress,
            agentAddress: aw.agentAddress,
            label: aw.label,
            shortTag: aw.shortTag,
            isActive: true,
            balance: {
              sol: aw.balance?.solBalance ?? 0,
              usdc: aw.balance?.usdcBalance ?? 0,
              isLiveRpc: aw.balance?.isLiveRpc,
            },
            splBalances: aw.splBalances || null,
            pacificaAccount: aw.pacificaAccount || null,
          }
        : undefined;

      setWallets((prev) =>
        prev
          .filter((w) => w.agentAddress !== agentAddr)
          .map((w) =>
            nextActiveAddr && w.agentAddress === nextActiveAddr
              ? mappedActive || { ...w, isActive: true }
              : { ...w, isActive: false }
          )
      );
      if (mappedActive) {
        onAgentWalletChange?.(mappedActive);
      }
    } catch {
      setWalletActionError("Failed to delete wallet");
    }
  };

  const handleToggleCron = async (strat: BackendStrategy) => {
    setBusyId(strat.id);
    try {
      const endpoint = strat.cronStatus === "active" ? "stop" : "start";
      await fetch(`${API_BASE}/strategy/${strat.id}/cron/${endpoint}`, { method: "POST" });
      await loadPortfolioData();
    } finally {
      setBusyId(null);
    }
  };

  const handleTickCron = async (stratId: string) => {
    setBusyId(stratId);
    try {
      await fetch(`${API_BASE}/strategy/${stratId}/cron/tick`, { method: "POST" });
      await loadPortfolioData();
      onRefreshWallet();
    } finally {
      setBusyId(null);
    }
  };

  const displayWallets = wallets.length > 0 ? wallets : agentWallet ? [agentWallet] : [];
  const activeWallet = displayWallets.find((w) => w.isActive) || agentWallet || displayWallets[0] || null;

  const calcWalletUsd = (w: AgentWalletInfo) => {
    const usdc = w.splBalances?.usdc ?? w.balance.usdc;
    const dUsdc = w.splBalances?.dUSDC ?? 0;
    const usdp = (w.splBalances?.usdp ?? 0) + (w.pacificaAccount?.accountEquity ?? 0);
    return usdc + dUsdc + usdp + w.balance.sol * markPrices.sol;
  };

  const solBal = activeWallet?.balance.sol ?? 0;
  const usdcBal = activeWallet?.splBalances?.usdc ?? activeWallet?.balance.usdc ?? 0;
  const dUsdcBal = activeWallet?.splBalances?.dUSDC ?? 0;
  const dRayBal = activeWallet?.splBalances?.dRAY ?? 0;
  const usdpSplBal = activeWallet?.splBalances?.usdp ?? 0;
  const pacificaEquity = activeWallet?.pacificaAccount?.accountEquity ?? 0;
  const pacificaAvail = activeWallet?.pacificaAccount?.availableToSpend ?? 0;
  const usdpDisplayBal = pacificaEquity + usdpSplBal;
  const totalUsdValue = activeWallet ? calcWalletUsd(activeWallet) : 0;

  const activeCronCount = strategies.filter((s) => s.cronStatus === "active").length;
  const realizedPnl = activityTrades.reduce((acc, t) => acc + (t.pnlUsd || 0), 0);

  const getAvailableForAsset = (asset: TransferAsset): number => {
    switch (asset) {
      case "SOL":
        return solBal;
      case "USDC":
        return usdcBal;
      case "dUSDC":
        return dUsdcBal;
      case "dRAY":
        return dRayBal;
      case "USDP":
        return usdpSplBal;
    }
  };

  const resetTransferForm = (defaultAsset: TransferAsset = "SOL") => {
    setTransferAsset(defaultAsset);
    setTransferDest("");
    setTransferAmount("");
    setTransferSendAll(false);
    setTransferStep("edit");
    setTransferError(null);
    setTransferResult(null);
  };

  const openTransferModal = () => {
    resetTransferForm("SOL");
    setTransferOpen(true);
  };

  const closeTransferModal = useCallback(() => {
    if (transferLoading) return;
    setTransferOpen(false);
  }, [transferLoading]);

  const getDefaultDepositAmount = (asset: TransferAsset) =>
    asset === "USDC" || asset === "dUSDC" ? "10" : asset === "dRAY" ? "5" : "0.5";

  const resetDepositForm = (defaultAsset: TransferAsset = "USDC") => {
    setDepositAsset(defaultAsset);
    setDepositAmount(getDefaultDepositAmount(defaultAsset));
    setDepositError(null);
    setDepositResult(null);
  };

  const openDepositModal = () => {
    resetDepositForm("USDC");
    setDepositOpen(true);
  };

  const closeDepositModal = useCallback(() => {
    if (depositLoading) return;
    setDepositOpen(false);
  }, [depositLoading]);

  useEffect(() => {
    if (!transferOpen && !depositOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (depositOpen) closeDepositModal();
        if (transferOpen) closeTransferModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [transferOpen, depositOpen, closeTransferModal, closeDepositModal]);

  const resolveMintForDepositAsset = (asset: TransferAsset): string | undefined => {
    switch (asset) {
      case "SOL":
        return undefined;
      case "USDC":
        return DEVNET_SPL_MINTS.USDC;
      case "dUSDC":
        return DEVNET_SPL_MINTS.dUSDC;
      case "dRAY":
        return DEVNET_SPL_MINTS.dRAY;
      case "USDP":
        return DEVNET_SPL_MINTS.USDP;
    }
  };

  const handleSelectDepositAsset = (asset: TransferAsset) => {
    setDepositAsset(asset);
    setDepositAmount(getDefaultDepositAmount(asset));
    setDepositError(null);
    setDepositResult(null);
  };

  const handleSubmitPollarDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet || depositLoading) return;
    if (!pollarAuth.sendPayment) {
      setDepositError("Pollar payment client is not ready yet. Reconnect your Pollar session and try again.");
      return;
    }

    const assetMeta = DEPOSIT_ASSETS.find((item) => item.symbol === depositAsset) || DEPOSIT_ASSETS[0];
    const converted = toAtomicBaseUnits(depositAmount, assetMeta.tokenDecimals);
    if ("error" in converted) {
      setDepositError(converted.error);
      return;
    }

    const mint = resolveMintForDepositAsset(depositAsset);
    setDepositLoading(true);
    setDepositError(null);
    try {
      const outcome = await pollarAuth.sendPayment({
        chain: "SOLANA",
        destination: activeWallet.agentAddress,
        amount: converted.atomic,
        ...(mint ? { mint } : {}),
      });

      if (outcome.status === "error") {
        setDepositError(
          outcome.details || outcome.message || outcome.resultCode || "Pollar deposit failed. Please check your Pollar balance."
        );
        return;
      }

      if (outcome.status === "cosign_pending") {
        setDepositError("Deposit requires additional Pollar cosign approval before submission.");
        return;
      }

      const hash = outcome.hash;
      setDepositResult({
        status: outcome.status,
        asset: depositAsset,
        humanAmount: depositAmount.trim(),
        atomicAmount: converted.atomic,
        destination: activeWallet.agentAddress,
        hash,
        explorerUrl: `https://explorer.solana.com/tx/${hash}?cluster=devnet`,
      });
      onRefreshWallet();
      await loadPortfolioData();
      window.setTimeout(() => {
        onRefreshWallet();
        loadPortfolioData();
      }, 2500);
    } catch (err: any) {
      setDepositError(err?.message || "Unexpected error while sending Pollar deposit.");
    } finally {
      setDepositLoading(false);
    }
  };

  const handleSelectTransferAsset = (asset: TransferAsset) => {
    setTransferAsset(asset);
    setTransferAmount("");
    setTransferSendAll(false);
    setTransferStep("edit");
    setTransferError(null);
  };

  const handleFillMyWallet = () => {
    if (!mainWalletAddress) return;
    setTransferDest(mainWalletAddress);
    setTransferError(null);
  };

  const handleMaxTransfer = () => {
    const avail = getAvailableForAsset(transferAsset);
    const sendable = transferAsset === "SOL" ? Math.max(0, avail - 0.00001) : avail;
    const decimals = transferAsset === "USDC" || transferAsset === "dUSDC" ? 2 : transferAsset === "dRAY" ? 4 : 5;
    setTransferSendAll(true);
    setTransferAmount(sendable > 0 ? Number(sendable.toFixed(decimals)).toString() : "0");
    setTransferError(null);
  };

  const handleReviewTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    const dest = transferDest.trim();
    if (!dest) {
      setTransferError("Enter a destination Solana wallet address.");
      return;
    }
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(dest)) {
      setTransferError("Destination must be a valid Solana base58 address.");
      return;
    }
    if (activeWallet && dest === activeWallet.agentAddress) {
      setTransferError("Cannot transfer to the same active Agent Wallet address.");
      return;
    }
    const avail = getAvailableForAsset(transferAsset);
    if (transferSendAll) {
      if (transferAsset === "SOL" && avail <= 0.00001) {
        setTransferError("Insufficient SOL balance (must exceed 0.00001 SOL fee buffer).");
        return;
      }
      if (avail <= 0) {
        setTransferError(`No ${transferAsset} balance available to send.`);
        return;
      }
    } else {
      const amt = Number(transferAmount);
      if (!Number.isFinite(amt) || amt <= 0) {
        setTransferError("Enter a positive amount to transfer.");
        return;
      }
      if (amt > avail) {
        setTransferError(`Insufficient ${transferAsset} balance (${avail} available).`);
        return;
      }
    }
    setTransferError(null);
    setTransferStep("confirm");
  };

  const handleConfirmTransfer = async () => {
    if (!mainWalletAddress || transferLoading) return;
    setTransferLoading(true);
    setTransferError(null);
    try {
      const payload: Record<string, any> = {
        destinationAddress: transferDest.trim(),
        asset: transferAsset,
        sendAll: transferSendAll,
      };
      if (!transferSendAll) {
        payload.amountToken = Number(transferAmount);
      }

      const res = await fetch(`${API_BASE}/agent-wallet/${mainWalletAddress}/transfer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setTransferError(data?.error || "Transfer failed. Please check balances and try again.");
        setTransferStep("edit");
        return;
      }
      setTransferResult(data as TransferResponse);
      onRefreshWallet();
      await loadPortfolioData();
    } catch (err: any) {
      setTransferError(err?.message || "Network error while submitting transfer.");
      setTransferStep("edit");
    } finally {
      setTransferLoading(false);
    }
  };

  const selectedAssetMeta =
    TRANSFER_ASSETS.find((item) => item.symbol === transferAsset) || TRANSFER_ASSETS[0];
  const selectedAssetAvail = getAvailableForAsset(transferAsset);
  const isDestMainWallet =
    Boolean(mainWalletAddress) && transferDest.trim() === mainWalletAddress;

  const selectedDepositMeta =
    DEPOSIT_ASSETS.find((item) => item.symbol === depositAsset) || DEPOSIT_ASSETS[0];
  const selectedDepositMint = resolveMintForDepositAsset(depositAsset);
  const depositBaseUnitsPreview = toAtomicBaseUnits(depositAmount, selectedDepositMeta.tokenDecimals);

  return (
    <div className="flex flex-col gap-5 text-ink">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-panel p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-semibold text-ink">Wallets ({displayWallets.length})</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card text-muted transition-colors hover:border-mint/40 hover:bg-hover hover:text-ink"
                onClick={() => { onRefreshWallet(); loadPortfolioData(); }}
                title="Refresh wallets"
                aria-label="Refresh wallets"
              >
                <RefreshIcon size={13} />
              </button>

              <MetalFx preset="silver" theme="dark" strength={0.9} borderRadius={8} className="inline-block">
                <button
                  className="inline-flex items-center gap-1.5 rounded-lg bg-mint px-3 py-1.5 text-[12px] font-semibold text-surface transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                  onClick={handleCreateWallet}
                  disabled={creatingWallet}
                >
                  <PlusIcon size={12} />
                  <span>New wallet</span>
                </button>
              </MetalFx>
            </div>
          </div>

          <div className="flex flex-col gap-2" ref={walletListRef}>
            {loadingPortfolio && displayWallets.length === 0
              ? Array.from({ length: 2 }).map((_, idx) => (
                  <div
                    key={`wal-skel-${idx}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-3"
                    aria-hidden="true"
                  >
                    <div className="flex items-center gap-3">
                      <span className="h-7 w-7 animate-pulse rounded-lg bg-border" />
                      <div className="flex flex-col gap-1.5">
                        <span className="h-[13px] w-[84px] animate-pulse rounded bg-border" />
                        <span className="h-[11px] w-[108px] animate-pulse rounded bg-border" />
                      </div>
                    </div>
                    <div className="flex items-center">
                      <span className="h-[14px] w-[64px] animate-pulse rounded bg-border" />
                    </div>
                  </div>
                ))
              : displayWallets.map((w, idx) => {
                  const label = w.label || `Wallet ${idx + 1}`;
                  const shortTag = w.shortTag || `W${idx + 1}`;
                  const isSelected = Boolean(w.isActive) || activeWallet?.agentAddress === w.agentAddress;
                  const isMenuOpen = walletMenuAddr === w.agentAddress;
                  const isRenaming = renamingWalletAddr === w.agentAddress;
                  const isSwitching = switchingWalletAddr === w.agentAddress;
                  return (
                    <div
                      key={w.agentAddress}
                      className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-3 transition-colors ${
                        isSelected
                          ? "border-mint/45 bg-card"
                          : "border-border bg-surface/60 hover:bg-hover"
                      } ${isSwitching ? "opacity-70" : ""}`}
                      onClick={() => handleSelectWallet(w.agentAddress)}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ${
                            isSelected
                              ? "border border-mint/35 bg-mint/15 text-mint"
                              : "border border-border bg-card text-muted"
                          }`}
                        >
                          {shortTag}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                            {isRenaming ? (
                              <input
                                type="text"
                                className="w-36 rounded-md border border-mint/50 bg-surface px-2 py-0.5 text-[13px] text-ink outline-none"
                                value={walletRenameDraft}
                                autoFocus
                                maxLength={32}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setWalletRenameDraft(e.target.value)}
                                onBlur={() => commitRenameWallet(w.agentAddress)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") commitRenameWallet(w.agentAddress);
                                  if (e.key === "Escape") {
                                    setRenamingWalletAddr(null);
                                    setWalletRenameDraft("");
                                  }
                                }}
                              />
                            ) : (
                              <span className="truncate">{label}</span>
                            )}
                            {isSelected && <span className="h-2 w-2 shrink-0 rounded-full bg-mint" />}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
                            <SolanaMark size={13} />
                            <span className="font-mono">
                              {w.agentAddress.slice(0, 6)}...{w.agentAddress.slice(-4)}
                            </span>
                            <button
                              type="button"
                              className="inline-flex items-center justify-center rounded p-0.5 text-muted transition-colors hover:text-ink"
                              onClick={(e) => handleCopy(e, w.agentAddress)}
                              title="Copy Wallet Address"
                            >
                              {copiedAddr === w.agentAddress ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
                            </button>
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="text-right">
                          <div className="font-mono text-[13px] font-semibold text-ink">
                            ${calcWalletUsd(w).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                        </div>
                        <div className="relative" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-muted transition-colors hover:border-border hover:bg-hover hover:text-ink ${
                              isMenuOpen ? "border-border bg-hover text-ink" : ""
                            }`}
                            onClick={() => setWalletMenuAddr(isMenuOpen ? null : w.agentAddress)}
                            title="Wallet options"
                            aria-label={`Options for ${label}`}
                            aria-expanded={isMenuOpen}
                          >
                            <MoreHorizontalIcon size={14} />
                          </button>
                          {isMenuOpen && (
                            <div
                              className="absolute right-0 top-8 z-30 flex min-w-[130px] flex-col overflow-hidden rounded-xl border border-border bg-card p-1 shadow-xl"
                              role="menu"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-ink transition-colors hover:bg-hover"
                                onClick={() => {
                                  setRenamingWalletAddr(w.agentAddress);
                                  setWalletRenameDraft(label);
                                  setWalletMenuAddr(null);
                                }}
                              >
                                <EditIcon size={12} />
                                <span>Rename</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-red transition-colors hover:bg-red/10 disabled:cursor-not-allowed disabled:opacity-40"
                                disabled={displayWallets.length <= 1}
                                title={
                                  displayWallets.length <= 1
                                    ? "At least one agent wallet is required"
                                    : `Delete ${label}`
                                }
                                onClick={() => handleDeleteWallet(w.agentAddress)}
                              >
                                <TrashIcon size={12} />
                                <span>Delete</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
          </div>
          {walletActionError && (
            <div
              className="rounded-xl border border-red/30 bg-red/10 px-3 py-2 text-[12px] text-red"
              role="status"
            >
              {walletActionError}
            </div>
          )}

          {loadingPortfolio && displayWallets.length === 0 ? (
            <div className="flex flex-wrap gap-2" aria-hidden="true">
              {Array.from({ length: 5 }).map((_, idx) => (
                <span key={`spl-skel-${idx}`} className="h-7 w-24 animate-pulse rounded-full bg-border" />
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[12px] text-ink">
                <div className="h-4 w-4 overflow-hidden rounded-full"><TokenBadge symbol="sol" /></div>
                <span className="font-mono">{solBal.toFixed(3)} SOL</span>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[12px] text-ink">
                <div className="h-4 w-4 overflow-hidden rounded-full"><TokenBadge symbol="dusdc" /></div>
                <span className="font-mono">{dUsdcBal.toFixed(2)} dUSDC</span>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[12px] text-ink">
                <div className="h-4 w-4 overflow-hidden rounded-full"><TokenBadge symbol="usdc" /></div>
                <span className="font-mono">{usdcBal.toFixed(2)} USDC (Circle)</span>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[12px] text-ink">
                <div className="h-4 w-4 overflow-hidden rounded-full"><TokenBadge symbol="dray" /></div>
                <span className="font-mono">{dRayBal.toFixed(3)} dRAY</span>
              </div>
              <div
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[12px] text-ink"
                title={`Pacifica Margin: $${pacificaAvail.toFixed(2)} avail / $${pacificaEquity.toFixed(2)} eq | Wallet SPL: ${usdpSplBal.toFixed(2)} USDP`}
              >
                <div className="h-4 w-4 overflow-hidden rounded-full"><TokenBadge symbol="usdp" /></div>
                <span className="font-mono">{usdpDisplayBal.toFixed(2)} USDP (Pacifica)</span>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-panel p-5 lg:col-span-5">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-[12px] font-medium uppercase tracking-wider text-muted">Total Value</div>
              {loadingPortfolio && displayWallets.length === 0 ? (
                <span className="mt-1.5 block h-[30px] w-[132px] animate-pulse rounded bg-border" />
              ) : (
                <div className="mt-1 font-mono text-[28px] font-bold tracking-tight text-ink">
                  ${totalUsdValue.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col divide-y divide-border/70 rounded-xl border border-border bg-card px-3.5">
            <div className="flex items-center justify-between py-2.5 text-[12px]">
              <span className="text-muted">Margin (USDP)</span>
              {loadingPortfolio && displayWallets.length === 0 ? (
                <span className="h-[13px] w-[112px] animate-pulse rounded bg-border" />
              ) : (
                <span className="font-mono text-ink">
                  ${pacificaAvail.toFixed(2)} avail / ${pacificaEquity.toFixed(2)}
                </span>
              )}
            </div>
            <div className="flex items-center justify-between py-2.5 text-[12px]">
              <span className="text-muted">Realized PnL</span>
              {loadingPortfolio && activityTrades.length === 0 ? (
                <span className="h-[13px] w-[64px] animate-pulse rounded bg-border" />
              ) : (
                <span className={`font-mono ${realizedPnl >= 0 ? "text-mint" : "text-red"}`}>
                  {realizedPnl >= 0 ? "+" : ""}${realizedPnl.toFixed(2)}
                </span>
              )}
            </div>
            <div className="flex items-center justify-between py-2.5 text-[12px]">
              <span className="text-muted">Active Strategies</span>
              {loadingPortfolio && strategies.length === 0 ? (
                <span className="h-[13px] w-[42px] animate-pulse rounded bg-border" />
              ) : (
                <span className="font-mono text-ink">{activeCronCount} / {strategies.length}</span>
              )}
            </div>
            <div className="flex items-center justify-between py-2.5 text-[12px]">
              <span className="text-muted">Open Positions</span>
              {loadingPortfolio && positions.length === 0 ? (
                <span className="h-[13px] w-[28px] animate-pulse rounded bg-border" />
              ) : (
                <span className="font-mono text-ink">{positions.length}</span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-around gap-3 pt-1">
            <button
              type="button"
              className="group flex flex-col items-center gap-1.5 text-[12px] font-medium text-muted transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
              onClick={openTransferModal}
              disabled={!activeWallet}
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-ink transition-colors group-hover:border-mint/40 group-hover:bg-hover">
                <SendIcon size={15} />
              </span>
              <span>Send</span>
            </button>
            {isPollarSession && (
              <button
                type="button"
                className="group flex flex-col items-center gap-1.5 text-[12px] font-medium text-muted transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                onClick={openDepositModal}
                disabled={!activeWallet || !pollarAuth.sendPayment}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full border border-mint/40 bg-mint/15 text-mint transition-colors group-hover:bg-mint/25">
                  <DepositIcon size={15} />
                </span>
                <span>Deposit</span>
              </button>
            )}
            <button
              type="button"
              className="group flex flex-col items-center gap-1.5 text-[12px] font-medium text-muted transition-colors hover:text-ink"
              onClick={() => setBottomTab("security")}
            >
              <span
                className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${
                  permitActive
                    ? "border-mint/40 bg-mint/15 text-mint group-hover:bg-mint/25"
                    : "border-border bg-card text-ink group-hover:border-mint/40 group-hover:bg-hover"
                }`}
              >
                <ShieldIcon size={15} />
              </span>
              <span>Security</span>
            </button>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-panel">
        <Tabs
          variant="underline"
          className="flex-wrap gap-1 px-4 pt-2"
          value={bottomTab}
          onChange={setBottomTab}
          items={[
            { value: "strategies", label: `Active Strategies (${strategies.length})` },
            { value: "positions", label: `Positions (${positions.length})` },
            { value: "activity", label: `Activity (${activityTrades.length})` },
            { value: "logs", label: `Cron Logs (${cronLogs.length})` },
            {
              value: "security",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <ShieldIcon size={12} />
                  <span>Security</span>
                  <span className={`h-1.5 w-1.5 rounded-full ${permitActive ? "bg-mint" : "bg-muted/50"}`} />
                </span>
              ),
            },
          ]}
        />

        <div className="p-0">
          {bottomTab === "strategies" && (
            <WalletStrategiesTab
              loading={loadingPortfolio}
              strategies={strategies}
              nowMs={nowMs}
              busyId={busyId}
              onToggleCron={handleToggleCron}
              onTickCron={handleTickCron}
            />
          )}

          {bottomTab === "positions" && (
            <WalletPositionsTab
              loading={loadingPortfolio}
              positions={positions}
              onOpenToken={onOpenToken}
              onSendPrompt={onSendPrompt}
            />
          )}

          {bottomTab === "activity" && (
            <WalletActivityTab loading={loadingPortfolio} activityTrades={activityTrades} />
          )}

          {bottomTab === "logs" && (
            <WalletLogsTab loading={loadingPortfolio} cronLogs={cronLogs} />
          )}

          {bottomTab === "security" && (
            <WalletSecurityTab
              permitActive={permitActive}
              onChainPermit={onChainPermit}
              isPollarOnlySession={isPollarOnlySession}
              dailyLimitInput={dailyLimitInput}
              setDailyLimitInput={setDailyLimitInput}
              slippagePctInput={slippagePctInput}
              setSlippagePctInput={setSlippagePctInput}
              executionMode={executionMode}
              onChangeExecutionMode={onChangeExecutionMode}
              securitySaving={securitySaving}
              securityNotice={securityNotice}
              onConnectExternalWallet={() => setWalletModalVisible(true)}
              onSaveSecurity={handleSaveSecurity}
              onDisableSecurity={handleDisableSecurity}
            />
          )}
        </div>
      </div>

      <WalletTransferModal
        open={transferOpen}
        activeWallet={activeWallet}
        mainWalletAddress={mainWalletAddress}
        transferAssets={TRANSFER_ASSETS}
        transferAsset={transferAsset}
        selectedAssetDecimals={selectedAssetMeta.decimals}
        selectedAssetAvail={selectedAssetAvail}
        getAvailableForAsset={getAvailableForAsset}
        transferDest={transferDest}
        setTransferDest={setTransferDest}
        transferAmount={transferAmount}
        setTransferAmount={setTransferAmount}
        transferSendAll={transferSendAll}
        setTransferSendAll={setTransferSendAll}
        transferStep={transferStep}
        setTransferStep={setTransferStep}
        transferLoading={transferLoading}
        transferError={transferError}
        setTransferError={setTransferError}
        transferResult={transferResult}
        isDestMainWallet={isDestMainWallet}
        onClose={closeTransferModal}
        onReset={resetTransferForm}
        onSelectAsset={handleSelectTransferAsset}
        onFillMyWallet={handleFillMyWallet}
        onMaxTransfer={handleMaxTransfer}
        onReviewTransfer={handleReviewTransfer}
        onConfirmTransfer={handleConfirmTransfer}
      />

      {isPollarSession && (
        <PollarDepositModal
          open={depositOpen}
          activeWallet={activeWallet}
          pollarAddress={pollarAuth.solanaAddress}
          canSendPayment={Boolean(pollarAuth.sendPayment)}
          depositAssets={DEPOSIT_ASSETS}
          depositAsset={depositAsset}
          selectedDepositTokenDecimals={selectedDepositMeta.tokenDecimals}
          selectedDepositPresets={selectedDepositMeta.presets}
          selectedDepositMint={selectedDepositMint}
          resolveMintForDepositAsset={resolveMintForDepositAsset}
          depositAmount={depositAmount}
          setDepositAmount={setDepositAmount}
          depositBaseUnitsPreview={depositBaseUnitsPreview}
          depositLoading={depositLoading}
          depositError={depositError}
          setDepositError={setDepositError}
          depositResult={depositResult}
          onClose={closeDepositModal}
          onReset={resetDepositForm}
          onSelectAsset={handleSelectDepositAsset}
          onSubmit={handleSubmitPollarDeposit}
        />
      )}
    </div>
  );
}
