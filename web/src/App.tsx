import React, { useState, useEffect, useMemo, useRef } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Navbar } from "./components/layout/Navbar";
import { ToastViewport } from "./components/ui/ToastViewport";
import { RpcStatusBar } from "./components/RpcStatusBar";
import { ResizeHandle } from "./components/ui/ResizeHandle";
import { Group, Panel, useDefaultLayout, usePanelRef } from "react-resizable-panels";
import type { Wallet } from "@anchor-lang/core";
import { SOLANA_RPC_URL, PM_AMM_COLLATERAL_MINT, PM_AMM_PROGRAM_ID, getExplorerTxUrl } from "./config";
import { usePollarAuth } from "./components/layout/PollarAuthBridge";
import { LeftSidebar } from "./components/layout/LeftSidebar";
import { LeftSidebarSkeleton } from "./components/layout/LeftSidebar.skeleton";
import { MainViewport, useAppRouter } from "./router";
import { useAppStore } from "./store/useAppStore";
import {
  buildOnChainTradingAccount,
  clearTradingKeypair,
  fetchOnChainPermit,
  fetchOnChainWalletBalances,
  getTradingKeypair,
  touchTradingSession,
} from "./lib/tradingAccount";
import {
  buildOpenDriftPerpTx,
  fetchVelocityOraclePrice,
  fetchVelocityUserPerps,
  type SupportedPerpAsset,
} from "./lib/velocity-perps";
import { decodeMarketName, fetchAllPmAmmMarkets, marketState, quoteSwap } from "./lib/predictive";
import { recordOrderHistory } from "./lib/supabase";
import { confirmSignature } from "./lib/confirmTx";

import {
  AgentItem,
  AiCreditBalance,
  AppNotification,
  CreditPurchaseRecord,
  ExecutionMode,
  PaperTrade,
  PendingTradeAction,
  StrategyPreview,
  PromptShortcut,
  WalletBalance,
  OnChainPermitInfo,
  ChatMessage,
  ChatSession,
  AgentWalletInfo,
  CronTickLog,
} from "./types";
import { API_BASE, SPL_MINTS, PROGRAM_ID } from "./config";
import { makeWelcomeMsg, useChatSessions } from "./hooks/useChatSessions";
import {
  callMcpTool,
  confirmStrategy,
  fetchCredits,
  fetchCronLogs,
  fetchNotifications,
  fetchPaperTrades,
  fetchPermit,
  fetchStrategyList,
  grantPermit,
  initAgentWallet,
  markNotificationsRead,
  purchaseCreditsWithAgent,
  revokePermit,
  sendChatMessage,
  setSecurityMode,
  startStrategyCron,
  stopStrategyCron,
  tickStrategyCron,
  verifyCreditPurchase,
} from "./lib/api";

