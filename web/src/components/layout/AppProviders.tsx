import React, { useMemo } from "react";
import { BrowserRouter } from "react-router-dom";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { QueryClientProvider } from "@tanstack/react-query";
import { SOLANA_RPC_URL } from "../../config";
import { queryClient } from "../../lib/queryClient";
import { PollarAuthBridge } from "./PollarAuthBridge";
import { TradingSessionBootstrap } from "./TradingSessionBootstrap";

export function AppProviders({ children }: { children: React.ReactNode }) {
  const endpoint = useMemo(() => SOLANA_RPC_URL, []);

  return (
    <QueryClientProvider client={queryClient}>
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
              <TradingSessionBootstrap />
              <BrowserRouter>{children}</BrowserRouter>
            </WalletModalProvider>
          </WalletProvider>
        </ConnectionProvider>
      </PollarAuthBridge>
    </QueryClientProvider>
  );
}

AppProviders.displayName = "AppProviders";
