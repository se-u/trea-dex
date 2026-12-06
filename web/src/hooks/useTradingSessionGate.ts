import { useCallback, useMemo } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import type { Keypair } from "@solana/web3.js";
import { getTradingKeypair, getTradingSessionMeta, lockTradingSession, touchTradingSession } from "../lib/tradingAccount";
import { useAppStore } from "../store/useAppStore";

export type TradingGateState = "disconnected" | "locked" | "unlocked";

export interface TradingSessionGate {
  gateState: TradingGateState;
  isConnected: boolean;
  isUnlocked: boolean;
  ownerAddress: string;
  tradingKeypair: Keypair | null;
  expiresAt: number | null;
  openConnectWallet: () => void;
  openEstablishModal: () => void;
  lockSession: () => Promise<void>;
  touchSession: () => void;
}

export function useTradingSessionGate(): TradingSessionGate {
  const { publicKey, connected } = useWallet();
  const { setVisible } = useWalletModal();
  const sessionVersion = useAppStore((s) => s.sessionVersion);
  const bumpSessionVersion = useAppStore((s) => s.bumpSessionVersion);
  const setEstablishModalOpen = useAppStore((s) => s.setEstablishModalOpen);
  const storeWalletAddress = useAppStore((s) => s.walletAddress);

  const ownerAddress = publicKey?.toBase58() || storeWalletAddress || "";
  const isConnected = Boolean((connected && publicKey) || storeWalletAddress);

  const tradingKeypair = useMemo(() => {
    void sessionVersion;
    if (!ownerAddress) return null;
    return getTradingKeypair(ownerAddress);
  }, [ownerAddress, sessionVersion]);

  const meta = useMemo(() => {
    void sessionVersion;
    if (!ownerAddress) return null;
    return getTradingSessionMeta(ownerAddress);
  }, [ownerAddress, sessionVersion]);

  const gateState: TradingGateState = !isConnected
    ? "disconnected"
    : tradingKeypair
      ? "unlocked"
      : "locked";

  const openConnectWallet = useCallback(() => {
    setVisible(true);
  }, [setVisible]);

  const openEstablishModal = useCallback(() => {
    if (!isConnected) {
      setVisible(true);
      return;
    }
    setEstablishModalOpen(true);
  }, [isConnected, setEstablishModalOpen, setVisible]);

  const lockSession = useCallback(async () => {
    await lockTradingSession(ownerAddress || undefined, true);
    bumpSessionVersion();
  }, [ownerAddress, bumpSessionVersion]);

  const touchSession = useCallback(() => {
    if (ownerAddress) {
      touchTradingSession(ownerAddress);
    }
  }, [ownerAddress]);

  return {
    gateState,
    isConnected,
    isUnlocked: gateState === "unlocked",
    ownerAddress,
    tradingKeypair,
    expiresAt: meta?.expiresAt ?? null,
    openConnectWallet,
    openEstablishModal,
    lockSession,
    touchSession,
  };
}
