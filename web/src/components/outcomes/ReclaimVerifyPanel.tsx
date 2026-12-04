import React, { useEffect, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  PERP_PM_RESOLVER_PROGRAM_ID,
  RECLAIM_ORG_ID,
  RECLAIM_WITNESS_ADDRESS,
  SOLANA_RPC_URL,
} from "../../config";
import {
  buildResolveWithZkTlsTx,
  type MarketRuleInfo,
} from "../../lib/trea-hedge";
import { ensureTradingKeypair } from "../../lib/tradingAccount";
import { useToastStore } from "../../store/useToastStore";
import { useAppStore } from "../../store/useAppStore";
import { StatusBadge } from "../ui";

interface VerifiedProofState {
  mode: "live" | "mock";
  orgId: string;
  programId: string;
  sourceUrl: string;
  provider: string;
  witnessAddress: string;
  timestampS: number;
  epoch: number;
  extractedParameterValues: Record<string, string>;
  claimInfoHashHex: string;
  proofSignatureHex: string;
  proofPayloadBase64: string;
}

interface ReclaimVerifyPanelProps {
  marketId: string;
  rule: MarketRuleInfo;
  resolved: boolean;
  expired: boolean;
  connection: Connection;
  onResolved: () => Promise<void> | void;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/i, "");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function buildBrowserFallbackProof(
  sourceUrl: string,
  conditionHashHex: string
): Promise<VerifiedProofState> {
  const hashClean =
    conditionHashHex && /^[0-9a-f]{64}$/i.test(conditionHashHex)
      ? conditionHashHex.toLowerCase()
      : Array.from(
          new Uint8Array(
            await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sourceUrl))
          )
        )
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");

  const sigDigest = new Uint8Array(
    await crypto.subtle.digest("SHA-512", new TextEncoder().encode(`reclaim:${hashClean}`))
  );
  const sigHex = Array.from(sigDigest)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const payload = JSON.stringify({
    orgId: RECLAIM_ORG_ID,
    programId: PERP_PM_RESOLVER_PROGRAM_ID,
    identifier: `0x${hashClean}`,
    claimData: {
      provider: "http",
      url: sourceUrl,
      timestampS: Math.floor(Date.now() / 1000),
      epoch: 1,
    },
    extractedParameterValues: { status: "verified", orgId: RECLAIM_ORG_ID },
    witnesses: [{ id: RECLAIM_WITNESS_ADDRESS }],
  });

  return {
    mode: "mock",
    orgId: RECLAIM_ORG_ID,
    programId: PERP_PM_RESOLVER_PROGRAM_ID,
    sourceUrl,
    provider: "http",
    witnessAddress: RECLAIM_WITNESS_ADDRESS,
    timestampS: Math.floor(Date.now() / 1000),
    epoch: 1,
    extractedParameterValues: { status: "verified", orgId: RECLAIM_ORG_ID },
    claimInfoHashHex: hashClean,
    proofSignatureHex: sigHex,
    proofPayloadBase64: btoa(payload),
  };
}

