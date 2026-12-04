import React, { useMemo } from "react";
import { BrowserRouter } from "react-router-dom";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { SOLANA_RPC_URL } from "../../config";
import { PollarAuthBridge } from "./PollarAuthBridge";

export function AppProviders({ children }: { children: React.ReactNode }) {
  const endpoint = useMemo(() => SOLANA_RPC_URL, []);

  return (
    <PollarAuthBridge>
      <ConnectionProvider endpoint={endpoint}>
        <WalletProvider
          wallets={[]}
          autoConnect
          onError={() => {
            try {
              localStorage.removeItem("walletName");
            } catch {
              // ignore storage errors
            }
          }}
        >
          <WalletModalProvider>
            <BrowserRouter>{children}</BrowserRouter>
          </WalletModalProvider>
        </WalletProvider>
      </ConnectionProvider>
    </PollarAuthBridge>
  );
}

AppProviders.displayName = "AppProviders";
