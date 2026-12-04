import { useState } from "react";
import { AlertBanner, Button, IconButton, Modal } from "../ui";
import { CloseIcon, TokenBadge } from "../ui/Icons";
import { isSurfpoolRpc } from "../../lib/tradingAccount";

export type DepositAsset = "USDT" | "USDC" | "mUSDC" | "SOL";

interface DepositModalProps {
  open: boolean;
  onClose: () => void;
  availableSol: number;
  availableUsdc: number;
  busy: boolean;
  airdropping: boolean;
  statusMsg?: string | null;
  onDeposit: (amount: number, asset: DepositAsset) => Promise<void> | void;
  onAirdropSol: () => Promise<void> | void;
}

export function DepositModal({
  open,
  onClose,
  availableSol,
  availableUsdc,
  busy,
  airdropping,
  statusMsg,
  onDeposit,
  onAirdropSol,
}: DepositModalProps) {
  const [asset, setAsset] = useState<DepositAsset>("USDT");
  const [amount, setAmount] = useState("100");
  const isSurfpool = isSurfpoolRpc();

  if (!open) return null;

  const maxBalance = asset === "SOL" ? availableSol : availableUsdc;
  const parsedAmount = Number(amount) || 0;
  const canSubmit = parsedAmount > 0 && !busy;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    try {
      await onDeposit(parsedAmount, asset);
      onClose();
    } catch {
      // Keep modal open so statusMsg / error alert remains visible
    }
  };

  return (
    <Modal open onClose={onClose} size="md" className="p-6 space-y-4">
      <div className="flex justify-end">
        <IconButton variant="ghost" size="sm" onClick={onClose} label="Close deposit dialog">
          <CloseIcon size={16} />
        </IconButton>
      </div>

        <div className="flex flex-col items-center text-center gap-2 -mt-2">
          <TokenBadge symbol={asset === "mUSDC" ? "usdc" : asset.toLowerCase()} size={36} />
          <h2 className="text-lg font-semibold text-ink">
            {isSurfpool ? `Fund ${asset} on Surfpool` : `Deposit ${asset} to Enable Trading`}
          </h2>
          <p className="text-xs text-muted">
            {isSurfpool
              ? "Instantly credits your deterministic Trading Account via Surfpool local RPC (no wallet popup)."
              : "Funds lock in your on-chain PDA vault to enable perp & outcome trading."}
          </p>
        </div>

        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs">
            <span className="text-muted">Asset</span>
            <select
              value={asset}
              onChange={(e) => {
                const next = e.target.value as DepositAsset;
                setAsset(next);
                setAmount(next === "SOL" ? "1" : "100");
              }}
              className="bg-transparent font-semibold text-ink outline-none cursor-pointer"
            >
              <option value="USDT" className="bg-panel text-ink">USDT (Perps Collateral)</option>
              <option value="mUSDC" className="bg-panel text-ink">mUSDC (pm-AMM Hedge)</option>
              <option value="USDC" className="bg-panel text-ink">USDC</option>
              <option value="SOL" className="bg-panel text-ink">SOL (Gas / Rent)</option>
            </select>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs">
            <span className="text-muted">Deposit Chain</span>
            <span className="font-semibold text-ink">
              {isSurfpool ? "Surfpool Local (Instant)" : "Solana Devnet"}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs">
            <span className="text-muted shrink-0">Amount</span>
            <input
              type="number"
              min="0.01"
              step="0.05"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full bg-transparent text-right font-mono text-ink outline-none"
              placeholder="0.00"
            />
            <button
              type="button"
              onClick={() => setAmount(maxBalance > 0 ? maxBalance.toFixed(4) : asset === "SOL" ? "1" : "100")}
              className="shrink-0 font-mono text-[11px] font-semibold text-mint hover:underline cursor-pointer"
            >
              MAX: {maxBalance.toFixed(2)}
            </button>
          </div>
        </div>

        {statusMsg && <AlertBanner variant="info">{statusMsg}</AlertBanner>}

        <div className="space-y-2 pt-1">
          <Button
            variant="primary"
            size="lg"
            disabled={!canSubmit}
            onClick={handleSubmit}
            className="w-full"
          >
            {busy ? "Confirming on-chain..." : "Deposit"}
          </Button>

          {availableSol < 0.05 && (
            <Button
              variant="secondary"
              size="md"
              disabled={airdropping}
              onClick={onAirdropSol}
              className="w-full text-mint"
            >
              {airdropping ? "Requesting 1 Devnet SOL..." : "Need Devnet SOL? Airdrop 1 SOL"}
            </Button>
          )}
        </div>
    </Modal>
  );
}
