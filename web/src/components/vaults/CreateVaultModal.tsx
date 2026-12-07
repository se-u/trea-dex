import React, { useState } from "react";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { AlertBanner, Button, Input, Modal, ModalBody, ModalFooter, ModalHeader } from "../ui";
import { ShieldIcon } from "../ui/Icons";
import { useInitializeLpVaultMutation } from "../../hooks/mutations/useVaultMutations";
import { useTradingSessionGate } from "../../hooks/useTradingSessionGate";
import { useToastStore } from "../../store/useToastStore";
import { getExplorerTxUrl } from "../../config";

interface CreateVaultModalProps {
  open: boolean;
  onClose: () => void;
  connection: Connection;
  nextVaultId: number;
  defaultKeeperPubkey?: string;
  onCreated?: (vaultId: number) => void;
}

export function CreateVaultModal({
  open,
  onClose,
  connection,
  nextVaultId,
  defaultKeeperPubkey = "",
  onCreated,
}: CreateVaultModalProps) {
  const { gateState, tradingKeypair, openConnectWallet, openEstablishModal, touchSession } =
    useTradingSessionGate();
  const showToast = useToastStore((s) => s.showToast);
  const initMutation = useInitializeLpVaultMutation();

  const [name, setName] = useState("");
  const [keeperInput, setKeeperInput] = useState(defaultKeeperPubkey);
  const [feePct, setFeePct] = useState("10");
  const [maxAllocPct, setMaxAllocPct] = useState("25");
  const [minIdlePct, setMinIdlePct] = useState("20");
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (!tradingKeypair) {
        throw new Error("Trading session locked. Click 'Establish Connection' first.");
      }
      touchSession();

      const trimmedName = name.trim();
      if (!trimmedName) throw new Error("Vault name is required.");

      const keeperStr = keeperInput.trim() || tradingKeypair.publicKey.toBase58();
      let keeperAuthority: PublicKey;
      try {
        keeperAuthority = new PublicKey(keeperStr);
      } catch {
        throw new Error("Invalid keeper bot public key.");
      }

      const feeBps = Math.round(Number(feePct) * 100);
      if (!Number.isFinite(feeBps) || feeBps < 0 || feeBps > 2000) {
        throw new Error("Operator fee must be between 0% and 20%.");
      }

      const maxAllocBps = Math.round(Number(maxAllocPct) * 100);
      if (!Number.isFinite(maxAllocBps) || maxAllocBps <= 0 || maxAllocBps > 5000) {
        throw new Error("Max allocation per market must be between 1% and 50%.");
      }

      const minIdleBps = Math.round(Number(minIdlePct) * 100);
      if (!Number.isFinite(minIdleBps) || minIdleBps < 0 || minIdleBps > 9000) {
        throw new Error("Min idle buffer must be between 0% and 90%.");
      }

      const sig = await initMutation.mutateAsync({
        connection,
        signer: tradingKeypair as Keypair,
        vaultId: nextVaultId,
        name: trimmedName,
        operatorFeeBps: feeBps,
        keeperAuthority,
        maxAllocationPerMarketBps: maxAllocBps,
        minIdleBufferBps: minIdleBps,
      });

      showToast({
        variant: "success",
        title: "Community Vault Created",
        message: `${trimmedName} (#${nextVaultId}) is live on-chain.`,
        explorerUrl: getExplorerTxUrl(sig),
      });
      onCreated?.(nextVaultId);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to create vault");
    }
  };

  return (
    <Modal open={open} onClose={onClose} size="md">
      <ModalHeader
        title={`Create Community Vault (#${nextVaultId})`}
        icon={
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-mint text-surface">
            <ShieldIcon size={14} />
          </span>
        }
        onClose={onClose}
        closeLabel="Close modal"
      />
      <form onSubmit={handleSubmit}>
        <ModalBody className="space-y-3">
          <div>
            <label className="mb-1 block text-[11px] text-muted">Vault Name (max 32 chars)</label>
            <Input
              maxLength={32}
              placeholder="e.g. SOL Volatility LP Bot"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-muted">
              Keeper Bot Pubkey (defaults to your Trading Account)
            </label>
            <Input
              placeholder={tradingKeypair?.publicKey.toBase58() || "Keeper public key..."}
              value={keeperInput}
              onChange={(e) => setKeeperInput(e.target.value)}
              className="font-mono text-xs"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-[11px] text-muted">Operator Fee (%)</label>
              <Input
                type="number"
                min="0"
                max="20"
                step="0.5"
                value={feePct}
                onChange={(e) => setFeePct(e.target.value)}
                className="font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-muted">Max/Market (%)</label>
              <Input
                type="number"
                min="5"
                max="50"
                step="1"
                value={maxAllocPct}
                onChange={(e) => setMaxAllocPct(e.target.value)}
                className="font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-muted">Idle Buffer (%)</label>
              <Input
                type="number"
                min="0"
                max="90"
                step="1"
                value={minIdlePct}
                onChange={(e) => setMinIdlePct(e.target.value)}
                className="font-mono"
              />
            </div>
          </div>

          {error && <AlertBanner variant="error">{error}</AlertBanner>}
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          {gateState === "disconnected" ? (
            <Button type="button" variant="primary" size="sm" onClick={openConnectWallet}>
              Connect Wallet
            </Button>
          ) : gateState === "locked" ? (
            <Button type="button" variant="primary" size="sm" onClick={openEstablishModal}>
              Establish Connection
            </Button>
          ) : (
            <Button type="submit" variant="primary" size="sm" disabled={initMutation.isPending}>
              {initMutation.isPending ? "Creating..." : "Create Vault"}
            </Button>
          )}
        </ModalFooter>
      </form>
    </Modal>
  );
}
