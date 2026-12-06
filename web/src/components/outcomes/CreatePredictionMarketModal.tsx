import React, { useMemo, useState } from "react";
import { AlertBanner, Button, ChipGroup, Input, Modal, ModalHeader, Select, Tabs } from "../ui";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { randomU48 } from "@pm-amm/sdk";
import { PERP_PM_RESOLVER_PROGRAM_ID, PM_AMM_COLLATERAL_MINT, PM_AMM_PROGRAM_ID, RECLAIM_ORG_ID } from "../../config";
import { assertProgramsExecutable } from "../../lib/programGuards";
import { InsufficientTradingSolError, MIN_INITIAL_LIQUIDITY_USDC } from "../../lib/pmAmmExec";
import {
  useCreatePredictionMarketMutation,
  useTopUpTradingSolMutation,
} from "../../hooks/mutations/usePmAmmMutations";
import { useToastStore } from "../../store/useToastStore";
import { isSurfpoolRpc } from "../../lib/tradingAccount";
import { useTradingSessionGate } from "../../hooks/useTradingSessionGate";
import {
  buildCreateEventMarketTx,
  buildCreateVelocityMarketTx,
  type VelocityRuleAsset,
} from "../../lib/trea-hedge";

interface CreatePredictionMarketModalProps {
  open: boolean;
  onClose: () => void;
  connection: Connection;
  getSigner: () => Promise<Keypair>;
  onCreated: (marketPda: string) => void;
}

type MarketTypeTab = "velocity" | "event";

const EXPIRY_PRESETS = [
  { label: "1H", secs: 3600 },
  { label: "24H", secs: 86400 },
  { label: "7D", secs: 7 * 86400 },
  { label: "30D", secs: 30 * 86400 },
] as const;

/** Gate: keeps the form's 12 state hooks and its subtree off the parent's render path while closed. */
export function CreatePredictionMarketModal(props: CreatePredictionMarketModalProps) {
  if (!props.open) return null;
  return <CreatePredictionMarketDialog {...props} />;
}

