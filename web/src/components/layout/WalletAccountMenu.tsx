import React, { useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import type { PollarAuthContextValue } from "./PollarAuthBridge";
import { ActionButton } from "../ui";
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  GoogleIcon,
  LogOutIcon,
  MailIcon,
  ShieldIcon,
  SolanaMark,
  WalletIcon,
} from "../ui/Icons";
import { EstablishConnectionModal } from "./EstablishConnectionModal";
import { useAppStore } from "../../store/useAppStore";
import { SOLANA_RPC_URL } from "../../config";

interface WalletAccountMenuProps {
  pollarAuth?: PollarAuthContextValue;
  onOpenDeposit?: () => void;
  onNavigateWallet?: () => void;
}

function shortAddr(addr: string): string {
  if (!addr) return "";
  if (addr.length <= 10) return addr;
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}

export function WalletAccountMenu({
  pollarAuth,
  onOpenDeposit,
  onNavigateWallet,
}: WalletAccountMenuProps) {
  const { publicKey, connected: walletConnected, wallet, disconnect } = useWallet();
  const { setVisible } = useWalletModal();
  const { agentWallet, walletBalance } = useAppStore();

  const [menuOpen, setMenuOpen] = useState(false);
  const [establishOpen, setEstablishOpen] = useState(false);
  const [channelEstablished, setChannelEstablished] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const nativeAddress = publicKey ? publicKey.toBase58() : "";
  const isNative = Boolean(walletConnected && nativeAddress);
  const isPollar = Boolean(pollarAuth?.isAuthenticated);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onOutsideClick);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutsideClick);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const handleCopy = (key: string, value: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1200);
  };

  if (!isNative && !isPollar) {
    return (
      <ActionButton
        variant="warmGold"
        className="h-9 px-4"
        onClick={() => setVisible(true)}
      >
        <span className="inline-flex items-center justify-center">
          <WalletIcon size={14} />
        </span>
        <span>Connect Wallet</span>
      </ActionButton>
    );
  }

  const activeAddress = isNative ? nativeAddress : pollarAuth?.solanaAddress || "";
  const primaryLabel = activeAddress ? shortAddr(activeAddress) : "Pollar";

  return (
    <div className="relative" ref={wrapRef}>
      <ActionButton
        variant="warmGold"
        className={`h-9 px-3.5 ${menuOpen ? "brightness-110 ring-1 ring-[#c8a986]/50" : ""}`}
        onClick={() => setMenuOpen((prev) => !prev)}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        title={
          isNative
            ? `${wallet?.adapter?.name || "Solana Wallet"}: ${nativeAddress}`
            : `Pollar (${pollarAuth?.provider || "session"}): ${activeAddress}`
        }
      >
        <span className="inline-flex items-center justify-center shrink-0">
          {isNative ? (
            wallet?.adapter?.icon ? (
              <img
                src={wallet.adapter.icon}
                alt={wallet.adapter.name}
                className="w-4 h-4 rounded-sm object-contain"
              />
            ) : (
              <SolanaMark size={16} />
            )
          ) : pollarAuth?.provider === "google" ? (
            <GoogleIcon size={14} />
          ) : (
            <MailIcon size={14} />
          )}
        </span>
        <span className="font-mono text-ink">{primaryLabel}</span>
        <span className={`text-muted transition-transform ${menuOpen ? "rotate-180" : ""}`}>
          <ChevronDownIcon size={13} />
        </span>
      </ActionButton>

      {menuOpen && (
        <div
          className="absolute right-0 z-50 mt-2 w-[340px] select-none rounded-2xl border border-white/[0.08] bg-[#121212] text-sm text-[#e5e5e5] shadow-2xl"
          role="menu"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3.5">
            <span className="font-medium text-white">
              {isNative
                ? wallet?.adapter?.name || "Main"
                : `Pollar · ${pollarAuth?.provider || "Session"}`}
            </span>
            {activeAddress && (
              <button
                type="button"
                onClick={() => handleCopy("primary", activeAddress)}
                className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-xs font-medium text-white hover:opacity-80"
                title="Copy address"
              >
                <span>{copiedKey === "primary" ? "Copied" : shortAddr(activeAddress)}</span>
                {copiedKey === "primary" ? (
                  <CheckIcon size={13} />
                ) : (
                  <CopyIcon size={13} />
                )}
              </button>
            )}
          </div>

          {/* Balance & Action Buttons */}
          <div className="px-4 pt-3.5 pb-4">
            <p className="text-xs text-[#d4d4d4]">Perpetual Account</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tracking-tight text-white">
              {privacy
                ? "••••••"
                : `$${(
                    agentWallet?.splBalances?.usdc ??
                    walletBalance?.usdc ??
                    0
                  ).toFixed(2)}`}
            </p>

            <div className="mt-4 grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenDeposit?.();
                }}
                className="cursor-pointer rounded-full border border-[#f5dec2] bg-gradient-to-b from-[#f3dcc0] to-[#dfc19d] py-1.5 text-xs font-semibold text-[#181410] shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] transition hover:brightness-105"
              >
                Deposit
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onNavigateWallet?.();
                }}
                className="cursor-pointer rounded-full bg-[#242424] py-1.5 text-xs font-medium text-white transition hover:bg-[#2e2e2e]"
              >
                Withdraw
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setVisible(true);
                }}
                className="cursor-pointer rounded-full bg-[#242424] py-1.5 text-xs font-medium text-white transition hover:bg-[#2e2e2e]"
              >
                Switch
              </button>
            </div>

            {/* Account Privacy Row */}
            <div className="mt-4 flex items-center justify-between pt-1">
              <div className="flex items-center gap-2.5 text-xs text-[#d4d4d4]">
                <svg
                  className="h-4 w-4 text-[#a3a3a3]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="7" r="4" />
                  <path d="M9 7h6" />
                  <path d="M5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2" />
                </svg>
                <span>Account Privacy</span>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setPrivacy((p) => !p)}
                  aria-label="Toggle account privacy"
                  className={`relative h-5 w-9 cursor-pointer rounded-full border transition ${
                    privacy
                      ? "border-[#d8b892] bg-[#d8b892]/20"
                      : "border-white/20 bg-[#1a1a1a]"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all ${
                      privacy
                        ? "left-[18px] bg-[#ebd0ae]"
                        : "left-0.5 bg-[#5a5a5a]"
                    }`}
                  />
                </button>
                <span className="h-3.5 w-px bg-white/15" />
                <button
                  type="button"
                  onClick={() => setPrivacy(false)}
                  className="inline-flex cursor-pointer items-center gap-1 text-xs text-[#d4d4d4] hover:text-white"
                >
                  <span>Reveal</span>
                  <svg
                    className="h-3.5 w-3.5 text-[#7a7a7a]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          {/* Menu Links */}
          <div className="flex flex-col border-t border-white/[0.07] py-1.5">
            {activeAddress && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const cluster = SOLANA_RPC_URL.includes("devnet") ? "?cluster=devnet" : "";
                  window.open(
                    `https://explorer.solana.com/address/${activeAddress}${cluster}`,
                    "_blank",
                    "noopener,noreferrer"
                  );
                }}
                className="flex cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs transition hover:bg-white/[0.04]"
              >
                <div className="flex items-center gap-2.5 text-[#d4d4d4]">
                  <svg
                    className="h-4 w-4 text-[#a3a3a3]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
                  </svg>
                  <span>View on explorer</span>
                </div>
                <svg
                  className="h-3.5 w-3.5 text-[#7a7a7a]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
            )}

            {isNative && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setEstablishOpen(true);
                }}
                className="flex cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs transition hover:bg-white/[0.04]"
              >
                <div className="flex items-center gap-2.5 text-[#d4d4d4]">
                  <span className="text-[#a3a3a3]">
                    <ShieldIcon size={15} />
                  </span>
                  <span>Establish Connection</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-[#e6c79c]">
                    {channelEstablished ? "Active" : "Set up"}
                  </span>
                  <svg
                    className="h-3.5 w-3.5 text-[#7a7a7a]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </div>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onNavigateWallet?.();
              }}
              className="flex cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs transition hover:bg-white/[0.04]"
            >
              <div className="flex items-center gap-2.5 text-[#d4d4d4]">
                <span className="text-[#a3a3a3]">
                  <WalletIcon size={15} />
                </span>
                <span>Sub-account Management</span>
              </div>
              <svg
                className="h-3.5 w-3.5 text-[#7a7a7a]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>

            {isNative && isPollar && pollarAuth && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  pollarAuth.logout();
                }}
                className="flex cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs text-[#ed7088] transition hover:bg-white/[0.04]"
              >
                <div className="flex items-center gap-2.5">
                  <LogOutIcon size={15} />
                  <span>Disconnect Pollar</span>
                </div>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                if (isNative) {
                  void disconnect();
                } else if (pollarAuth) {
                  pollarAuth.logout();
                }
              }}
              className="flex cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs text-[#ed7088] transition hover:bg-white/[0.04]"
            >
              <div className="flex items-center gap-2.5">
                <LogOutIcon size={15} />
                <span>Disconnect</span>
              </div>
            </button>
          </div>
        </div>
      )}
      <EstablishConnectionModal
        open={establishOpen}
        onClose={() => setEstablishOpen(false)}
        onEstablished={() => setChannelEstablished(true)}
      />
    </div>
  );
}
