import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { useWallet } from "@solana/wallet-adapter-react";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { ensureTradingKeypair, getTradingKeypair } from "../lib/tradingAccount";
import { CreatePredictionMarketModal } from "../components/outcomes/CreatePredictionMarketModal";
import { useAppStore } from "../store/useAppStore";
import { PM_AMM_COLLATERAL_MINT, PM_AMM_PROGRAM_ID, SOLANA_RPC_URL } from "../config";
import {
  decodeMarketName,
  fetchAllPmAmmMarkets,
  marketState,
  type MarketListItem,
} from "../lib/predictive";
import { Button, EmptyState, SectionHeader, StatusBadge } from "../components/ui";
import { OutcomeCard } from "../components/outcomes/OutcomeCard";
import { PmAmmOutcomeCardSkeleton } from "../components/outcomes/PmAmmOutcomeCard.skeleton";
import { ROUTES } from "../router";

interface UserPosition {
  market: MarketListItem;
  yesBalance: number;
  noBalance: number;
}

export function TrySandboxView() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const sessionVersion = useAppStore((s) => s.sessionVersion);
  const connection = useMemo(() => new Connection(SOLANA_RPC_URL, "confirmed"), []);
  const tradingKeypair = useMemo(
    () => getTradingKeypair(wallet.publicKey?.toBase58() || ""),
    [wallet.publicKey, sessionVersion]
  );
  const readKp = useMemo(() => tradingKeypair ?? Keypair.generate(), [tradingKeypair]);
  const publicKey = readKp.publicKey;
  const client = useMemo(() => {
    const signerWallet = {
      publicKey: readKp.publicKey,
      signTransaction: async <T extends { partialSign?: (...args: any[]) => void; sign?: (...args: any[]) => void }>(tx: T) => {
        if (tradingKeypair) {
          if ("version" in tx && typeof tx.sign === "function") tx.sign([tradingKeypair]);
          else if (typeof tx.partialSign === "function") tx.partialSign(tradingKeypair);
        }
        return tx;
      },
      signAllTransactions: async <T extends { partialSign?: (...args: any[]) => void; sign?: (...args: any[]) => void }>(txs: T[]) => {
        if (tradingKeypair) {
          for (const tx of txs) {
            if ("version" in tx && typeof tx.sign === "function") tx.sign([tradingKeypair]);
            else if (typeof tx.partialSign === "function") tx.partialSign(tradingKeypair);
          }
        }
        return txs;
      },
    } as unknown as Wallet;
    const provider = new AnchorProvider(connection, signerWallet, { commitment: "confirmed" });
    return PmAmmClient.fromProvider(provider, new PublicKey(PM_AMM_PROGRAM_ID), new PublicKey(PM_AMM_COLLATERAL_MINT));
  }, [connection, tradingKeypair]);
  const [markets, setMarkets] = useState<MarketListItem[]>([]);
  const [positions, setPositions] = useState<UserPosition[]>([]);
  const [createModalOpen, setCreateModalOpen] = useState(false);

  const loadMarketsAndPositions = useCallback(async () => {
    if (!client) return;
    const mList = await fetchAllPmAmmMarkets(client).catch(() => []);
    const active = mList.filter((m) => !marketState(m.account).resolved);
    setMarkets(active.length > 0 ? active : mList);

    if (publicKey && mList.length > 0) {
      const tokenAccounts = await connection
        .getParsedTokenAccountsByOwner(publicKey, { programId: TOKEN_PROGRAM_ID })
        .catch(() => ({ value: [] as any[] }));
      const mintBalances = new Map<string, number>();
      for (const acc of tokenAccounts.value) {
        const parsed = acc.account.data?.parsed?.info;
        if (parsed?.mint && parsed?.tokenAmount?.uiAmount) {
          mintBalances.set(parsed.mint, Number(parsed.tokenAmount.uiAmount));
        }
      }
      const userPos: UserPosition[] = [];
      for (const m of mList) {
        const yesBal = mintBalances.get(m.account.yesMint.toBase58()) || 0;
        const noBal = mintBalances.get(m.account.noMint.toBase58()) || 0;
        if (yesBal > 0.001 || noBal > 0.001) {
          userPos.push({ market: m, yesBalance: yesBal, noBalance: noBal });
        }
      }
      setPositions(userPos);
    }
  }, [client, connection, publicKey]);

  useEffect(() => {
    loadMarketsAndPositions();
    const timer = setInterval(loadMarketsAndPositions, 12_000);
    return () => clearInterval(timer);
  }, [loadMarketsAndPositions]);

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-4 py-6 text-ink sm:px-6 lg:px-10">
      <SectionHeader
        eyebrow="Prediction Markets"
        title="Outcomes"
        description="Select any market card to view pool liquidity, Pyth oracle rules, and trade YES/NO shares."
        rightSlot={
          <div className="flex items-center gap-2.5">
            <Button
              variant="primary"
              size="sm"
              className="gap-1.5"
              onClick={() => setCreateModalOpen(true)}
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              Create Market
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="bg-panel"
              onClick={() => navigate(ROUTES.trade)}
            >
              Your Outcomes
            </Button>
            <StatusBadge variant="emerald">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {markets.length} Live Markets
            </StatusBadge>
          </div>
        }
      />

      {markets.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <PmAmmOutcomeCardSkeleton key={idx} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {markets.slice(0, 12).map((m) => {
            const addr = m.publicKey.toBase58();
            return (
              <OutcomeCard
                key={addr}
                market={m}
                onSelect={() => navigate(`${ROUTES.outcomes}/${addr}`)}
                onPickOutcome={(outcome) =>
                  navigate(`${ROUTES.outcomes}/${addr}`, { state: { side: outcome } })
                }
              />
            );
          })}
        </div>
      )}

      {positions.length > 0 && (
        <div className="rounded-xl border border-border bg-panel p-5">
          <h3 className="text-sm font-semibold text-ink">Active Outcome Positions</h3>
          <div className="mt-3 flex flex-col gap-2">
            {positions.map((pos) => {
              const addr = pos.market.publicKey.toBase58();
              const title = decodeMarketName(pos.market.account.name as any, addr.slice(0, 8));
              return (
                <button
                  key={addr}
                  type="button"
                  onClick={() => navigate(`${ROUTES.outcomes}/${addr}`)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5 text-left text-xs transition-colors hover:border-mint/60"
                >
                  <div>
                    <div className="font-semibold text-ink">{title}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-muted">
                      {pos.yesBalance > 0.001 && `YES: ${pos.yesBalance.toFixed(2)} `}
                      {pos.noBalance > 0.001 && `NO: ${pos.noBalance.toFixed(2)}`}
                    </div>
                  </div>
                  <span className="font-semibold text-mint">Open →</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <CreatePredictionMarketModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        connection={connection}
        pmClient={client}
        getSigner={async () => {
          if (tradingKeypair) return tradingKeypair;
          if (!wallet.publicKey) throw new Error("Connect your Solana wallet first.");
          const kp = await ensureTradingKeypair(wallet.publicKey.toBase58(), wallet.signMessage);
          useAppStore.getState().bumpSessionVersion();
          return kp;
        }}
        onCreated={() => {
          loadMarketsAndPositions();
        }}
      />
    </div>
  );
}