export function App() {
  const { publicKey, connected: walletAdapterConnected, sendTransaction, signMessage } = useWallet();
  const { connection } = useConnection();
  const pollarAuth = usePollarAuth();
  const { defaultLayout: rootDefaultLayout, onLayoutChanged: onRootLayoutChanged } = useDefaultLayout({
    id: "trea-root-layout",
    storage: localStorage,
  });
  const leftSidebarPanelRef = usePanelRef();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { route, navigate } = useAppRouter();
  const {
    connected,
    walletAddress,
    walletBalance,
    agentWallet,
    permitActive,
    executionMode,
    onChainPermit,
    creditBalance,
    creditLoading,
    selectedModel,
    loadingAgents,
    treasolAgents,
    communityAgents,
    selectedAgent,
    preview,
    paperTrades,
    drawerCronLogs,
    notifications,
    unreadCount,
    toastNotification,
    securitySaving,
    loading,
    isRunning,
    setWalletConnection,
    setWalletBalance,
    setAgentWallet,
    setPermitActive,
    setExecutionMode,
    setOnChainPermit,
    setCreditBalance,
    setCreditLoading,
    setSelectedModel,
    setLoadingAgents,
    setTreasolAgents,
    setCommunityAgents,
    setSelectedAgent,
    setPreview,
    setPaperTrades,
    setDrawerCronLogs,
    setNotifications,
    setUnreadCount,
    setToastNotification,
    setSecuritySaving,
    setLoading,
    setIsRunning,
  } = useAppStore();
  const [prompt, setPrompt] = useState("");
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const adapterAddr = publicKey ? publicKey.toBase58() : "";
    const resolvedAddr = adapterAddr || (pollarAuth.isAuthenticated ? pollarAuth.solanaAddress : "");
    const resolvedConnected = Boolean(resolvedAddr) && (walletAdapterConnected || pollarAuth.isAuthenticated);
    setWalletConnection({
      walletAddress: resolvedAddr,
      connected: resolvedConnected,
      walletAdapterConnected,
    });
  }, [publicKey, walletAdapterConnected, pollarAuth.isAuthenticated, pollarAuth.solanaAddress, setWalletConnection]);

  const {
    chatSessions,
    activeSessionId,
    messages,
    setMessages,
    handleNewSession,
    handleSelectSession,
    handleRenameSession,
    handleToggleArchiveSession,
    handleDeleteSession,
  } = useChatSessions(walletAddress);

  const fetchPaperTradesForStrategy = async (strategyId: string) => {
    try {
      const records = await fetchPaperTrades(strategyId);
      if (Array.isArray(records)) {
        setPaperTrades(records as PaperTrade[]);
      }
    } catch {
      // Keep existing trades if offline
    }
  };

  const fetchCronLogsForStrategy = async (strategyId: string) => {
    try {
      const data = await fetchCronLogs(strategyId);
      if (Array.isArray(data.logs)) {
        setDrawerCronLogs(data.logs);
      }
    } catch {
      // Ignore offline error
    }
  };

  const refreshAgentWallet = async (ownerAddr: string) => {
    try {
      const [tradingAccount, mainBal] = await Promise.all([
        buildOnChainTradingAccount(connection, ownerAddr),
        fetchOnChainWalletBalances(connection, ownerAddr),
      ]);
      setAgentWallet(tradingAccount);
      setWalletBalance(mainBal);
      return tradingAccount;
    } catch { }
    return null;
  };

  useEffect(() => {
    async function loadBackendData() {
      if (!walletAddress) {
        clearTradingKeypair();
        setWalletBalance(null);
        setAgentWallet(null);
        setOnChainPermit(null);
        setPermitActive(false);
        setNotifications([]);
        setUnreadCount(0);
        setCreditBalance(null);
        setCreditLoading(false);
        setLoadingAgents(false);
        return;
      }
      setLoadingAgents(true);
      setCreditLoading(true);
      try {
        const [strats, _agentData, permitData] = await Promise.all([
          fetchStrategyList().catch(() => null),
          refreshAgentWallet(walletAddress),
          fetchOnChainPermit(connection, walletAddress),
        ]);

        if (permitData) {
          setOnChainPermit(permitData);
          setPermitActive(Boolean(permitData.exists && permitData.isActive));
        }

        if (Array.isArray(strats) && strats.length > 0 && strats[0]?.id) {
          fetchPaperTradesForStrategy(strats[0].id);
          fetchCronLogsForStrategy(strats[0].id);
        } else {
          setPaperTrades([]);
          setDrawerCronLogs([]);
        }

        try {
          const [notifData, creditData] = await Promise.all([
            fetchNotifications(walletAddress).catch(() => null),
            fetchCredits(walletAddress).catch(() => null),
          ]);
          if (Array.isArray(notifData?.notifications)) {
            setNotifications(notifData.notifications);
            setUnreadCount(Number(notifData.unreadCount) || 0);
          }
          if (creditData?.success) {
            setCreditBalance(creditData);
          }
        } catch {
          setOnChainPermit(null);
          setPermitActive(false);
        } finally {
          setCreditLoading(false);
        }
      } catch {
        setWalletBalance({ sol: 0, usdc: 0, isLiveRpc: false });
      } finally {
        setLoadingAgents(false);
      }
    }

    loadBackendData();
  }, [walletAddress]);

  const handleAgentWalletChange = (nextWallet: AgentWalletInfo) => {
    setAgentWallet(nextWallet);
  };

  const showToast = (notif: AppNotification) => {
    setToastNotification(notif);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastNotification(null);
    }, 4500);
  };

  // Real-time SSE stream for strategy status transitions & deduplicated execution notifications
  useEffect(() => {
    if (!connected || !API_BASE || API_BASE.includes("localhost:3001")) return;
    const source = new EventSource(`${API_BASE}/events`);

    const onStrategyStatus = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data);
        const patchStatus = (prev: AgentItem[]) =>
          prev.map((a) =>
            a.id === data.strategyId
              ? {
                ...a,
                cronStatus: data.status,
                nextRunAt: data.nextRunAt,
                executionCount: data.executionCount ?? a.executionCount,
              }
              : a
          );
        setTreasolAgents(patchStatus);
        setCommunityAgents(patchStatus);
        if (data.status === "failed" || data.status === "completed") {
          setIsRunning(false);
        } else if (data.status === "active" || data.status === "executing") {
          setIsRunning(true);
        }
        if (data.status === "active" || data.status === "completed" || data.status === "failed") {
          if (walletAddress) refreshAgentWallet(walletAddress);
        }
      } catch { }
    };

    const onNotification = (ev: MessageEvent) => {
      try {
        const payload = JSON.parse(ev.data);
        const notif: AppNotification | undefined = payload?.notification;
        if (!notif) return;
        setNotifications((prev) => {
          if (prev.some((x) => x.id === notif.id)) return prev;
          return [notif, ...prev].slice(0, 60);
        });
        setUnreadCount((c) => c + 1);
        showToast(notif);
        if (notif.status === "executed" && walletAddress) {
          refreshAgentWallet(walletAddress);
        }
      } catch { }
    };

    source.addEventListener("strategy_status", onStrategyStatus);
    source.addEventListener("notification", onNotification);

    return () => {
      source.removeEventListener("strategy_status", onStrategyStatus);
      source.removeEventListener("notification", onNotification);
      source.close();
    };
  }, [connected, walletAddress]);

  const handleMarkAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
    try {
      await markNotificationsRead(walletAddress);
    } catch { }
  };

  const handleChangeExecutionMode = async (mode: ExecutionMode) => {
    setExecutionMode(mode);
    if (!walletAddress) return;
    try {
      await setSecurityMode(walletAddress, mode);
    } catch { }
  };

  const handlePurchaseCredits = async (
    credits: number,
    paymentSource: "agent_wallet" | "main_wallet" = "main_wallet",
    paymentAsset: "SOL" | "USDC" | "dUSDC" = "SOL"
  ) => {
    if (!walletAddress) {
      throw new Error("Connect wallet first");
    }

    if (paymentSource === "agent_wallet") {
      const data = await purchaseCreditsWithAgent({
        walletAddress,
        packageId: String(credits),
        paymentAsset,
      });
      if (!data.success) {
        throw new Error(data.error || `Failed to pay AI credits with Agent Wallet ${paymentAsset}`);
      }
      setCreditBalance(data.credits);
      refreshAgentWallet(walletAddress);
      return { purchase: data.purchase, credits: data.credits };
    }

    const activeAccount =
      creditBalance ||
      (await fetchCredits(walletAddress));
    const treasury = activeAccount.treasuryAddress;
    if (!treasury) {
      throw new Error("Treasury address unavailable");
    }

    const priceSol = credits * (activeAccount.pricing?.solPerCredit ?? 0.001);
    const priceUsd = credits * (activeAccount.pricing?.usdPerCredit ?? 0.1);
    let txSignature = "";

    if (paymentAsset === "SOL") {
      const lamports = Math.round(priceSol * LAMPORTS_PER_SOL);
      if (walletAdapterConnected && publicKey && sendTransaction) {
        const tx = new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: publicKey,
            toPubkey: new PublicKey(treasury),
            lamports,
          })
        );
        txSignature = await sendTransaction(tx, connection);
        await confirmSignature(connection, txSignature, "confirmed");
      } else if (pollarAuth.isAuthenticated && pollarAuth.sendPayment) {
        const outcome = await pollarAuth.sendPayment({
          chain: "SOLANA",
          destination: treasury,
          amount: String(lamports),
        });
        if (outcome.status === "error") {
          throw new Error(outcome.details || outcome.message || "Pollar SOL payment failed");
        }
        if (outcome.status === "cosign_pending") {
          throw new Error("Payment requires Pollar cosign approval.");
        }
        txSignature = outcome.hash || "";
      } else {
        throw new Error("Main wallet signer is unavailable for native SOL transfer.");
      }
    } else {
      const mintAddress = SPL_MINTS[paymentAsset];
      const atomicAmount = BigInt(Math.round(priceUsd * 1_000_000));

      if (walletAdapterConnected && publicKey && sendTransaction) {
        const mintPubkey = new PublicKey(mintAddress);
        const treasuryPubkey = new PublicKey(treasury);
        const sourceAta = getAssociatedTokenAddressSync(mintPubkey, publicKey);
        const treasuryAta = getAssociatedTokenAddressSync(mintPubkey, treasuryPubkey);

        const [sourceAtaInfo, treasuryAtaInfo] = await Promise.all([
          connection.getAccountInfo(sourceAta),
          connection.getAccountInfo(treasuryAta),
        ]);
        if (!sourceAtaInfo) {
          throw new Error(`No ${paymentAsset} token account found in connected main wallet.`);
        }

        const tx = new Transaction();
        if (!treasuryAtaInfo) {
          tx.add(createAssociatedTokenAccountIdempotentInstruction(publicKey, treasuryAta, treasuryPubkey, mintPubkey));
        }
        tx.add(createTransferInstruction(sourceAta, treasuryAta, publicKey, atomicAmount));
        txSignature = await sendTransaction(tx, connection);
        await confirmSignature(connection, txSignature, "confirmed");
      } else if (pollarAuth.isAuthenticated && pollarAuth.sendPayment) {
        const outcome = await pollarAuth.sendPayment({
          chain: "SOLANA",
          destination: treasury,
          amount: atomicAmount.toString(),
          mint: mintAddress,
        });
        if (outcome.status === "error") {
          throw new Error(outcome.details || outcome.message || `Pollar ${paymentAsset} payment failed`);
        }
        if (outcome.status === "cosign_pending") {
          throw new Error("Payment requires Pollar cosign approval.");
        }
        txSignature = outcome.hash || "";
      } else {
        throw new Error(`Main wallet signer is unavailable for ${paymentAsset} SPL transfer.`);
      }
    }

    if (!txSignature) {
      throw new Error("No transaction signature returned from wallet.");
    }

    const verifyData = await verifyCreditPurchase({ walletAddress, packageId: String(credits), paymentAsset, txSignature });
    if (!verifyData.success) {
      throw new Error(verifyData.error || `Failed to verify ${paymentAsset} payment on-chain`);
    }
    setCreditBalance(verifyData.credits);
    return { purchase: verifyData.purchase, credits: verifyData.credits };
  };

  const handleApprovePendingAction = async (_messageId: string, _action: PendingTradeAction) => {
    setMessages((prev) => [
      ...prev,
      {
        id: `exec-disabled-${Date.now()}`,
        sender: "treasol",
        text: "Order execution from AI chat is not available yet. Please place orders directly on the Trade terminal.",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
  };

  const handleCancelPendingAction = (messageId: string, actionId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? {
            ...m,
            pendingActions: m.pendingActions?.map((a) =>
              a.id === actionId ? { ...a, status: "cancelled" } : a
            ),
          }
          : m
      )
    );
  };

  const handleSaveSecuritySettings = async (settings: { dailyBudgetUsd: number; slippageBps: number }) => {
    if (!walletAddress) {
      throw new Error("Connect a wallet or sign in via Pollar before updating security limits.");
    }
    setSecuritySaving(true);
    try {
      const data = await grantPermit({ walletAddress, dailyBudgetUsd: settings.dailyBudgetUsd, slippageBps: settings.slippageBps, executionMode });
      if (!data.success) {
        throw new Error(data.error || "Failed to save security settings");
      }
      setPermitActive(true);
      setOnChainPermit({
        exists: true,
        programId: PROGRAM_ID,
        pdaAddress: data.pdaAddress,
        isActive: true,
        maxSpendPerTradeUsd: data.maxSpendPerTradeUsd ?? settings.dailyBudgetUsd,
        maxDailyBudgetUsd: data.maxDailyBudgetUsd ?? settings.dailyBudgetUsd,
        spentTodayUsd: data.spentTodayUsd ?? 0,
        maxSlippageBps: data.maxSlippageBps ?? settings.slippageBps,
        explorerUrl: data.explorerUrl,
      });
    } finally {
      setSecuritySaving(false);
    }
  };

  const handleRevokeSecurity = async () => {
    if (!walletAddress) {
      throw new Error("Connect a wallet or sign in via Pollar before revoking security limits.");
    }
    setSecuritySaving(true);
    try {
      const data = await revokePermit(walletAddress);
      if (!data.success) {
        throw new Error(data.error || "Failed to disable security");
      }
      setPermitActive(false);
      setOnChainPermit((prev) =>
        prev
          ? { ...prev, isActive: false }
          : {
            exists: true,
            programId: PROGRAM_ID,
            pdaAddress: data.pdaAddress,
            isActive: false,
            maxDailyBudgetUsd: 200,
            maxSlippageBps: 50,
            spentTodayUsd: 0,
            explorerUrl: data.explorerUrl,
          }
      );
    } finally {
      setSecuritySaving(false);
    }
  };

  const handleSendMessage = async (msgText: string) => {
    const textToSend = msgText.trim();
    if (!textToSend || loading) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: "user",
      text: textToSend,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setPrompt("");
    setLoading(true);

    try {
      const historyPayload = messages.slice(-10).map((m) => ({
        role: m.sender === "user" ? "user" : "model",
        text: m.text,
        content: m.text,
      }));

      const tradingKp = getTradingKeypair(walletAddress);
      const readKp = tradingKp ?? Keypair.generate();
      const tradingWallet: Wallet = {
        publicKey: readKp.publicKey,
        payer: readKp,
        signTransaction: async <T,>(tx: T) => tx,
        signAllTransactions: async <T,>(txs: T[]) => txs,
      };
      const [{ AnchorProvider }, { PmAmmClient }] = await Promise.all([
        import("@anchor-lang/core"),
        import("@pm-amm/sdk"),
      ]);
      const pmClient = PmAmmClient.fromProvider(
        new AnchorProvider(connection, tradingWallet, { commitment: "confirmed" }),
        new PublicKey(PM_AMM_PROGRAM_ID),
        new PublicKey(PM_AMM_COLLATERAL_MINT)
      );

      const [perpPositions, solPrice, btcPrice, ethPrice, rawMarkets] = await Promise.all([
        tradingKp ? fetchVelocityUserPerps(connection, tradingKp.publicKey).catch(() => []) : Promise.resolve([]),
        fetchVelocityOraclePrice(connection, "SOL").catch(() => null),
        fetchVelocityOraclePrice(connection, "BTC").catch(() => null),
        fetchVelocityOraclePrice(connection, "ETH").catch(() => null),
        fetchAllPmAmmMarkets(pmClient).catch(() => []),
      ]);

      const onChainContext = {
        perpPositions: perpPositions.map((p) => ({
          kind: p.kind,
          asset: p.asset,
          marketIndex: p.marketIndex,
          side: p.side,
          sizeUnits: p.sizeUnits,
          entryNotionalUsd: p.entryNotionalUsd,
          orderId: p.orderId,
        })),
        oraclePrices: {
          ...(solPrice ? { SOL: solPrice } : {}),
          ...(btcPrice ? { BTC: btcPrice } : {}),
          ...(ethPrice ? { ETH: ethPrice } : {}),
        },
        pmMarkets: rawMarkets.slice(0, 12).map((m) => {
          const st = marketState(m.account);
          return {
            pubkey: m.publicKey.toBase58(),
            name: decodeMarketName(m.account.name as any, m.publicKey.toBase58().slice(0, 8)),
            yesPrice: Number(st.price.toFixed(4)),
            noPrice: Number((1 - st.price).toFixed(4)),
            secondsLeft: st.secondsLeft,
            resolved: st.resolved,
          };
        }),
        balances: {
          sol: agentWallet?.balance?.sol ?? walletBalance?.sol ?? 0,
          usdc: agentWallet?.splBalances?.usdc ?? walletBalance?.usdc ?? 0,
        },
      };

      const chatRes = await sendChatMessage({
        message: textToSend,
        history: historyPayload,
        walletAddress,
        tradingAddress: tradingKp?.publicKey.toBase58() || "",
        model: selectedModel,
        executionMode,
        onChainContext,
      });

      if (chatRes.status === 402) {
        const data = chatRes.data;
        if (data?.credits) setCreditBalance(data.credits);
        const starterPkg = (Array.isArray(data?.packages) ? data.packages[0] : null) || {
          id: "starter",
          credits: 50,
          priceSol: 0.01,
        };
        const quickTopup: PendingTradeAction = {
          id: `act-credit-${Date.now()}`,
          tool: "buy_ai_credits",
          args: {
            ownerAddress: walletAddress,
            packageId: starterPkg.id,
            credits: starterPkg.credits,
            amountSol: starterPkg.priceSol,
            paymentSource: "agent_wallet",
          },
          summary: `TOP UP +${starterPkg.credits} AI Credits (${starterPkg.priceSol} SOL · Agent Wallet)`,
          inputToken: "SOL",
          outputToken: `${starterPkg.credits} CR`,
          amountLabel: `${starterPkg.priceSol} SOL -> ${starterPkg.credits} Credits`,
          slippageBps: 0,
          status: "pending",
        };
        const lowCreditMsg: ChatMessage = {
          id: `credit-empty-${Date.now()}`,
          sender: "treasol",
          text: `${data?.error || "Saldo AI Credit Anda habis."} Klik **Approve & Pay SOL** di bawah untuk isi **+${starterPkg.credits} AI Credits** (${starterPkg.priceSol} SOL), atau klik badge **Credits** di bar input untuk pilih paket & sumber wallet lain.`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          pendingActions: [quickTopup],
        };
        setMessages((prev) => [...prev, lowCreditMsg]);
        return;
      }

      const data = chatRes.data;
      if (data.credits) setCreditBalance(data.credits);
      let attachedPreview: StrategyPreview | undefined = undefined;

      if (data.hasStrategy && data.strategy) {
        const strat = data.strategy;
        const trigger = strat.triggers?.[0];
        const exitTrigger = strat.exitTriggers?.[0];
        const action = strat.actions?.[0];
        attachedPreview = {
          id: strat.id,
          trigger: trigger
            ? trigger.type === "schedule"
              ? `Every ${strat.intervalSeconds || 60}s${strat.maxExecutions ? ` (max ${strat.maxExecutions}x)` : ""}`
              : `${trigger.targetAsset} ${trigger.type.replace(/_/g, " ")} ${trigger.operator} ${trigger.value}${trigger.type === "funding_rate" ? "%" : " USD"}`
            : "SOL funding rate <= -0.05%",
          exitTrigger: exitTrigger
            ? `${exitTrigger.targetAsset} ${exitTrigger.type.replace(/_/g, " ")} ${exitTrigger.operator} ${exitTrigger.value}${exitTrigger.type === "funding_rate" ? "%" : " USD"}`
            : undefined,
          action: action?.type ? `${String(action.type).toUpperCase()} ${action.amountUsd || 50} USDC` : "PERP LONG 50 USDC",
          venue: action?.venue ? String(action.venue) : "Velocity Perps",
          leverage: `${action?.leverage || 1}x`,
          slippage: `${((action?.maxSlippageBps || 50) / 100).toFixed(2)}% cap`,
          dailyBudget: `$${strat.riskLimits?.maxDailyBudgetUsd || 500}`,
          cronStatus: strat.cronStatus || "paused",
          rawStrategy: strat,
        };

        setPreview(attachedPreview);
      }

      const confirmedToolProvenance = Array.isArray(data.toolCalls)
        ? [...data.toolCalls]
          .reverse()
          .find((tc: any) => tc?.result?.provenance?.onChainStatus === "confirmed")
          ?.result?.provenance
        : undefined;

      const isDraftStrategy =
        Array.isArray(data.toolCalls) &&
        data.toolCalls.some(
          (tc: { tool?: string; result?: { isDraft?: boolean } } | null | undefined) =>
            tc?.tool === "create_automated_strategy" && tc?.result?.isDraft === true
        );

      const aiMsg: ChatMessage = {
        id: `ai-${Date.now()}`,
        sender: "treasol",
        text: data.reply || "Strategy formulated.",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        strategy: attachedPreview,
        strategyStatus: attachedPreview
          ? !isDraftStrategy && attachedPreview.cronStatus === "active"
            ? "confirmed"
            : "pending"
          : undefined,
        pendingActions: Array.isArray(data.pendingActions)
          ? data.pendingActions.map((a: PendingTradeAction) => ({ ...a, status: "pending" }))
          : undefined,
        toolCalls: Array.isArray(data.toolCalls) ? data.toolCalls : undefined,
        provenance: confirmedToolProvenance || data.provenance,
        artifact: data.artifact,
      };

      setMessages((prev) => [...prev, aiMsg]);

      if (Array.isArray(data.toolCalls) && data.toolCalls.some((t: any) => t.category === "tx") && walletAddress) {
        refreshAgentWallet(walletAddress);
      }

      return;
    } catch {
      const errorMsg: ChatMessage = {
        id: `err-${Date.now()}`,
        sender: "treasol",
        text: "Maaf, terjadi kendala saat menghubungkan ke Treasol AI. Silakan coba kembali atau gunakan prompt shortcut di atas.",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setLoading(false);
    }
  };

  const handleClearChat = () => {
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        sender: "treasol",
        text: "Conversation reset. How can Treasol help you trade on Solana today?",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
  };

  const handleSelectShortcut = (shortcut: PromptShortcut) => {
    setPrompt(shortcut.prompt);
    handleSendMessage(shortcut.prompt);
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-transparent text-ink">
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        <Group
          orientation="horizontal"
          defaultLayout={rootDefaultLayout}
          onLayoutChanged={onRootLayoutChanged}
          className="flex-1 min-h-0"
        >
          <Panel
            panelRef={leftSidebarPanelRef}
            id="left-sidebar"
            collapsible
            collapsedSize="6px"
            defaultSize="26%"
            minSize="18%"
            maxSize="22%"
            onResize={(panelSize) => {
              setSidebarCollapsed(panelSize.inPixels <= 16);
            }}
            className="min-w-0"
          >
            {!sidebarCollapsed && (
              <LeftSidebar
                leftSidebarPanelRef={leftSidebarPanelRef}
              shortcuts={[]}
              currentPrompt={prompt}
              onPromptChange={setPrompt}
              onSubmitMessage={handleSendMessage}
              onSelectShortcut={handleSelectShortcut}
              onWhatCanDoClick={() => {
                handleSendMessage("Explain automated funding rate arbitrage and trading agents on Solana");
              }}
              loading={loading}
              messages={messages}
              onClearChat={handleClearChat}
              executionMode={executionMode}
              onChangeExecutionMode={handleChangeExecutionMode}
              selectedModel={selectedModel}
              onSelectModel={setSelectedModel}
              creditBalance={creditBalance}
              creditLoading={creditLoading}
              agentSolBalance={agentWallet?.balance?.sol ?? walletBalance?.sol ?? 0}
              agentSplBalances={agentWallet?.splBalances ?? null}
              canUseMainWallet={Boolean(walletAdapterConnected || (pollarAuth.isAuthenticated && pollarAuth.sendPayment))}
              onPurchaseCredits={handlePurchaseCredits}
              sessions={chatSessions}
              activeSessionId={activeSessionId}
              onSelectSession={handleSelectSession}
              onNewSession={handleNewSession}
              onRenameSession={handleRenameSession}
              onToggleArchiveSession={handleToggleArchiveSession}
              onDeleteSession={handleDeleteSession}
              strategyPreview={preview}
            />
            )}
          </Panel>
          <ResizeHandle orientation="horizontal" />
          <Panel id="main-content" defaultSize="74%" minSize="55%" className="flex flex-col min-w-0 min-h-0">
            <div className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
              <Navbar
                activeRoute={route}
                onNavigate={navigate}
                balance={walletBalance}
                agentWallet={agentWallet}
                onChainPermit={onChainPermit}
                permitActive={permitActive}
                notifications={notifications}
                unreadCount={unreadCount}
                onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
                toastNotification={toastNotification}
                onDismissToast={() => setToastNotification(null)}
                pollarAuth={pollarAuth}
              />
              <main className="flex-1 min-w-0 min-h-0 overflow-y-auto">
                <MainViewport
                  route={route}
                  navigate={navigate}
                  mainWalletAddress={walletAddress}
                  agentWallet={agentWallet}
                  onAgentWalletChange={handleAgentWalletChange}
                  permitActive={permitActive}
                  executionMode={executionMode}
                  onChangeExecutionMode={handleChangeExecutionMode}
                  onChainPermit={onChainPermit}
                  paperTrades={paperTrades}
                  onRefreshWallet={() => walletAddress && refreshAgentWallet(walletAddress)}
                  onSendPrompt={(p) => {
                    setPrompt(p);
                    handleSendMessage(p);
                  }}
                  onSaveSecuritySettings={handleSaveSecuritySettings}
                  onRevokeSecurity={handleRevokeSecurity}
                  securitySaving={securitySaving}
                />
              </main>
            </div>
          </Panel>
        </Group>
      </div>
        <RpcStatusBar />
      <ToastViewport />
    </div>
  );
}
