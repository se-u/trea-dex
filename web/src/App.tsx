import React, { useState, useEffect, useMemo, useRef } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Navbar } from "./components/layout/Navbar";
import { Drawer } from "./components/ui/Drawer";
import { ToastViewport } from "./components/ui/ToastViewport";
import { RpcStatusBar } from "./components/RpcStatusBar";
import { ResizeHandle } from "./components/ui/ResizeHandle";
import { Group, Panel, useDefaultLayout, usePanelRef } from "react-resizable-panels";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { SOLANA_RPC_URL, PM_AMM_MUSDC_MINT, PM_AMM_PROGRAM_ID } from "./config";
import { usePollarAuth } from "./components/layout/PollarAuthBridge";
import { LeftSidebar } from "./components/layout/LeftSidebar";
import { LeftSidebarSkeleton } from "./components/layout/LeftSidebar.skeleton";
import { AgentDetailPanel } from "./components/agents/AgentDetailPanel";
import { AgentDetailPanelSkeleton } from "./components/agents/AgentDetailPanel.skeleton";
import { MainViewport, useAppRouter } from "./router";
import { useAppStore } from "./store/useAppStore";
import {
  buildOnChainTradingAccount,
  clearTradingKeypair,
  ensureTradingKeypair,
  fetchOnChainPermit,
  fetchOnChainWalletBalances,
  getTradingKeypair,
} from "./lib/tradingAccount";
import {
  buildOpenDriftPerpTx,
  fetchVelocityOraclePrice,
  fetchVelocityUserPerps,
  type SupportedPerpAsset,
} from "./lib/velocity-perps";
import { decodeMarketName, fetchAllPmAmmMarkets, marketState, quoteSwap } from "./lib/predictive";
import { buildRegisterHedgePolicyTx } from "./lib/trea-hedge";
import { recordOrderHistory } from "./lib/supabase";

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
import { API_BASE, DEVNET_SPL_MINTS, PROGRAM_ID } from "./config";
import {
  formatStrategyActionLabel,
  formatStrategyVenueLabel,
  mapBackendTrade,
  mapStrategyToAgent,
} from "./lib/strategy-mapper";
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
  const [drawerState, setDrawerState] = useState<{
    agent: AgentItem;
    messageId?: string;
    draftStatus?: "pending" | "confirmed" | "cancelled";
    strategyPreview?: StrategyPreview;
  } | null>(null);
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
        setPaperTrades(records.map(mapBackendTrade));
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

        if (Array.isArray(strats)) {
          const liveAgents = strats.map((s, idx) => mapStrategyToAgent(s, idx));
          const treasolList = liveAgents.filter((a) => a.category !== "community");
          const communityList = liveAgents.filter((a) => a.category === "community");
          setTreasolAgents(treasolList);
          setCommunityAgents(communityList);
          if (liveAgents.length > 0) {
            setSelectedAgent(treasolList[0] || liveAgents[0]);
            fetchPaperTradesForStrategy((treasolList[0] || liveAgents[0]).id);
            fetchCronLogsForStrategy((treasolList[0] || liveAgents[0]).id);
          } else {
            setSelectedAgent(null);
            setPaperTrades([]);
            setDrawerCronLogs([]);
          }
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
        setDrawerState((prev) =>
          prev && prev.agent.id === data.strategyId
            ? {
              ...prev,
              agent: {
                ...prev.agent,
                cronStatus: data.status,
                nextRunAt: data.nextRunAt,
                executionCount: data.executionCount ?? prev.agent.executionCount,
              },
            }
            : prev
        );
        if (data.status === "failed" || data.status === "completed") {
          setIsRunning(false);
        } else if (data.status === "active" || data.status === "executing") {
          setIsRunning(true);
        }
        if (drawerState?.agent?.id === data.strategyId) {
          fetchCronLogsForStrategy(data.strategyId);
          fetchPaperTradesForStrategy(data.strategyId);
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
        if (drawerState?.agent?.id === notif.strategyId) {
          fetchCronLogsForStrategy(notif.strategyId);
          fetchPaperTradesForStrategy(notif.strategyId);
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
  }, [connected, walletAddress, drawerState?.agent?.id]);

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
        await connection.confirmTransaction(txSignature, "confirmed");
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
      const mintAddress = DEVNET_SPL_MINTS[paymentAsset];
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
        await connection.confirmTransaction(txSignature, "confirmed");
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

  const handleApprovePendingAction = async (messageId: string, action: PendingTradeAction) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? {
            ...m,
            pendingActions: m.pendingActions?.map((a) =>
              a.id === action.id ? { ...a, status: "executing" } : a
            ),
          }
          : m
      )
    );
    try {
      if (action.tool === "buy_ai_credits") {
        const creditQty = Number(action.args?.credits || 50);
        const source: "agent_wallet" | "main_wallet" =
          action.args?.paymentSource === "main_wallet" ? "main_wallet" : "agent_wallet";
        const rawAsset = action.args?.paymentAsset;
        const paymentAsset: "SOL" | "USDC" | "dUSDC" =
          rawAsset === "USDC" || rawAsset === "dUSDC" ? rawAsset : "SOL";
        const { purchase, credits } = await handlePurchaseCredits(creditQty, source, paymentAsset);
        const paidLabel =
          (purchase.paymentAsset || paymentAsset) === "SOL"
            ? `${purchase.amountSol} SOL`
            : `${purchase.amountToken ?? Number((creditQty * 0.02).toFixed(2))} ${purchase.paymentAsset || paymentAsset}`;
        const execReplyMsg: ChatMessage = {
          id: `exec-res-${Date.now()}`,
          sender: "treasol",
          text: `Top-up **+${purchase.credits} AI Credits** (${paidLabel}) succeeded.\n- Current AI Credits balance: **${credits.credits} cr**\n- Tx: \`${purchase.txSignature}\`\n- Explorer: ${purchase.explorerUrl}`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        };
        setMessages((prev) => [
          ...prev.map((m) =>
            m.id === messageId
              ? {
                ...m,
                pendingActions: m.pendingActions?.map((a) =>
                  a.id === action.id
                    ? { ...a, status: "executed" as const, explorerUrl: purchase.explorerUrl }
                    : a
                ),
              }
              : m
          ),
          execReplyMsg,
        ]);
        return;
      }

      if (
        action.tool === "execute_perp_order" ||
        action.tool === "execute_cross_market_hedge" ||
        action.tool === "execute_pm_amm_swap"
      ) {
        const tradingKp = await ensureTradingKeypair(walletAddress, signMessage);
        useAppStore.getState().bumpSessionVersion();
        const clusterParam = SOLANA_RPC_URL.includes("devnet") ? "devnet" : "custom";
        const tradingWallet: Wallet = {
          publicKey: tradingKp.publicKey,
          payer: tradingKp,
          signTransaction: async <T extends { partialSign?: (...args: any[]) => void; sign?: (...args: any[]) => void }>(tx: T) => {
            if ("version" in tx && typeof tx.sign === "function") tx.sign([tradingKp]);
            else if (typeof tx.partialSign === "function") tx.partialSign(tradingKp);
            return tx;
          },
          signAllTransactions: async <T extends { partialSign?: (...args: any[]) => void; sign?: (...args: any[]) => void }>(txs: T[]) => {
            for (const tx of txs) {
              if ("version" in tx && typeof tx.sign === "function") tx.sign([tradingKp]);
              else if (typeof tx.partialSign === "function") tx.partialSign(tradingKp);
            }
            return txs;
          },
        };
        const pmClient = PmAmmClient.fromProvider(
          new AnchorProvider(connection, tradingWallet, { commitment: "confirmed" }),
          new PublicKey(PM_AMM_PROGRAM_ID),
          new PublicKey(PM_AMM_MUSDC_MINT)
        );

        let finalSig = "";
        let policyRegistered = false;

        if (action.tool === "execute_pm_amm_swap") {
          const marketPk = new PublicKey(String(action.args.pmMarketPubkey));
          const outcome = action.args.outcome === "no" ? "no" : "yes";
          const amountMusdc = Math.max(1, Number(action.args.amountMusdc || 10));
          const rawIn = Math.round(amountMusdc * 1_000_000);
          const allMkts = await fetchAllPmAmmMarkets(pmClient);
          const found = allMkts.find((m) => m.publicKey.equals(marketPk));
          if (!found) throw new Error("pm-AMM market not found on-chain.");
          const dir = outcome === "yes" ? "usdcToYes" : "usdcToNo";
          const q = quoteSwap(found.account, dir, rawIn);
          finalSig = await pmClient.send.swap(marketPk, dir, rawIn, Math.floor(q.out * 0.95));
        } else {
          const asset = (String(action.args.asset || "SOL").toUpperCase() as SupportedPerpAsset);
          const side = action.args.side === "short" ? "short" : "long";
          const notionalUsd = Number(action.args.notionalUsd || 100);
          const entryPriceUsd =
            Number(action.args.entryPriceUsd) ||
            (await fetchVelocityOraclePrice(connection, asset).catch(() => null)) ||
            150;
          const hedgeAmountMusdc = Number(action.args.hedgeAmountMusdc || 0);
          const pmMarketPubkey = action.args.pmMarketPubkey ? String(action.args.pmMarketPubkey) : "";

          if (action.tool === "execute_cross_market_hedge" && hedgeAmountMusdc > 0 && pmMarketPubkey) {
            const musdcAta = getAssociatedTokenAddressSync(
              new PublicKey(PM_AMM_MUSDC_MINT),
              tradingKp.publicKey
            );
            const [solLamports, musdcBalRes] = await Promise.all([
              connection.getBalance(tradingKp.publicKey, "confirmed"),
              connection.getTokenAccountBalance(musdcAta, "confirmed").catch(() => null),
            ]);
            if (solLamports < 30_000_000) {
              throw new Error(`Insufficient SOL in Trading Account (${(solLamports / 1e9).toFixed(4)} SOL).`);
            }
            const availMusdc = Number(musdcBalRes?.value?.uiAmount ?? 0);
            if (availMusdc < hedgeAmountMusdc) {
              throw new Error(`Insufficient mUSDC (${availMusdc.toFixed(2)} available, ${hedgeAmountMusdc} required).`);
            }
          }

          const built = await buildOpenDriftPerpTx({
            connection,
            walletPubkey: tradingKp.publicKey,
            asset,
            side,
            notionalUsd,
            entryPriceUsd,
            collateralUsdc: Number(action.args.collateralUsdc || 0),
            orderType: action.args.orderType === "limit" ? "limit" : "market",
            limitPriceUsd: action.args.limitPriceUsd ? Number(action.args.limitPriceUsd) : undefined,
          });
          if ("version" in built.tx && typeof (built.tx as any).sign === "function") {
            (built.tx as any).sign([tradingKp]);
          } else {
            (built.tx as any).partialSign(tradingKp);
          }
          finalSig = await connection.sendRawTransaction(built.tx.serialize());
          await connection.confirmTransaction(finalSig, "confirmed");

          await recordOrderHistory(tradingKp.publicKey.toBase58(), {
            id: `tx-${finalSig.slice(0, 20)}`,
            asset,
            side,
            orderType: action.args.orderType === "limit" ? "Limit" : "Market",
            filledAmount: Number(built.baseAssetAmount) / 1e9,
            totalAmount: Number(built.baseAssetAmount) / 1e9,
            avgPrice: entryPriceUsd,
            limitPrice: null,
            reduceOnly: false,
            status: "Filled",
            txSignature: finalSig,
            timestamp: new Date().toLocaleTimeString(),
          });

          if (action.tool === "execute_cross_market_hedge" && hedgeAmountMusdc > 0 && pmMarketPubkey) {
            const marketPk = new PublicKey(pmMarketPubkey);
            const allMkts = await fetchAllPmAmmMarkets(pmClient);
            const found = allMkts.find((m) => m.publicKey.equals(marketPk));
            if (found) {
              const outcome = action.args.recommendedOutcome === "yes" ? "yes" : "no";
              const dir = outcome === "yes" ? "usdcToYes" : "usdcToNo";
              const rawIn = Math.round(hedgeAmountMusdc * 1_000_000);
              const q = quoteSwap(found.account, dir, rawIn);
              finalSig = await pmClient.send.swap(marketPk, dir, rawIn, Math.floor(q.out * 0.95));

              const policyBuilt = await buildRegisterHedgePolicyTx({
                connection,
                user: tradingKp.publicKey,
                pmMarket: marketPk,
                perpMarketIndex: built.marketIndex,
                isLong: side === "long",
                hedgeIsYes: outcome === "yes",
                entryPriceUsd,
                liquidationPriceUsd: Number(action.args.estimatedLiquidationPriceUsd || entryPriceUsd * 0.85),
                hedgeStakeRaw: BigInt(rawIn),
              }).catch(() => null);
              if (policyBuilt) {
                policyBuilt.tx.sign(tradingKp);
                const policySig = await connection.sendRawTransaction(policyBuilt.tx.serialize());
                await connection.confirmTransaction(policySig, "confirmed");
                policyRegistered = true;
              }
            }
          }
        }

        const explorerUrl = `https://explorer.solana.com/tx/${finalSig}?cluster=${clusterParam}`;
        const execReplyMsg: ChatMessage = {
          id: `exec-res-${Date.now()}`,
          sender: "treasol",
          text: `Executed **${action.summary}** on-chain${policyRegistered ? " (with `HedgePolicy` PDA)" : ""}.\n- Tx: \`${finalSig}\`\n- Explorer: ${explorerUrl}`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        };
        setMessages((prev) => [
          ...prev.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  pendingActions: m.pendingActions?.map((a) =>
                    a.id === action.id ? { ...a, status: "executed" as const, explorerUrl } : a
                  ),
                }
              : m
          ),
          execReplyMsg,
        ]);
        if (walletAddress) refreshAgentWallet(walletAddress);
        return;
      }

      const data = await callMcpTool(action.tool, action.args);
      if (!data.success) {
        throw new Error(data.error || "Order execution failed");
      }
      const replyText =
        typeof data.reply === "string" && data.reply.trim()
          ? data.reply
          : `Eksekusi **${action.summary}** selesai (${data.result?.mode || "live"}).${data.result?.txSignature ? `\n- Tx: \`${data.result.txSignature}\`` : ""}${data.result?.explorerUrl ? `\n- Explorer: ${data.result.explorerUrl}` : ""}`;
      const execReplyMsg: ChatMessage = {
        id: `exec-res-${Date.now()}`,
        sender: "treasol",
        text: replyText,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        toolCalls: [data],
        provenance: data.result?.provenance,
      };
      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === messageId
            ? {
              ...m,
              pendingActions: m.pendingActions?.map((a) =>
                a.id === action.id
                  ? { ...a, status: "executed" as const, explorerUrl: data.result?.explorerUrl }
                  : a
              ),
            }
            : m
        ),
        execReplyMsg,
      ]);
      if (walletAddress) refreshAgentWallet(walletAddress);
    } catch (err: any) {
      const errMsg = err?.message || "Order execution failed";
      const errReplyMsg: ChatMessage = {
        id: `exec-err-${Date.now()}`,
        sender: "treasol",
        text: `Eksekusi **${action.summary}** gagal: ${errMsg}`,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === messageId
            ? {
              ...m,
              pendingActions: m.pendingActions?.map((a) =>
                a.id === action.id ? { ...a, status: "failed" as const, error: errMsg } : a
              ),
            }
            : m
        ),
        errReplyMsg,
      ]);
    }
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
      const pmClient = PmAmmClient.fromProvider(
        new AnchorProvider(connection, tradingWallet, { commitment: "confirmed" }),
        new PublicKey(PM_AMM_PROGRAM_ID),
        new PublicKey(PM_AMM_MUSDC_MINT)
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
          action: formatStrategyActionLabel(action, "PERP LONG 50 USDC", false),
          venue: formatStrategyVenueLabel(action, "Raydium DEX"),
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
      };

      setMessages((prev) => [...prev, aiMsg]);

      if (attachedPreview && !isDraftStrategy && attachedPreview.cronStatus === "active" && data.strategy) {
        const autoAgent = mapStrategyToAgent(data.strategy, treasolAgents.length);
        setTreasolAgents((prev) => [autoAgent, ...prev]);
      }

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

  const buildAgentFromPreview = (stratPreview: StrategyPreview): AgentItem => {
    if (stratPreview.rawStrategy) {
      return mapStrategyToAgent(stratPreview.rawStrategy, treasolAgents.length);
    }
    return {
      id: stratPreview.id,
      title: "AI Custom Strategy",
      description: stratPreview.trigger,
      category: "treasol",
      theme: "amber",
      tokens: ["sol", "usdc"],
      paperBalance: 2500,
      returnUsd: 0,
      returnPercent: 0,
      thesis: stratPreview.exitTrigger
        ? `${stratPreview.action} | Exit: ${stratPreview.exitTrigger}`
        : stratPreview.action,
      strategyParams: {
        venue: stratPreview.venue,
        trigger: stratPreview.trigger,
        action: stratPreview.action,
        leverage: stratPreview.leverage,
        maxSlippage: stratPreview.slippage,
        budget: stratPreview.dailyBudget,
      },
      sparklineData: [2000, 2050, 2100, 2200, 2350, 2500],
    };
  };

  const handleOpenStrategyDrawer = (
    stratPreview: StrategyPreview,
    messageId: string,
    status: "pending" | "confirmed" | "cancelled" = "pending"
  ) => {
    const existing = treasolAgents.find((a) => a.id === stratPreview.id);
    const agentObj = existing || buildAgentFromPreview(stratPreview);
    setSelectedAgent(agentObj);
    fetchPaperTradesForStrategy(agentObj.id);
    fetchCronLogsForStrategy(agentObj.id);
    setDrawerState({
      agent: agentObj,
      messageId,
      draftStatus: status,
      strategyPreview: stratPreview,
    });
  };

  const handleConfirmStrategy = async (messageId: string, stratPreview: StrategyPreview) => {
    setLoading(true);
    try {
      let savedStrat = stratPreview.rawStrategy;
      if (savedStrat) {
        const json = await confirmStrategy({ strategy: savedStrat, activateCron: true });
        if (json?.success && json.strategy) {
          savedStrat = json.strategy;
        }
      }

      const confirmedAgent = savedStrat
        ? mapStrategyToAgent(savedStrat, treasolAgents.length)
        : buildAgentFromPreview(stratPreview);

      setTreasolAgents((prev) =>
        prev.some((a) => a.id === confirmedAgent.id) ? prev : [confirmedAgent, ...prev]
      );
      setCommunityAgents((prev) =>
        prev.some((a) => a.id === confirmedAgent.id) ? prev : [confirmedAgent, ...prev]
      );
      setSelectedAgent(confirmedAgent);
      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === messageId
            ? {
              ...m,
              strategyStatus: "confirmed" as const,
              strategy: m.strategy
                ? { ...m.strategy, cronStatus: "active" as const, rawStrategy: savedStrat }
                : undefined,
            }
            : m
        ),
        {
          id: `strat-confirm-${Date.now()}`,
          sender: "treasol",
          text: `Strategi **${confirmedAgent.title}** berhasil disimpan dan cronjob diaktifkan di **${confirmedAgent.strategyParams.venue}** (${confirmedAgent.strategyParams.trigger}).`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      setDrawerState((prev) =>
        prev && prev.messageId === messageId
          ? { ...prev, agent: confirmedAgent, draftStatus: "confirmed" }
          : prev
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCancelStrategy = (messageId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, strategyStatus: "cancelled" } : m))
    );
    setDrawerState((prev) => (prev && prev.messageId === messageId ? null : prev));
  };

  const handleDeployFromChat = async (stratPreview: StrategyPreview) => {
    let targetAgent = treasolAgents.find((a) => a.id === stratPreview.id);
    if (!targetAgent) {
      targetAgent = buildAgentFromPreview(stratPreview);
      setTreasolAgents((prev) => [targetAgent!, ...prev]);
    }
    setSelectedAgent(targetAgent);
    await handleStartAgent(targetAgent);
  };

  const handleSelectShortcut = (shortcut: PromptShortcut) => {
    setPrompt(shortcut.prompt);
    handleSendMessage(shortcut.prompt);
  };

  const handleParsePrompt = (p?: string) => {
    handleSendMessage(p || prompt);
  };

  const handleStartAgent = async (agent: AgentItem) => {
    if (isRunning) {
      setIsRunning(false);
      await stopStrategyCron(agent.id);
      await fetchCronLogsForStrategy(agent.id);
      return;
    }

    setIsRunning(true);

    try {
      const startBody = JSON.stringify({ walletAddress });
      await startStrategyCron(agent.id, 60);
      const tickData = await tickStrategyCron(agent.id, executionMode === "auto");
      if (tickData) {
        const log: CronTickLog | undefined = tickData.log;
        if (log && (log.status === "failed" || log.error)) {
          setIsRunning(false);
        } else if (log?.status === "executed" && walletAddress) {
          refreshAgentWallet(walletAddress);
        }
        if (tickData.strategy) {
          const updatedStrat = mapStrategyToAgent(tickData.strategy, 0);
          const mergeStrat = (prev: AgentItem[]) =>
            prev.map((a) => (a.id === agent.id ? { ...a, ...updatedStrat, theme: a.theme } : a));
          setTreasolAgents(mergeStrat);
          setCommunityAgents(mergeStrat);
          setDrawerState((prev) =>
            prev && prev.agent.id === agent.id
              ? { ...prev, agent: { ...prev.agent, ...updatedStrat, theme: prev.agent.theme } }
              : prev
          );
        }
        await Promise.all([
          fetchPaperTradesForStrategy(agent.id),
          fetchCronLogsForStrategy(agent.id),
        ]);
        return;
      }
    } catch {
      setIsRunning(false);
    }
  };

  const handleSelectAgent = (agent: AgentItem) => {
    setSelectedAgent(agent);
    fetchPaperTradesForStrategy(agent.id);
    fetchCronLogsForStrategy(agent.id);
    setDrawerState({ agent, draftStatus: "confirmed" });
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-surface text-ink">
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
              onDeployStrategy={handleDeployFromChat}
              onOpenStrategyDrawer={handleOpenStrategyDrawer}
              onConfirmStrategy={handleConfirmStrategy}
              onCancelStrategy={handleCancelStrategy}
              onApproveAction={handleApprovePendingAction}
              onCancelAction={handleCancelPendingAction}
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
              <main className="flex-1 min-w-0 min-h-0 overflow-y-auto bg-surface">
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
                  loadingAgents={loadingAgents}
                  treasolAgents={treasolAgents}
                  communityAgents={communityAgents}
                  selectedAgent={selectedAgent}
                  onSelectAgent={handleSelectAgent}
                  onBuildYourOwnClick={() => {
                    setPrompt("Build custom agent:");
                    handleParsePrompt("Build custom agent:");
                  }}
                />
              </main>
            </div>
          </Panel>
        </Group>

        {sidebarCollapsed && (
          <button
            type="button"
            onClick={() => {
              setSidebarCollapsed(false);
              leftSidebarPanelRef.current?.expand();
            }}
            title="Open AI Chat"
            aria-label="Open AI Chat"
            className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-full border border-[#50d2c1]/40 bg-slate-950/90 px-3.5 py-2 text-xs font-semibold text-[#50d2c1] shadow-lg backdrop-blur-md transition-colors hover:border-[#50d2c1] hover:bg-slate-900 cursor-pointer"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            <span>AI Chat</span>
          </button>
        )}

        <Drawer open={Boolean(drawerState)} onClose={() => setDrawerState(null)} side="right">
          {drawerState && (
            <AgentDetailPanel
              agent={drawerState.agent}
              onClose={() => setDrawerState(null)}
              onStartAgent={handleStartAgent}
              isRunning={isRunning}
              paperTrades={paperTrades}
              cronLogs={drawerCronLogs}
              draftStatus={drawerState.draftStatus}
              onConfirmDraft={
                drawerState.messageId && drawerState.strategyPreview
                  ? () => handleConfirmStrategy(drawerState.messageId!, drawerState.strategyPreview!)
                  : undefined
              }
              onCancelDraft={
                drawerState.messageId
                  ? () => handleCancelStrategy(drawerState.messageId!)
                  : undefined
              }
            />
          )}
        </Drawer>
      </div>
      <div className="flex">
        <RpcStatusBar />
      </div>
      <ToastViewport />
    </div>
  );
}
