import React from "react";
import { Button } from "./Button";

interface ConnectWalletPromptProps {
  message?: string;
  className?: string;
  onConnectWallet?: () => void;
}

export function ConnectWalletPrompt({
  message = "Please connect a wallet first",
  className = "min-h-[220px] py-8",
  onConnectWallet,
}: ConnectWalletPromptProps) {
  return (
    <div className={`flex flex-col items-center justify-center text-ink ${className}`}>
      <div className="relative flex items-center justify-center">
        <div className="absolute h-28 w-28 rounded-full bg-white/[0.03] blur-xl" />
        <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-border bg-card shadow-inner">
          <svg
            className="h-10 w-10 text-muted/40"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
            <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
          </svg>
        </div>
        <div className="absolute -bottom-2 -right-2 flex h-11 w-11 items-center justify-center rounded-full bg-panel">
          <svg
            className="h-9 w-9 text-gold"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="10.5" cy="10.5" r="6" />
            <path d="m20 20-5-5" />
          </svg>
        </div>
      </div>
      <p className="mt-6 text-center text-base font-normal tracking-tight text-ink">
        {message}
      </p>
      {onConnectWallet && (
        <Button variant="primary" size="md" onClick={onConnectWallet} className="mt-3">
          Connect Wallet
        </Button>
      )}
    </div>
  );
}
