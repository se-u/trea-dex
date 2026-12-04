import React from "react";
import { MetalFx } from "metal-fx";
import type { ExecutionMode, OnChainPermitInfo } from "../../types";
import { AlertBanner, Badge, Button, ChipGroup, Input } from "../ui";
import { InfoIcon, ShieldIcon, WalletIcon } from "../ui/Icons";
import { DAILY_LIMIT_PRESETS, SLIPPAGE_PCT_PRESETS } from "./wallet.utils";

interface WalletSecurityTabProps {
  permitActive: boolean;
  onChainPermit?: OnChainPermitInfo | null;
  isPollarOnlySession: boolean;
  dailyLimitInput: string;
  setDailyLimitInput: (val: string) => void;
  slippagePctInput: string;
  setSlippagePctInput: (val: string) => void;
  executionMode: ExecutionMode;
  onChangeExecutionMode: (mode: ExecutionMode) => void;
  securitySaving?: boolean;
  securityNotice: { kind: "ok" | "err"; text: string } | null;
  onConnectExternalWallet: () => void;
  onSaveSecurity: (e: React.FormEvent) => void;
  onDisableSecurity: () => void;
}

export function WalletSecurityTab({
  permitActive,
  onChainPermit,
  isPollarOnlySession,
  dailyLimitInput,
  setDailyLimitInput,
  slippagePctInput,
  setSlippagePctInput,
  executionMode,
  onChangeExecutionMode,
  securitySaving,
  securityNotice,
  onConnectExternalWallet,
  onSaveSecurity,
  onDisableSecurity,
}: WalletSecurityTabProps) {
  return (
    <form data-section="wallet-security" className="flex flex-col gap-5 p-5" onSubmit={onSaveSecurity}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-ink">
            <ShieldIcon size={15} />
            <span className="text-[15px] font-semibold">Trading Security Settings</span>
            <Badge variant={permitActive ? "mint" : "neutral"}>
              {permitActive ? "Protected" : "Off"}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-muted">
            Set maximum daily spending and slippage tolerance enforced on every agent trade and cron execution.
          </p>
        </div>
        {onChainPermit?.pdaAddress && (
          <a
            href={onChainPermit.explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-border bg-card px-2.5 py-1 font-mono text-[11px] text-mint transition-colors hover:border-mint/40"
          >
            PDA {onChainPermit.pdaAddress.slice(0, 6)}...{onChainPermit.pdaAddress.slice(-4)} ↗
          </a>
        )}
      </div>

      {isPollarOnlySession && (
        <AlertBanner variant="success" className="flex flex-col gap-2 p-4 text-ink">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
              <InfoIcon size={14} />
              <span>Pollar Session · Backend-Enforced Guardrails</span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="gap-1.5 px-2.5 py-1 font-medium"
              onClick={onConnectExternalWallet}
            >
              <WalletIcon size={12} />
              <span>Connect External Wallet</span>
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-muted">
            Daily Spend Limit, Max Slippage, and Ask / Auto execution rules are enforced by backend{" "}
            <code>PermitService</code> and your managed Agent Wallet. Owner-signed on-chain Anchor{" "}
            <code>create_permit</code> / <code>revoke_permit</code> transactions require connecting an external
            Solana wallet (Phantom, Solflare, or Backpack) via <strong>WalletMultiButton</strong>, because Pollar
            Solana SDK exposes <code>sendPayment</code> only and does not sign raw Anchor instructions.
          </p>
        </AlertBanner>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="sec-daily-limit" className="text-[13px] font-medium text-ink">
              Daily Spend Limit
            </label>
            <span className="font-mono text-[11px] text-muted">
              Used today: ${(onChainPermit?.spentTodayUsd ?? 0).toFixed(2)} / $
              {(Number(dailyLimitInput) || 0).toFixed(0)}
            </span>
          </div>
          <Input
            id="sec-daily-limit"
            type="number"
            min={1}
            max={100000}
            step="1"
            className="font-mono text-[14px]"
            prefix={<span className="font-mono text-[13px] text-muted">$</span>}
            suffix={<span className="font-mono text-[11px] text-muted">USD / day</span>}
            value={dailyLimitInput}
            onChange={(e) => setDailyLimitInput(e.target.value)}
          />
          <ChipGroup
            size="md"
            options={DAILY_LIMIT_PRESETS.map((preset) => ({
              value: preset,
              label: `$${preset.toLocaleString("en-US")}`,
            }))}
            value={Number(dailyLimitInput)}
            onChange={(preset) => setDailyLimitInput(String(preset))}
          />
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="sec-max-slippage" className="text-[13px] font-medium text-ink">
              Max Slippage
            </label>
            <span className="font-mono text-[11px] text-muted">
              {Math.round((Number(slippagePctInput) || 0) * 100)} bps · 0.05% – 5.00%
            </span>
          </div>
          <Input
            id="sec-max-slippage"
            type="number"
            min={0.05}
            max={5}
            step="0.05"
            className="font-mono text-[14px]"
            suffix={<span className="font-mono text-[11px] text-muted">%</span>}
            value={slippagePctInput}
            onChange={(e) => setSlippagePctInput(e.target.value)}
          />
          <ChipGroup
            size="md"
            options={SLIPPAGE_PCT_PRESETS.map((preset) => ({
              value: Number(preset.toFixed(2)),
              label: `${preset.toFixed(2)}%`,
            }))}
            value={Number((Number(slippagePctInput) || 0).toFixed(2))}
            onChange={(preset) => setSlippagePctInput(Number(preset).toFixed(2))}
          />
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-medium text-ink">Agent Execution Permission</span>
          <span className="font-mono text-[11px] text-muted">
            {executionMode === "ask"
              ? "Requires Approve button click"
              : "Executes automatically within limits"}
          </span>
        </div>
        <ChipGroup
          size="md"
          options={[
            { value: "ask" as ExecutionMode, label: "Ask (Confirm every trade)" },
            { value: "auto" as ExecutionMode, label: "Auto (Instant within daily limits)" },
          ]}
          value={executionMode}
          onChange={onChangeExecutionMode}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <MetalFx preset="silver" theme="dark" strength={0.9} borderRadius={8} className="inline-block">
            <Button type="submit" variant="primary" size="md" disabled={securitySaving}>
              {securitySaving
                ? "Saving..."
                : permitActive
                  ? "Save Security Limits"
                  : "Save & Enable Security"}
            </Button>
          </MetalFx>
          {permitActive && (
            <Button
              variant="danger"
              size="md"
              disabled={securitySaving}
              onClick={onDisableSecurity}
            >
              Disable Security
            </Button>
          )}
        </div>
        {securityNotice && (
          <span className={`text-xs ${securityNotice.kind === "err" ? "text-red" : "text-mint"}`}>
            {securityNotice.text}
          </span>
        )}
      </div>
    </form>
  );
}

WalletSecurityTab.displayName = "WalletSecurityTab";
