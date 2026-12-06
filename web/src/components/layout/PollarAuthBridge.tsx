import React, { Suspense, createContext, lazy, useCallback, useContext, useMemo, useState } from "react";
import type {
  AuthState,
  SendPaymentParams,
  SubmitOutcome,
  WalletInfo,
} from "@pollar/core";

export interface PollarAuthContextValue {
  pollarEnabled: boolean;
  isAuthenticated: boolean;
  verified: boolean;
  solanaAddress: string;
  provider: string | null;
  wallets: WalletInfo[];
  authStep: AuthState["step"] | "disabled";
  authError: string | null;
  loginWithGoogle: () => void;
  openEmailLogin: () => void;
  openLoginModal: () => void;
  logout: () => void;
  clearError: () => void;
  sendPayment: ((params: SendPaymentParams) => Promise<SubmitOutcome>) | null;
  openRampModal: (() => void) | null;
  openReceiveModal: (() => void) | null;
  openSendModal: (() => void) | null;
  sponsoredFeesEnabled: boolean;
}

const DISABLED_HINT =
  "Pollar social & email login requires VITE_POLLAR_PUBLISHABLE_KEY in web/.env. Connect a Solana wallet above for local dev.";

const DEFAULT_CONTEXT: PollarAuthContextValue = {
  pollarEnabled: false,
  isAuthenticated: false,
  verified: false,
  solanaAddress: "",
  provider: null,
  wallets: [],
  authStep: "disabled",
  authError: null,
  loginWithGoogle: () => {},
  openEmailLogin: () => {},
  openLoginModal: () => {},
  logout: () => {},
  clearError: () => {},
  sendPayment: null,
  openRampModal: null,
  openReceiveModal: null,
  openSendModal: null,
  sponsoredFeesEnabled: false,
};

export const PollarAuthContext = createContext<PollarAuthContextValue>(DEFAULT_CONTEXT);

const LazyPollarBridgeImpl = lazy(() => import("./PollarBridgeImpl"));

function getPollarPublishableKey(): string {
  return (import.meta.env.VITE_POLLAR_PUBLISHABLE_KEY || "").trim();
}

function DisabledPollarBridge({ children }: { children: React.ReactNode }) {
  const [hintError, setHintError] = useState<string | null>(null);

  const triggerHint = useCallback(() => {
    setHintError(DISABLED_HINT);
  }, []);

  const clearError = useCallback(() => {
    setHintError(null);
  }, []);

  const value = useMemo<PollarAuthContextValue>(
    () => ({
      ...DEFAULT_CONTEXT,
      authError: hintError,
      loginWithGoogle: triggerHint,
      openEmailLogin: triggerHint,
      openLoginModal: triggerHint,
      clearError,
    }),
    [hintError, triggerHint, clearError]
  );

  return <PollarAuthContext.Provider value={value}>{children}</PollarAuthContext.Provider>;
}

export function PollarAuthBridge({ children }: { children: React.ReactNode }) {
  const pollarKey = getPollarPublishableKey();

  if (!pollarKey) {
    return <DisabledPollarBridge>{children}</DisabledPollarBridge>;
  }

  return (
    <Suspense fallback={<PollarAuthContext.Provider value={DEFAULT_CONTEXT}>{children}</PollarAuthContext.Provider>}>
      <LazyPollarBridgeImpl apiKey={pollarKey}>{children}</LazyPollarBridgeImpl>
    </Suspense>
  );
}

export function usePollarAuth(): PollarAuthContextValue {
  return useContext(PollarAuthContext);
}
