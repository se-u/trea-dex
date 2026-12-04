import React from "react";
import { MetalFx } from "metal-fx";
import type { AgentWalletInfo } from "../../types";
import { AlertBanner, Button, Input, Modal, ModalHeader } from "../ui";
import { CheckIcon, ExternalLinkIcon, SendIcon, TokenBadge, WalletIcon } from "../ui/Icons";

export type WalletTransferAsset = "SOL" | "USDC" | "dUSDC" | "dRAY" | "USDP";

export interface WalletTransferResponse {
  success: boolean;
  asset: WalletTransferAsset;
  amount: number;
  destinationAddress: string;
  agentAddress: string;
  txSignature: string;
  explorerUrl: string;
  mint?: string;
  error?: string;
}

export interface WalletTransferAssetOption {
  symbol: WalletTransferAsset;
  badge: string;
  decimals: number;
}

interface WalletTransferModalProps {
  open: boolean;
  activeWallet: AgentWalletInfo | null;
  mainWalletAddress: string;
  transferAssets: WalletTransferAssetOption[];
  transferAsset: WalletTransferAsset;
  selectedAssetDecimals: number;
  selectedAssetAvail: number;
  getAvailableForAsset: (asset: WalletTransferAsset) => number;
  transferDest: string;
  setTransferDest: (val: string) => void;
  transferAmount: string;
  setTransferAmount: (val: string) => void;
  transferSendAll: boolean;
  setTransferSendAll: (val: boolean) => void;
  transferStep: "edit" | "confirm";
  setTransferStep: (step: "edit" | "confirm") => void;
  transferLoading: boolean;
  transferError: string | null;
  setTransferError: (err: string | null) => void;
  transferResult: WalletTransferResponse | null;
  isDestMainWallet: boolean;
  onClose: () => void;
  onReset: (defaultAsset?: WalletTransferAsset) => void;
  onSelectAsset: (asset: WalletTransferAsset) => void;
  onFillMyWallet: () => void;
  onMaxTransfer: () => void;
  onReviewTransfer: (e: React.FormEvent) => void;
  onConfirmTransfer: () => void;
}