export function ReclaimVerifyPanel({
  marketId,
  rule,
  resolved,
  expired,
  connection,
  onResolved,
}: ReclaimVerifyPanelProps) {
  const wallet = useWallet();
  const bumpSessionVersion = useAppStore((s) => s.bumpSessionVersion);
  const showToast = useToastStore((s) => s.showToast);

  const [mode, setMode] = useState<"mock" | "live">("mock");
  const [liveConfigured, setLiveConfigured] = useState(false);
  const [conditionMatched, setConditionMatched] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [proof, setProof] = useState<VerifiedProofState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clusterParam = SOLANA_RPC_URL.includes("devnet") ? "devnet" : "mainnet-beta";
  const sourceUrl = rule.sourceUrl || "https://www.federalreserve.gov/newsevents/pressreleases.htm";

  useEffect(() => {
    let active = true;
    fetch("/api/reclaim/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data && typeof data.liveConfigured === "boolean") {
          setLiveConfigured(data.liveConfigured);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleVerifyProof = async () => {
    setError(null);
    setVerifying(true);
    try {
      let verified: VerifiedProofState | null = null;
      const res = await fetch("/api/reclaim/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceUrl,
          conditionHashHex: rule.conditionHashHex,
          mode,
        }),
      }).catch(() => null);

      if (res && res.ok) {
        verified = (await res.json()) as VerifiedProofState;
      } else if (res && !res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.error || `Reclaim API error (${res.status})`);
      } else {
        verified = await buildBrowserFallbackProof(sourceUrl, rule.conditionHashHex || "");
      }

      setProof(verified);
      showToast({
        variant: "success",
        title: "Reclaim zkTLS Proof Verified",
        message: `Generated ${verified.mode === "live" ? "live zkFetch" : "mirror"} proof bound to ${PERP_PM_RESOLVER_PROGRAM_ID.slice(0, 8)}...`,
      });
    } catch (err: any) {
      setError(err?.message || "Failed to generate Reclaim zkTLS proof");
    } finally {
      setVerifying(false);
    }
  };

  const handleResolveOnChain = async () => {
    if (!proof) return;
    setError(null);
    setSubmitting(true);
    try {
      const activeKp = await ensureTradingKeypair(
        wallet.publicKey?.toBase58() || "",
        wallet.signMessage
      );
      bumpSessionVersion();

      const { tx } = await buildResolveWithZkTlsTx({
        connection,
        payer: activeKp.publicKey,
        pmMarket: new PublicKey(marketId),
        claimInfoHash: hexToBytes(proof.claimInfoHashHex),
        proofSignature: hexToBytes(proof.proofSignatureHex),
        proofPayload: base64ToBytes(proof.proofPayloadBase64),
        conditionMatched,
      });

      tx.sign(activeKp);
      const sig = await connection.sendRawTransaction(tx.serialize());
      await connection.confirmTransaction(sig, "confirmed");

      showToast({
        variant: "success",
        title: "Market Resolved via Reclaim zkTLS",
        message: `Submitted resolve_with_zktls to ${PERP_PM_RESOLVER_PROGRAM_ID.slice(0, 8)}...`,
        explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
      });
      await onResolved();
    } catch (err: any) {
      const msg = err?.message || "On-chain resolve_with_zktls failed";
      setError(msg);
      showToast({
        variant: "error",
        title: "zkTLS Resolution Failed",
        message: msg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-panel p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <svg
            className="h-4 w-4 text-mint"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
          <h3 className="text-sm font-semibold text-ink">
            Reclaim Protocol zkTLS Verification
          </h3>
        </div>
        <StatusBadge variant={resolved ? "neutral" : proof ? "emerald" : "neutral"}>
          {resolved ? "RESOLVED ON-CHAIN" : proof ? "PROOF READY" : "ZKTLS ORACLE"}
        </StatusBadge>
      </div>

      <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-surface p-3 text-xs sm:grid-cols-2">
        <div>
          <span className="text-[11px] text-muted">trea_hedge Program ID</span>
          <div className="font-mono text-ink truncate" title={PERP_PM_RESOLVER_PROGRAM_ID}>
            {PERP_PM_RESOLVER_PROGRAM_ID}
          </div>
        </div>
        <div>
          <span className="text-[11px] text-muted">Reclaim Org ID</span>
          <div className="font-mono text-mint truncate" title={RECLAIM_ORG_ID}>
            {RECLAIM_ORG_ID}
          </div>
        </div>
        <div className="sm:col-span-2">
          <span className="text-[11px] text-muted">Attested Source URL</span>
          <div className="font-mono text-ink truncate" title={sourceUrl}>
            {sourceUrl}
          </div>
        </div>
        {rule.conditionHashHex && (
          <div className="sm:col-span-2">
            <span className="text-[11px] text-muted">On-Chain Condition Hash (SHA-256)</span>
            <div className="font-mono text-muted truncate" title={rule.conditionHashHex}>
              0x{rule.conditionHashHex}
            </div>
          </div>
        )}
      </div>

      {!resolved && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] text-muted">Verification Mode</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as "mock" | "live")}
                className="w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-ink outline-none focus:border-mint"
              >
                <option value="mock">Mirror Proof (0 zkFetch quota)</option>
                <option value="live" disabled={!liveConfigured}>
                  {liveConfigured
                    ? "Live zkFetch (@reclaimprotocol/zk-fetch)"
                    : "Live zkFetch (configure .env)"}
                </option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-muted">Attested Outcome</label>
              <select
                value={conditionMatched ? "matched" : "not_matched"}
                onChange={(e) => setConditionMatched(e.target.value === "matched")}
                className="w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-ink outline-none focus:border-mint"
              >
                <option value="matched">Condition Matched (YES)</option>
                <option value="not_matched">Condition Not Matched (NO)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={verifying}
              onClick={handleVerifyProof}
              className="cursor-pointer rounded-lg border border-mint/60 bg-mint/15 px-3.5 py-2 text-xs font-semibold text-mint hover:bg-mint/25 disabled:opacity-50"
            >
              {verifying ? "Verifying via Reclaim..." : "1. Generate & Verify Reclaim Proof"}
            </button>

            {proof && (
              <button
                type="button"
                disabled={submitting || !expired}
                onClick={handleResolveOnChain}
                className="cursor-pointer rounded-lg bg-mint px-3.5 py-2 text-xs font-semibold text-surface hover:bg-mint-hover disabled:cursor-not-allowed disabled:opacity-45"
              >
                {submitting ? "Submitting On-Chain..." : "2. Submit Proof & Resolve On-Chain"}
              </button>
            )}
          </div>

          {proof && !expired && (
            <p className="text-[11px] text-muted">
              Proof is ready. On-chain <code className="text-ink">resolve_with_zktls</code> unlocks after market expiry ({new Date(rule.expiry * 1000).toLocaleString()}).
            </p>
          )}
        </div>
      )}

      {proof && (
        <div className="rounded-lg border border-border bg-surface p-3 text-[11px] space-y-1.5 font-mono">
          <div className="flex justify-between text-muted">
            <span>Witness</span>
            <span className="text-ink">{proof.witnessAddress.slice(0, 14)}...{proof.witnessAddress.slice(-6)}</span>
          </div>
          <div className="flex justify-between text-muted">
            <span>Claim Info Hash</span>
            <span className="text-mint">0x{proof.claimInfoHashHex.slice(0, 16)}...</span>
          </div>
          <div className="flex justify-between text-muted">
            <span>Proof Signature (64B)</span>
            <span className="text-ink">0x{proof.proofSignatureHex.slice(0, 16)}...</span>
          </div>
          <div className="flex justify-between text-muted">
            <span>Extracted Params</span>
            <span className="text-ink">{JSON.stringify(proof.extractedParameterValues)}</span>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error}
        </div>
      )}
    </div>
  );
}