function CreatePredictionMarketDialog({
  onClose,
  connection,
  getSigner,
  onCreated,
}: Omit<CreatePredictionMarketModalProps, "open">) {
  const wallet = useWallet();
  const { gateState, openConnectWallet, openEstablishModal } = useTradingSessionGate();
  const [tab, setTab] = useState<MarketTypeTab>("velocity");
  const [asset, setAsset] = useState<VelocityRuleAsset>("SOL");
  const [isGreaterOrEqual, setIsGreaterOrEqual] = useState<boolean>(true);
  const [targetPrice, setTargetPrice] = useState<string>("135");
  const [expirySecs, setExpirySecs] = useState<number>(86400);
  const [initialLiquidity, setInitialLiquidity] = useState<string>("100");

  const [eventQuestion, setEventQuestion] = useState<string>("");
  const [sourceUrl, setSourceUrl] = useState<string>("https://");
  const [eventYesOnMatch, setEventYesOnMatch] = useState<boolean>(true);

  const [needsSolTopUp, setNeedsSolTopUp] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createMarketMutation = useCreatePredictionMarketMutation();
  const topUpSolMutation = useTopUpTradingSolMutation();
  const submitting = createMarketMutation.isPending;
  const toppingUpSol = topUpSolMutation.isPending;

  const generatedVelocityTitle = useMemo(() => {
    const priceNum = Number(targetPrice) || 0;
    const op = isGreaterOrEqual ? ">=" : "<";
    const horizon = EXPIRY_PRESETS.find((p) => p.secs === expirySecs)?.label ?? `${Math.round(expirySecs / 3600)}H`;
    return `${asset} ${op} $${priceNum.toLocaleString("en-US")} (${horizon})`.slice(0, 64);
  }, [asset, isGreaterOrEqual, targetPrice, expirySecs]);

  const handleTopUpSol = async () => {
    setError(null);
    try {
      const signer = await getSigner();
      await topUpSolMutation.mutateAsync({
        connection,
        tradingPubkey: signer.publicKey,
        mainWalletPubkey: wallet.publicKey ?? null,
        sendTransaction: wallet.sendTransaction,
        amountSol: 0.05,
      });
      setNeedsSolTopUp(false);
    } catch (err: any) {
      setError(err?.message || "Failed to top up SOL to Trading Account.");
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNeedsSolTopUp(false);
    const l0 = Number(initialLiquidity);
    if (!Number.isFinite(l0) || l0 < MIN_INITIAL_LIQUIDITY_USDC) {
      setError(`Initial liquidity L0 must be at least $${MIN_INITIAL_LIQUIDITY_USDC} USDC.`);
      return;
    }

    const toastId = `create-market-milestone-${Date.now()}`;
    try {
      const signer = await getSigner();
      await assertProgramsExecutable(
        connection,
        [PERP_PM_RESOLVER_PROGRAM_ID, PM_AMM_PROGRAM_ID],
        "creating a prediction market"
      );
      const marketId = randomU48();
      const nowSec = Math.floor(Date.now() / 1000);
      const expiry = nowSec + expirySecs;
      const collateralMint = new PublicKey(PM_AMM_COLLATERAL_MINT);

      let built: { tx: { instructions: any[] }; marketPda: PublicKey };
      if (tab === "velocity") {
        const target = Number(targetPrice);
        if (!Number.isFinite(target) || target <= 0) {
          throw new Error("Target price must be greater than 0.");
        }
        built = await buildCreateVelocityMarketTx({
          connection,
          payer: signer.publicKey,
          collateralMint,
          marketId,
          expiry,
          name: generatedVelocityTitle,
          initialPriceBps: 5000,
          asset,
          targetPriceUsd: target,
          isGreaterOrEqual,
          initialLiquidityUsdc: l0,
        });
      } else {
        if (!eventQuestion.trim()) {
          throw new Error("Event question is required.");
        }
        if (!sourceUrl.startsWith("https://") && !sourceUrl.startsWith("http://")) {
          throw new Error("Official source URL must start with https:// or http://");
        }
        built = await buildCreateEventMarketTx({
          connection,
          payer: signer.publicKey,
          collateralMint,
          marketId,
          expiry,
          name: eventQuestion.trim().slice(0, 64),
          initialPriceBps: 5000,
          sourceUrl: sourceUrl.trim(),
          conditionText: eventQuestion.trim(),
          eventYesOnMatch,
          initialLiquidityUsdc: l0,
        });
      }

      await createMarketMutation.mutateAsync({
        connection,
        signer,
        marketPda: built.marketPda,
        createIxs: built.tx.instructions,
        amountUsdc: l0,
        collateralMint,
        onStepUpdate: (steps) =>
          useToastStore
            .getState()
            .upsertMilestoneToast(toastId, steps, undefined, "Create Prediction Market"),
      });
      onCreated(built.marketPda.toBase58());
      onClose();
    } catch (err: any) {
      if (err instanceof InsufficientTradingSolError) {
        setNeedsSolTopUp(true);
      }
      setError(err?.message || "Failed to create permissionless prediction market.");
    }
  };

  return (
    <Modal open onClose={onClose} size="lg" backdropBlur={false}>
      <ModalHeader
        title="Create Prediction Market"
        subtitle="Permissionless & trustless: PDA resolver_authority locked on-chain."
        onClose={onClose}
        closeLabel="Close modal"
        className="border-b border-border pb-3"
      />

      <Tabs
        variant="segmented"
        fullWidth
        className="mt-4"
        value={tab}
        onChange={setTab}
        items={[
          {
            value: "velocity",
            label: (
              <>
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
                Price Threshold (Velocity)
              </>
            ),
          },
          {
            value: "event",
            label: (
              <>
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                </svg>
                Event Catalyst (zkTLS)
              </>
            ),
          },
        ]}
      />

      <form onSubmit={handleCreate} className="mt-4 flex flex-col gap-3 text-xs">
        {tab === "velocity" ? (
          <>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-muted">Asset</label>
                <Select
                  value={asset}
                  onChange={setAsset}
                  options={[
                    { value: "SOL", label: "SOL" },
                    { value: "BTC", label: "BTC" },
                    { value: "ETH", label: "ETH" },
                  ]}
                  className="w-full py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted">Condition</label>
                <Select
                  value={isGreaterOrEqual ? "gte" : "lt"}
                  onChange={(val) => setIsGreaterOrEqual(val === "gte")}
                  options={[
                    { value: "gte", label: ">= (At or Above)" },
                    { value: "lt", label: "< (Below)" },
                  ]}
                  className="w-full py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted">Target Price ($)</label>
                <Input
                  type="number"
                  step="any"
                  min="0.01"
                  value={targetPrice}
                  onChange={(e) => setTargetPrice(e.target.value)}
                  className="py-2 font-mono"
                  required
                />
              </div>
            </div>

            <div className="rounded-lg border border-border bg-surface px-3 py-2">
              <span className="text-[10.5px] text-muted">Auto-generated On-Chain Title: </span>
              <span className="font-mono font-semibold text-mint">{generatedVelocityTitle}</span>
            </div>
          </>
        ) : (
          <>
            <div>
              <label className="mb-1 block text-[11px] text-muted">Event Question (max 64 chars)</label>
              <Input
                type="text"
                maxLength={64}
                placeholder="e.g. Fed cuts rates >= 25bps in Dec?"
                value={eventQuestion}
                onChange={(e) => setEventQuestion(e.target.value)}
                className="py-2"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-muted">Official Source URL (zkTLS)</label>
                <Input
                  type="url"
                  maxLength={128}
                  placeholder="https://federalreserve.gov/..."
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  className="py-2"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted">Winning Condition</label>
                <Select
                  value={eventYesOnMatch ? "yes" : "no"}
                  onChange={(val) => setEventYesOnMatch(val === "yes")}
                  options={[
                    { value: "yes", label: "YES if source matches" },
                    { value: "no", label: "NO if source matches" },
                  ]}
                  className="w-full py-2"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-[10.5px] text-muted">
              <span>
                Reclaim Org: <code className="text-mint">{RECLAIM_ORG_ID}</code>
              </span>
              <span>
                Program: <code className="text-ink">{PERP_PM_RESOLVER_PROGRAM_ID.slice(0, 8)}...</code>
              </span>
            </div>
          </>
        )}

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-[11px] text-muted">Expiry</label>
            <ChipGroup
              options={EXPIRY_PRESETS.map((p) => ({ value: p.secs, label: p.label }))}
              value={expirySecs}
              onChange={setExpirySecs}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-muted">
              Initial Liquidity L0 (min ${MIN_INITIAL_LIQUIDITY_USDC} USDC)
            </label>
            <Input
              type="number"
              min={MIN_INITIAL_LIQUIDITY_USDC}
              step="any"
              value={initialLiquidity}
              onChange={(e) => setInitialLiquidity(e.target.value)}
              className="font-mono"
              required
            />
          </div>
        </div>

        {error && (
          <div className="space-y-2">
            <AlertBanner variant="error">{error}</AlertBanner>
            {needsSolTopUp && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={toppingUpSol}
                onClick={handleTopUpSol}
                className="w-full"
              >
                {toppingUpSol
                  ? "Topping up SOL..."
                  : isSurfpoolRpc()
                    ? "Airdrop 1 SOL to Trading Account"
                    : "Top Up 0.05 SOL from Main Wallet"}
              </Button>
            )}
          </div>
        )}

        <div className="mt-2 flex items-center justify-end gap-2">
          <Button variant="secondary" size="md" onClick={onClose}>
            Cancel
          </Button>
          {gateState === "disconnected" ? (
            <Button type="button" variant="primary" size="md" onClick={openConnectWallet}>
              Connect Wallet
            </Button>
          ) : gateState === "locked" ? (
            <Button type="button" variant="primary" size="md" onClick={openEstablishModal}>
              Establish Connection
            </Button>
          ) : (
            <Button type="submit" variant="primary" size="md" disabled={submitting}>
              {submitting ? "Deploying..." : "Create & Seed Market"}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
