import React from "react";
import { MetalFx } from "metal-fx";
import type { AgentWalletInfo } from "../../types";
import { AlertBanner, Button, ChipGroup, Input, Modal, ModalHeader } from "../ui";
import {
  ArrowRightIcon,
  CheckIcon,
  DepositIcon,
  ExternalLinkIcon,
  InfoIcon,
  TokenBadge,
} from "../ui/Icons";
import type { WalletTransferAsset } from "./WalletTransferModal";

export interface PollarDepositResult {
  status: "success" | "pending";
  asset: WalletTransferAsset;
  humanAmount: string;
  atomicAmount: string;
  destination: string;
  hash: string;
  explorerUrl: string;
}

export interface PollarDepositAssetOption {
  symbol: WalletTransferAsset;
  badge: string;
  tokenDecimals: number;
  presets: string[];
}

interface PollarDepositModalProps {
  open: boolean;
  activeWallet: AgentWalletInfo | null;
  pollarAddress: string;
  canSendPayment: boolean;
  depositAssets: PollarDepositAssetOption[];
  depositAsset: WalletTransferAsset;
  selectedDepositTokenDecimals: number;
  selectedDepositPresets: string[];
  selectedDepositMint?: string;
  resolveMintForDepositAsset: (asset: WalletTransferAsset) => string | undefined;
  depositAmount: string;
  setDepositAmount: (val: string) => void;
  depositBaseUnitsPreview: { atomic: string } | { error: string };
  depositLoading: boolean;
  depositError: string | null;
  setDepositError: (err: string | null) => void;
  depositResult: PollarDepositResult | null;
  onClose: () => void;
  onReset: (defaultAsset?: WalletTransferAsset) => void;
  onSelectAsset: (asset: WalletTransferAsset) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function PollarDepositModal({
  open,
  activeWallet,
  pollarAddress,
  canSendPayment,
  depositAssets,
  depositAsset,
  selectedDepositTokenDecimals,
  selectedDepositPresets,
  selectedDepositMint,
  resolveMintForDepositAsset,
  depositAmount,
  setDepositAmount,
  depositBaseUnitsPreview,
  depositLoading,
  depositError,
  setDepositError,
  depositResult,
  onClose,
  onReset,
  onSelectAsset,
  onSubmit,
}: PollarDepositModalProps) {
  if (!activeWallet) return null;

  return (
    <Modal open={open} onClose={onClose} size="md" className="flex flex-col gap-4">
      <ModalHeader
        title="Deposit via Pollar"
        subtitle={
          <span className="inline-flex items-center gap-1 font-mono">
            <span>
              {pollarAddress.slice(0, 6)}...{pollarAddress.slice(-4)}
            </span>
            <ArrowRightIcon size={11} />
            <span>
              {activeWallet.label || "Agent Wallet"} ({activeWallet.agentAddress.slice(0, 6)}...
              {activeWallet.agentAddress.slice(-4)})
            </span>
          </span>
        }
        icon={
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-mint/30 bg-mint/15 text-mint">
            <DepositIcon size={15} />
          </span>
        }
        onClose={onClose}
        closeDisabled={depositLoading}
        closeLabel="Close Deposit via Pollar modal"
      />

      {depositResult ? (
        <div className="flex flex-col gap-3 rounded-xl border border-mint/30 bg-card p-4">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-mint">
            <CheckIcon size={15} />
            <span>
              {depositResult.status === "success"
                ? "Pollar Deposit Confirmed on Devnet"
                : "Pollar Deposit Submitted (Pending Confirmation)"}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Deposited</span>
            <span className="font-mono text-ink">
              {depositResult.humanAmount} {depositResult.asset}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Atomic Base Units</span>
            <span className="font-mono text-ink">{depositResult.atomicAmount}</span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Destination Agent Wallet</span>
            <span className="font-mono text-ink">
              {depositResult.destination.slice(0, 6)}...{depositResult.destination.slice(-4)}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Tx Signature</span>
            <span className="font-mono text-ink">
              {depositResult.hash.slice(0, 10)}...{depositResult.hash.slice(-8)}
            </span>
          </div>
          <a
            href={depositResult.explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 self-start text-xs font-medium text-mint hover:underline"
          >
            <span>View on Solana Explorer</span>
            <ExternalLinkIcon size={13} />
          </a>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => onReset(depositAsset)}>
              Deposit Another
            </Button>
            <MetalFx preset="silver" theme="dark" strength={0.9} borderRadius={8} className="inline-block">
              <Button variant="primary" size="sm" onClick={onClose}>
                Done
              </Button>
            </MetalFx>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-ink">Select Devnet Asset</span>
              <span className="font-mono text-muted">
                10^{selectedDepositTokenDecimals} base units
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {depositAssets.map((item) => {
                const isActive = depositAsset === item.symbol;
                const mintAddr = resolveMintForDepositAsset(item.symbol);
                return (
                  <button
                    key={item.symbol}
                    type="button"
                    className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-xs transition-colors disabled:opacity-50 ${
                      isActive
                        ? "border-mint/60 bg-mint/10 text-ink"
                        : "border-border bg-card text-muted hover:bg-hover hover:text-ink"
                    }`}
                    onClick={() => onSelectAsset(item.symbol)}
                    disabled={depositLoading}
                  >
                    <span className="inline-flex items-center gap-2 font-medium">
                      <span className="h-4 w-4 overflow-hidden rounded-full">
                        <TokenBadge symbol={item.badge} />
                      </span>
                      <span>{item.symbol}</span>
                    </span>
                    <span className="font-mono text-[11px]">
                      {mintAddr ? `${mintAddr.slice(0, 4)}...${mintAddr.slice(-4)}` : "Native"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="pollar-deposit-amount" className="font-medium text-ink">
                Amount ({depositAsset})
              </label>
              <span className="font-mono text-[11px] text-muted">
                {"atomic" in depositBaseUnitsPreview
                  ? `${Number(depositBaseUnitsPreview.atomic).toLocaleString("en-US")} base units`
                  : "Enter positive amount"}
              </span>
            </div>
            <Input
              id="pollar-deposit-amount"
              type="text"
              inputMode="decimal"
              className="font-mono text-[13px]"
              placeholder={
                depositAsset === "USDC" || depositAsset === "dUSDC"
                  ? "10"
                  : depositAsset === "dRAY"
                    ? "5"
                    : "0.5"
              }
              value={depositAmount}
              disabled={depositLoading}
              onChange={(e) => {
                setDepositAmount(e.target.value);
                setDepositError(null);
              }}
            />
            <ChipGroup
              size="md"
              className="pt-0.5"
              options={selectedDepositPresets.map((preset) => ({
                value: preset,
                label: `${preset} ${depositAsset}`,
                disabled: depositLoading,
              }))}
              value={depositAmount.trim()}
              onChange={(preset) => {
                setDepositAmount(preset);
                setDepositError(null);
              }}
            />
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3.5">
            <div className="text-xs font-semibold text-ink">Pollar Transfer Details</div>
            <div className="flex items-center justify-between text-xs text-muted">
              <span>From Pollar</span>
              <span className="font-mono text-ink">
                {pollarAddress.slice(0, 6)}...{pollarAddress.slice(-4)}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-muted">
              <span>To Agent Wallet</span>
              <span className="font-mono text-ink">
                {activeWallet.agentAddress.slice(0, 6)}...{activeWallet.agentAddress.slice(-4)}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Mint</span>
              <span className="font-mono text-ink">
                {selectedDepositMint
                  ? `${selectedDepositMint.slice(0, 6)}...${selectedDepositMint.slice(-6)}`
                  : "Native SOL"}
              </span>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-border bg-card/70 p-3 text-[11px] leading-relaxed text-muted">
            <InfoIcon size={14} />
            <span>
              When transfer sponsorship is enabled in Pollar Dashboard, the Solana GAS wallet sponsors
              SPL transfer fees so you can deposit {depositAsset} without holding SOL first.
            </span>
          </div>

          {depositError && <AlertBanner variant="error">{depositError}</AlertBanner>}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button variant="secondary" size="md" onClick={onClose} disabled={depositLoading}>
              Cancel
            </Button>
            <MetalFx preset="silver" theme="dark" strength={0.9} borderRadius={8} className="inline-block">
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={depositLoading || !canSendPayment}
              >
                {depositLoading ? "Depositing..." : `Deposit ${depositAmount || "0"} ${depositAsset}`}
              </Button>
            </MetalFx>
          </div>
        </form>
      )}
    </Modal>
  );
}

PollarDepositModal.displayName = "PollarDepositModal";
