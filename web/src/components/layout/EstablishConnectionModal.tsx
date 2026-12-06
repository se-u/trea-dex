import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import bs58 from "bs58";
import { AlertBanner, Button, Modal, ModalBody, ModalFooter, ModalHeader } from "../ui";
import { ShieldIcon } from "../ui/Icons";
import {
  buildOnChainTradingAccount,
  buildTradingSessionMessage,
  deriveTradingKeypairFromSignature,
} from "../../lib/tradingAccount";
import { useAppStore } from "../../store/useAppStore";
import { useToastStore } from "../../store/useToastStore";

interface EstablishConnectionModalProps {
  open: boolean;
  onClose: () => void;
  agentPubkey?: string;
  onEstablished?: (expiresAt: string) => void;
}

export function EstablishConnectionModal({
  open,
  onClose,
  agentPubkey,
  onEstablished,
}: EstablishConnectionModalProps) {
  const { connection } = useConnection();
  const { publicKey, signMessage } = useWallet();
  const setAgentWallet = useAppStore((s) => s.setAgentWallet);
  const bumpSessionVersion = useAppStore((s) => s.bumpSessionVersion);
  const showToast = useToastStore((s) => s.showToast);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSign = async () => {
    if (!publicKey || !signMessage) {
      setError("Connected wallet does not support gas-free message signing.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const walletAddress = publicKey.toBase58();
      const message = buildTradingSessionMessage(walletAddress);

      const sigBytes = await signMessage(new TextEncoder().encode(message));
      const derivedKp = await deriveTradingKeypairFromSignature(walletAddress, sigBytes);
      const derivedAgentPubkey = derivedKp.publicKey.toBase58();
      const signature = bs58.encode(sigBytes);

      let expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
      if (baseUrl) {
        const res = await fetch(`${baseUrl}/functions/v1/establish-connection`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            walletAddress,
            agentPubkey: agentPubkey || derivedAgentPubkey,
            message,
            signature,
          }),
        }).catch(() => null);
        if (res) {
          const payload = await res.json().catch(() => ({}));
          if (!res.ok || !payload.verified) {
            throw new Error(payload.error || "Failed to verify signature.");
          }
          if (payload.expiresAt) expiresAt = payload.expiresAt;
        }
      }

      const tradingAccount = await buildOnChainTradingAccount(connection, walletAddress);
      setAgentWallet(tradingAccount);
      bumpSessionVersion();
      showToast({
        variant: "success",
        title: "Trading Session Unlocked",
        message: `Deterministic in-memory account ${derivedAgentPubkey.slice(0, 4)}..${derivedAgentPubkey.slice(-4)} ready.`,
      });
      onEstablished?.(expiresAt);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Signature cancelled or failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} size="md">
      <ModalHeader
        title="Establish Connection"
        icon={
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-mint text-surface">
            <ShieldIcon size={14} />
          </span>
        }
        onClose={onClose}
        closeLabel="Close modal"
      />
      <ModalBody>
        <p className="text-xs leading-relaxed text-muted">
          Sign once (gas-free) to unlock your domain-bound trading session for 24 hours (auto-locks
          after 60 minutes of inactivity). Encrypted locally via WebCrypto so you stay unlocked
          across page refreshes.
        </p>

        {error && <AlertBanner variant="error">{error}</AlertBanner>}
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" size="sm" disabled={submitting} onClick={handleSign}>
          {submitting ? "Signing..." : "Establish Connection"}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
