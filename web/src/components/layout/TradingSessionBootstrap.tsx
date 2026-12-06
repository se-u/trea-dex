import { useEffect, useRef } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  buildOnChainTradingAccount,
  clearTradingKeypair,
  getTradingKeypair,
  restoreTradingSession,
  subscribeTradingSessionBroadcast,
} from "../../lib/tradingAccount";
import { useAppStore } from "../../store/useAppStore";
import { EstablishConnectionModal } from "./EstablishConnectionModal";

export function TradingSessionBootstrap() {
  const { connection } = useConnection();
  const { publicKey, connected } = useWallet();
  const establishModalOpen = useAppStore((s) => s.establishModalOpen);
  const setEstablishModalOpen = useAppStore((s) => s.setEstablishModalOpen);
  const bumpSessionVersion = useAppStore((s) => s.bumpSessionVersion);
  const setAgentWallet = useAppStore((s) => s.setAgentWallet);

  const activeAddress = connected && publicKey ? publicKey.toBase58() : "";
  const prevAddressRef = useRef<string>("");

  useEffect(() => {
    const prev = prevAddressRef.current;
    if (prev && prev !== activeAddress) {
      clearTradingKeypair(prev);
      setAgentWallet(null);
      bumpSessionVersion();
    }
    prevAddressRef.current = activeAddress;

    if (!activeAddress) return;

    let cancelled = false;
    void (async () => {
      const restored = await restoreTradingSession(activeAddress);
      if (cancelled) return;
      if (restored) {
        bumpSessionVersion();
        const acct = await buildOnChainTradingAccount(connection, activeAddress).catch(() => null);
        if (!cancelled && acct) {
          setAgentWallet(acct);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeAddress, connection, bumpSessionVersion, setAgentWallet]);

  useEffect(() => {
    const unsubscribe = subscribeTradingSessionBroadcast((event) => {
      if (event.type === "SESSION_LOCKED") {
        clearTradingKeypair(event.ownerAddress);
        if (!event.ownerAddress || event.ownerAddress === activeAddress) {
          setAgentWallet(null);
        }
        bumpSessionVersion();
      } else if (event.type === "SESSION_UNLOCKED" && event.ownerAddress === activeAddress) {
        void restoreTradingSession(activeAddress).then((kp) => {
          if (kp) bumpSessionVersion();
        });
      }
    });
    return unsubscribe;
  }, [activeAddress, bumpSessionVersion, setAgentWallet]);

  useEffect(() => {
    if (!activeAddress) return;
    const timer = window.setInterval(() => {
      const before = Boolean(getTradingKeypair(activeAddress));
      if (!before) {
        bumpSessionVersion();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [activeAddress, bumpSessionVersion]);

  return (
    <EstablishConnectionModal
      open={establishModalOpen}
      onClose={() => setEstablishModalOpen(false)}
    />
  );
}
