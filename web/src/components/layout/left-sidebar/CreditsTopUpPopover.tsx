import { useEffect, useState, RefObject } from "react";
import { MetalFx } from "metal-fx";
import { AlertBanner, ChipGroup, IconButton, Input } from "../../ui";
import { BoltIcon, CloseIcon, WalletIcon, SolanaMark } from "../../ui/Icons";
import { AiCreditBalance, CreditPurchaseRecord, SplBalances } from "../../../types";

interface CreditsTopUpPopoverProps {
  open: boolean;
  onClose: () => void;
  containerRef: RefObject<HTMLDivElement | null>;
  creditBalance: AiCreditBalance | null;
  agentSolBalance: number;
  agentSplBalances: SplBalances | null;
  canUseMainWallet: boolean;
  onPurchaseCredits?: (
    credits: number,
    paymentSource: "agent_wallet" | "main_wallet",
    paymentAsset?: "SOL" | "USDC" | "dUSDC"
  ) => Promise<{ purchase: CreditPurchaseRecord; credits: AiCreditBalance }>;
}

export function CreditsTopUpPopover({
  open,
  onClose,
  containerRef,
  creditBalance,
  agentSolBalance,
  agentSplBalances,
  canUseMainWallet,
  onPurchaseCredits,
}: CreditsTopUpPopoverProps) {
  const [creditAmountInput, setCreditAmountInput] = useState<string>("50");
  const [creditSource, setCreditSource] = useState<"agent_wallet" | "main_wallet">("agent_wallet");
  const [creditAsset, setCreditAsset] = useState<"SOL" | "USDC" | "dUSDC">("SOL");
  const [creditPayLoading, setCreditPayLoading] = useState(false);
  const [creditPayError, setCreditPayError] = useState<string | null>(null);
  const [creditPaySuccess, setCreditPaySuccess] = useState<CreditPurchaseRecord | null>(null);

  const parsedCreditAmount = Math.max(0, Math.round(Number(creditAmountInput) || 0));
  const estimatedCreditSol = Number((parsedCreditAmount * 0.0002).toFixed(4));
  const estimatedCreditUsd = Number((parsedCreditAmount * 0.02).toFixed(2));

  useEffect(() => {
    if (open) {
      setCreditPayError(null);
      setCreditPaySuccess(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node) && !creditPayLoading) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !creditPayLoading) {
        onClose();
      }
    };
    document.addEventListener("mousedown", onOutsideClick);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutsideClick);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, creditPayLoading, containerRef, onClose]);

  if (!open) return null;

  return (
    <div
      className="absolute bottom-full left-3 right-3 mb-2 z-40 rounded-xl bg-panel border border-border shadow-2xl p-3.5 space-y-3"
      role="dialog"
      aria-label="Top up AI Credits"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-mint/15 text-mint">
            <BoltIcon size={14} />
          </span>
          <h3 className="text-xs font-semibold text-ink">AI Credits</h3>
        </div>
        <IconButton
          variant="bordered"
          size="sm"
          onClick={() => !creditPayLoading && onClose()}
          label="Close AI Credits popover"
        >
          <CloseIcon size={14} />
        </IconButton>
      </div>

      <div className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-card border border-border text-xs">
        <span className="text-muted">Balance</span>
        <span className="font-mono font-semibold text-mint">{creditBalance?.credits ?? 0} cr</span>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="credits-topup-input" className="text-muted font-medium">
            Amount
          </label>
          <span className="text-muted font-mono">
            {creditAsset === "SOL"
              ? `= ${estimatedCreditSol} SOL`
              : `= $${estimatedCreditUsd.toFixed(2)} ${creditAsset}`}
          </span>
        </div>
        <Input
          id="credits-topup-input"
          type="number"
          min={10}
          max={50000}
          step={10}
          className="font-mono"
          wrapperClassName="px-2.5 py-1.5 rounded-lg"
          placeholder="50"
          value={creditAmountInput}
          disabled={creditPayLoading}
          onChange={(e) => {
            setCreditAmountInput(e.target.value);
            setCreditPayError(null);
          }}
          suffix={<span className="text-[11px] text-muted font-mono">credits</span>}
        />
        <ChipGroup
          className="grid grid-cols-4 gap-1.5"
          options={[50, 200, 500, 1000].map((preset) => ({
            value: preset,
            label: `+${preset}`,
            disabled: creditPayLoading,
          }))}
          value={parsedCreditAmount}
          onChange={(preset) => {
            setCreditAmountInput(String(preset));
            setCreditPayError(null);
          }}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted font-medium">Pay with</span>
          <span className="text-muted font-mono">
            {creditAsset === "SOL"
              ? `${agentSolBalance.toFixed(4)} SOL`
              : creditAsset === "USDC"
                ? `${(agentSplBalances?.usdc ?? 0).toFixed(2)} USDC`
                : `${(agentSplBalances?.dUSDC ?? 0).toFixed(2)} dUSDC`}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Payment asset">
          {(["SOL", "dUSDC", "USDC"] as const).map((asset) => (
            <button
              key={asset}
              type="button"
              className={`py-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                creditAsset === asset
                  ? "bg-hover border-mint/60 text-mint font-semibold"
                  : "bg-card border-border text-muted hover:text-ink hover:bg-hover"
              }`}
              onClick={() => {
                setCreditAsset(asset);
                setCreditPayError(null);
              }}
              disabled={creditPayLoading}
            >
              {asset}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
              creditSource === "agent_wallet"
                ? "bg-hover border-mint/60 text-ink font-medium"
                : "bg-card border-border text-muted hover:text-ink hover:bg-hover"
            }`}
            onClick={() => {
              setCreditSource("agent_wallet");
              setCreditPayError(null);
            }}
            disabled={creditPayLoading}
          >
            <WalletIcon size={13} />
            <span>Agent Wallet</span>
          </button>
          <button
            type="button"
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer disabled:opacity-40 ${
              creditSource === "main_wallet"
                ? "bg-hover border-mint/60 text-ink font-medium"
                : "bg-card border-border text-muted hover:text-ink hover:bg-hover"
            }`}
            onClick={() => {
              setCreditSource("main_wallet");
              setCreditPayError(null);
            }}
            disabled={creditPayLoading || !canUseMainWallet}
          >
            <SolanaMark size={13} />
            <span>Main Wallet</span>
          </button>
        </div>
      </div>

      {creditPayError && (
        <AlertBanner variant="error" className="rounded-lg px-2.5 py-1.5">
          {creditPayError}
        </AlertBanner>
      )}

      {creditPaySuccess && (
        <AlertBanner variant="success" className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5">
          <span className="font-mono">
            +{creditPaySuccess.credits} cr (
            {creditPaySuccess.paymentAsset &&
            creditPaySuccess.paymentAsset !== "SOL" &&
            creditPaySuccess.amountToken != null
              ? `${creditPaySuccess.amountToken} ${creditPaySuccess.paymentAsset}`
              : `${creditPaySuccess.amountSol} SOL`}
            )
          </span>
          <a
            href={creditPaySuccess.explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="text-mint hover:underline font-mono text-[11px]"
          >
            Explorer ↗
          </a>
        </AlertBanner>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          className="px-3 py-1.5 rounded-lg text-xs font-medium border border-border bg-card text-ink hover:bg-hover transition-colors cursor-pointer"
          onClick={onClose}
          disabled={creditPayLoading}
        >
          Close
        </button>
        <MetalFx preset="chromatic" theme="dark" strength={0.9} borderRadius={8} className="inline-flex">
          <button
            type="button"
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-mint text-surface hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
            disabled={creditPayLoading || !onPurchaseCredits || parsedCreditAmount < 10}
            onClick={async () => {
              if (!onPurchaseCredits) return;
              if (parsedCreditAmount < 10) {
                setCreditPayError(
                  creditAsset === "SOL"
                    ? "Minimum 10 credits (0.002 SOL)."
                    : `Minimum 10 credits ($0.20 ${creditAsset}).`
                );
                return;
              }
              setCreditPayLoading(true);
              setCreditPayError(null);
              setCreditPaySuccess(null);
              try {
                const res = await onPurchaseCredits(parsedCreditAmount, creditSource, creditAsset);
                setCreditPaySuccess(res.purchase);
              } catch (err: any) {
                setCreditPayError(err?.message || "Payment failed");
              } finally {
                setCreditPayLoading(false);
              }
            }}
          >
            {creditPayLoading
              ? "Sending..."
              : creditAsset === "SOL"
                ? `Pay ${estimatedCreditSol} SOL`
                : `Pay $${estimatedCreditUsd.toFixed(2)} ${creditAsset}`}
          </button>
        </MetalFx>
      </div>
    </div>
  );
}