export function WalletTransferModal({
  open,
  activeWallet,
  mainWalletAddress,
  transferAssets,
  transferAsset,
  selectedAssetDecimals,
  selectedAssetAvail,
  getAvailableForAsset,
  transferDest,
  setTransferDest,
  transferAmount,
  setTransferAmount,
  transferSendAll,
  setTransferSendAll,
  transferStep,
  setTransferStep,
  transferLoading,
  transferError,
  setTransferError,
  transferResult,
  isDestMainWallet,
  onClose,
  onReset,
  onSelectAsset,
  onFillMyWallet,
  onMaxTransfer,
  onReviewTransfer,
  onConfirmTransfer,
}: WalletTransferModalProps) {
  if (!activeWallet) return null;

  return (
    <Modal open={open} onClose={onClose} size="md" className="flex flex-col gap-4">
      <ModalHeader
        title="Send / Withdraw"
        subtitle={
          <span className="font-mono">
            From {activeWallet.label || "Agent Wallet"} ({activeWallet.agentAddress.slice(0, 6)}...
            {activeWallet.agentAddress.slice(-4)})
          </span>
        }
        icon={
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-mint/30 bg-mint/15 text-mint">
            <SendIcon size={15} />
          </span>
        }
        onClose={onClose}
        closeDisabled={transferLoading}
        closeLabel="Close Send / Withdraw modal"
      />

      {transferResult ? (
        <div className="flex flex-col gap-3 rounded-xl border border-mint/30 bg-card p-4">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-mint">
            <CheckIcon size={15} />
            <span>Transfer Confirmed on Devnet</span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Sent</span>
            <span className="font-mono text-ink">
              {transferResult.amount} {transferResult.asset}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>From</span>
            <span className="font-mono text-ink">
              {transferResult.agentAddress.slice(0, 6)}...{transferResult.agentAddress.slice(-4)}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>To</span>
            <span className="font-mono text-ink">
              {transferResult.destinationAddress.slice(0, 6)}...
              {transferResult.destinationAddress.slice(-4)}
              {transferResult.destinationAddress === mainWalletAddress ? " (My Wallet)" : ""}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Signature</span>
            <span className="font-mono text-ink">
              {transferResult.txSignature.slice(0, 10)}...{transferResult.txSignature.slice(-8)}
            </span>
          </div>
          <a
            href={transferResult.explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 self-start text-xs font-medium text-mint hover:underline"
          >
            <span>Explorer</span>
            <ExternalLinkIcon size={13} />
          </a>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => onReset(transferAsset)}>
              Send Another
            </Button>
            <MetalFx preset="silver" theme="dark" strength={0.9} borderRadius={8} className="inline-block">
              <Button variant="primary" size="sm" onClick={onClose}>
                Done
              </Button>
            </MetalFx>
          </div>
        </div>
      ) : (
        <form onSubmit={onReviewTransfer} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-ink">Asset</span>
              <span className="font-mono text-muted">
                Available: {selectedAssetAvail.toFixed(selectedAssetDecimals)} {transferAsset}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {transferAssets.map((item) => {
                const avail = getAvailableForAsset(item.symbol);
                const isActive = transferAsset === item.symbol;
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
                    disabled={transferLoading}
                  >
                    <span className="inline-flex items-center gap-2 font-medium">
                      <span className="h-4 w-4 overflow-hidden rounded-full">
                        <TokenBadge symbol={item.badge} />
                      </span>
                      <span>{item.symbol}</span>
                    </span>
                    <span className="font-mono text-[11px]">{avail.toFixed(item.decimals)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label htmlFor="transfer-dest-input" className="font-medium text-ink">
                Destination Address
              </label>
              <button
                type="button"
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-mint transition-colors hover:bg-hover disabled:opacity-50"
                onClick={onFillMyWallet}
                disabled={!mainWalletAddress || transferLoading}
                title={mainWalletAddress ? `Withdraw to ${mainWalletAddress}` : "Main wallet unavailable"}
              >
                <WalletIcon size={12} />
                <span>
                  My Wallet (
                  {mainWalletAddress
                    ? `${mainWalletAddress.slice(0, 4)}...${mainWalletAddress.slice(-4)}`
                    : "N/A"}
                  )
                </span>
              </button>
            </div>
            <Input
              id="transfer-dest-input"
              type="text"
              className="font-mono"
              placeholder="Paste Solana destination address"
              value={transferDest}
              disabled={transferLoading || transferStep === "confirm"}
              onChange={(e) => {
                setTransferDest(e.target.value);
                setTransferError(null);
              }}
            />
            {isDestMainWallet && (
              <span className="text-[11px] text-mint">
                Withdrawing directly to your connected main wallet.
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="transfer-amount-input" className="font-medium text-ink">
                Amount ({transferAsset})
              </label>
              {transferSendAll && (
                <span className="font-mono text-[11px] text-mint">Send All enabled</span>
              )}
            </div>
            <Input
              id="transfer-amount-input"
              type="number"
              min="0"
              step="any"
              className="font-mono text-[13px]"
              wrapperClassName="bg-card"
              placeholder="0.00"
              value={transferAmount}
              disabled={transferLoading || transferStep === "confirm"}
              onChange={(e) => {
                setTransferAmount(e.target.value);
                setTransferSendAll(false);
                setTransferError(null);
              }}
              suffix={
                <button
                  type="button"
                  className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                    transferSendAll
                      ? "border-mint/50 bg-mint/15 text-mint"
                      : "border-border bg-panel text-muted hover:text-ink"
                  }`}
                  onClick={onMaxTransfer}
                  disabled={transferLoading || transferStep === "confirm"}
                >
                  Max
                </button>
              }
            />
            {transferAsset === "SOL" && (
              <span className="text-[11px] text-muted">
                Max reserves 0.00001 SOL for transaction fee.
              </span>
            )}
          </div>

          <div
            className={`flex flex-col gap-2 rounded-xl border p-3.5 ${
              transferStep === "confirm" ? "border-mint/40 bg-mint/5" : "border-border bg-card"
            }`}
          >
            <div className="text-xs font-semibold text-ink">
              {transferStep === "confirm" ? "Confirm On-Chain Transfer" : "Transfer Preview"}
            </div>
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Sender</span>
              <span className="font-mono text-ink">
                Agent Wallet ({activeWallet.agentAddress.slice(0, 6)}...
                {activeWallet.agentAddress.slice(-4)})
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Recipient</span>
              <span className="font-mono text-ink">
                {transferDest.trim()
                  ? `${transferDest.trim().slice(0, 6)}...${transferDest.trim().slice(-4)}${
                      isDestMainWallet ? " (My Wallet)" : ""
                    }`
                  : "Not set"}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Amount</span>
              <span className="font-mono text-ink">
                {transferSendAll
                  ? `Max (~${transferAmount || "0"} ${transferAsset})`
                  : `${transferAmount || "0"} ${transferAsset}`}
              </span>
            </div>
          </div>

          {transferError && <AlertBanner variant="error">{transferError}</AlertBanner>}

          <div className="flex items-center justify-end gap-2 pt-1">
            {transferStep === "confirm" ? (
              <>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => setTransferStep("edit")}
                  disabled={transferLoading}
                >
                  Back
                </Button>
                <MetalFx preset="silver" theme="dark" strength={0.9} borderRadius={8} className="inline-block">
                  <Button
                    variant="primary"
                    size="md"
                    onClick={onConfirmTransfer}
                    disabled={transferLoading}
                  >
                    {transferLoading ? "Sending..." : "Confirm & Send"}
                  </Button>
                </MetalFx>
              </>
            ) : (
              <>
                <Button variant="secondary" size="md" onClick={onClose}>
                  Cancel
                </Button>
                <MetalFx preset="silver" theme="dark" strength={0.9} borderRadius={8} className="inline-block">
                  <Button type="submit" variant="primary" size="md">
                    Review Transfer
                  </Button>
                </MetalFx>
              </>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
}

WalletTransferModal.displayName = "WalletTransferModal";
