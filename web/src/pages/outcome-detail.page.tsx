import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { useWallet } from "@solana/wallet-adapter-react";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { ensureTradingKeypair, getTradingKeypair } from "../lib/tradingAccount";
import { useAppStore } from "../store/useAppStore";
import { PM_AMM_MUSDC_MINT, PM_AMM_PROGRAM_ID } from "../config";
import {
  decodeMarketName,
  fetchAllPmAmmMarkets,
  marketState,
  quoteSwap,
  type MarketListItem,
} from "../lib/predictive";
import { SOLANA_RPC_URL } from "../config";
import { useToastStore } from "../store/useToastStore";
import { OutcomeProbabilityChart } from "../components/outcomes/OutcomeProbabilityChart";
import { OutcomeProbabilityChartSkeleton } from "../components/outcomes/OutcomeProbabilityChart.skeleton";
import { OutcomeTradeCard } from "../components/outcomes/OutcomeTradeCard";
import { OutcomeTradeCardSkeleton } from "../components/outcomes/OutcomeTradeCard.skeleton";
import { ReclaimVerifyPanel } from "../components/outcomes/ReclaimVerifyPanel";
import { buildPlaceConditionalOrderTx } from "../lib/trea-core";
import {
  fetchMarketRulesMap,
  type MarketRuleInfo,
} from "../lib/trea-hedge";
import { Button, Card, EmptyState, SectionHeader, StatCard, StatusBadge, TokenBadgeCard } from "../components/ui";
import { ChevronLeftIcon, TokenBadge } from "../components/ui/Icons";

interface OutcomeDetailViewProps {
  marketId: string;
  initialSide?: "yes" | "no";
  onBack: () => void;
}

function inferBadgeSymbol(title: string): string {
  const upper = title.toUpperCase();
  if (upper.includes("BTC")) return "btc";
  if (upper.includes("ETH")) return "eth";
  if (upper.includes("NVDA")) return "nvda";
  if (upper.includes("TSLA")) return "tsla";
  if (upper.includes("AAPL")) return "aapl";
  return "sol";
}

export function OutcomeDetailView({
  marketId,
  initialSide = "yes",
  onBack,
}: OutcomeDetailViewProps) {
  const wallet = useWallet();
  const sessionVersion = useAppStore((s) => s.sessionVersion);
  const bumpSessionVersion = useAppStore((s) => s.bumpSessionVersion);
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
    return PmAmmClient.fromProvider(provider, new PublicKey(PM_AMM_PROGRAM_ID), new PublicKey(PM_AMM_MUSDC_MINT));
  }, [connection, tradingKeypair]);
  const [market, setMarket] = useState<MarketListItem | null>(null);
  const [marketRule, setMarketRule] = useState<MarketRuleInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [side, setSide] = useState<"yes" | "no">(initialSide);
  const [amountMusdc, setAmountMusdc] = useState<number>(10);
  const [yesBal, setYesBal] = useState(0);
  const [noBal, setNoBal] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [allMarkets, setAllMarkets] = useState<MarketListItem[]>([]);
  const showToast = useToastStore((s) => s.showToast);
  const clusterParam = SOLANA_RPC_URL.includes("devnet") ? "devnet" : "mainnet-beta";

  const loadDetail = useCallback(async () => {
    if (!client) return;
    try {
      const [mList, rulesMap] = await Promise.all([
        fetchAllPmAmmMarkets(client).catch(() => []),
        fetchMarketRulesMap(connection).catch(() => new Map<string, MarketRuleInfo>()),
      ]);
      const found = mList.find((m) => m.publicKey.toBase58() === marketId) || null;
      setAllMarkets(mList.filter((m) => m.publicKey.toBase58() !== marketId).slice(0, 4));
      setMarket(found);
      setMarketRule(rulesMap.get(marketId) ?? null);
      if (found && publicKey) {
        const tokenAccounts = await connection
          .getParsedTokenAccountsByOwner(publicKey, { programId: TOKEN_PROGRAM_ID })
          .catch(() => ({ value: [] as any[] }));
        let yb = 0;
        let nb = 0;
        for (const acc of tokenAccounts.value) {
          const parsed = acc.account.data?.parsed?.info;
          if (parsed?.mint === found.account.yesMint.toBase58()) {
            yb = Number(parsed.tokenAmount?.uiAmount ?? 0);
          } else if (parsed?.mint === found.account.noMint.toBase58()) {
            nb = Number(parsed.tokenAmount?.uiAmount ?? 0);
          }
        }
        setYesBal(yb);
        setNoBal(nb);
      }
    } finally {
      setLoading(false);
    }
  }, [client, connection, marketId, publicKey]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <OutcomeProbabilityChartSkeleton />
          </div>
          <div className="lg:col-span-4">
            <OutcomeTradeCardSkeleton />
          </div>
        </div>
      </div>
    );
  }

  if (!market) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-8">
        <EmptyState
          title="Outcome market not found"
          description={`No pm-AMM market found for ${marketId}`}
          action={
            <button
              type="button"
              onClick={onBack}
              className="cursor-pointer rounded-lg bg-[#50d2c1] px-4 py-2 text-xs font-bold text-[#0b1416]"
            >
              Back to Outcomes
            </button>
          }
        />
      </div>
    );
  }

  const st = marketState(market.account);
  const title = decodeMarketName(market.account.name as any, marketId.slice(0, 8));
  const badge = inferBadgeSymbol(title);
  const yesPct = Math.round(st.price * 100);
  const noPct = 100 - yesPct;
  const liqUsd = (st.x + st.y) / 2_000_000;
  const isClosed = st.resolved || st.expired;

  const quote = (() => {
    if (isClosed) return null;
    try {
      return quoteSwap(
        market.account,
        side === "yes" ? "usdcToYes" : "usdcToNo",
        Math.round(amountMusdc * 1_000_000)
      );
    } catch {
      return null;
    }
  })();

  const handleBuy = async () => {
    if (!client || !quote || isClosed || submitting) return;
    setSubmitting(true);
    try {
      const rawIn = Math.round(amountMusdc * 1_000_000);
      const minOut = Math.floor(quote.out * 0.95);
      const sig = await client.send.swap(
        market.publicKey,
        side === "yes" ? "usdcToYes" : "usdcToNo",
        rawIn,
        minOut
      );
      showToast({
        variant: "success",
        title: `Bought ${side.toUpperCase()}`,
        message: `Swapped ${amountMusdc} mUSDC into ${side.toUpperCase()} shares.`,
        explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
      });
      await loadDetail();
    } catch (err: any) {
      showToast({
        variant: "error",
        title: "Swap Failed",
        message: err?.message || "Swap failed",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSellOrClaim = async (outcome: "yes" | "no") => {
    if (!client || submitting) return;
    setSubmitting(true);
    try {
      if (st.resolved) {
        const sig = await client.send.claimWinnings(market.publicKey);
        showToast({
          variant: "success",
          title: "Winnings Claimed",
          message: "Claimed resolved market winnings.",
          explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
        });
      } else {
        const bal = outcome === "yes" ? yesBal : noBal;
        const rawIn = Math.floor(bal * 1_000_000);
        const dir = outcome === "yes" ? "yesToUsdc" : "noToUsdc";
        const q = quoteSwap(market.account, dir, rawIn);
        const minOut = Math.floor(q.out * 0.92);
        const sig = await client.send.swap(market.publicKey, dir, rawIn, minOut);
        showToast({
          variant: "success",
          title: `Sold ${outcome.toUpperCase()}`,
          message: `Exited ${bal.toFixed(2)} ${outcome.toUpperCase()} shares.`,
          explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
        });
      }
      await loadDetail();
    } catch (err: any) {
      showToast({
        variant: "error",
        title: "Exit / Claim Failed",
        message: err?.message || "Exit / Claim failed",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-4 py-6 text-[#e6f1f2]">
      <div className="flex items-center gap-3">
        <Button
          variant="secondary"
          size="sm"
          onClick={onBack}
          className="gap-1.5 bg-panel font-medium"
        >
          <ChevronLeftIcon size={14} />
          <span>Outcomes</span>
        </Button>
        <StatusBadge variant={isClosed ? "neutral" : "emerald"}>
          {st.resolved ? "RESOLVED" : st.expired ? "EXPIRED" : "LIVE TRADING"}
        </StatusBadge>
      </div>

      <div className="flex items-start gap-3">
        <TokenBadgeCard>
          <TokenBadge symbol={badge} size={22} />
        </TokenBadgeCard>
        <SectionHeader
          title={title}
          description={`Market PDA: ${marketId}`}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-8">
          <OutcomeProbabilityChart
            title={title}
            yesPct={yesPct}
            noPct={noPct}
            volumeUsd={liqUsd}
            openInterestUsd={Number(((st.x + st.y) / 2_000_000).toFixed(2))}
            selectedSide={side}
            onSelectSide={setSide}
          />

          <div className="rounded-xl border border-border bg-panel p-5 space-y-2">
            <h3 className="text-sm font-semibold text-ink">Market Rules</h3>
            <p className={`text-xs leading-relaxed text-muted ${rulesExpanded ? "" : "line-clamp-3"}`}>
              {marketRule?.ruleKind === 2
                ? `This Event Catalyst market settles trustlessly via Reclaim Protocol zkTLS proof against ${marketRule.sourceUrl || "the attested source URL"}.`
                : "This pm-AMM outcome market settles on-chain via $PREDICT pm-AMM at the resolution deadline."}
            </p>
            <button
              type="button"
              onClick={() => setRulesExpanded((p) => !p)}
              className="cursor-pointer text-xs font-semibold text-ink hover:underline"
            >
              {rulesExpanded ? "Show Less" : "Show More"}
            </button>
          </div>

          {marketRule?.ruleKind === 2 && (
            <ReclaimVerifyPanel
              marketId={marketId}
              rule={marketRule}
              resolved={st.resolved}
              expired={st.expired}
              connection={connection}
              onResolved={loadDetail}
            />
          )}

          <div className="rounded-xl border border-border bg-panel p-5">
            <button
              type="button"
              onClick={() => setDetailsOpen((p) => !p)}
              className="flex w-full cursor-pointer items-center justify-between text-sm font-semibold text-ink"
            >
              <span>Additional Details</span>
              <span className="text-xs text-muted">{detailsOpen ? "▲" : "▼"}</span>
            </button>
            {detailsOpen && (
              <div className="mt-3 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted">Resolution Deadline</span>
                  <span className="font-mono text-ink">
                    {new Date(Number(market.account.endTs) * 1000).toUTCString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Market PDA</span>
                  <span className="font-mono text-ink">
                    {marketId.slice(0, 6)}...{marketId.slice(-4)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Pool Liquidity</span>
                  <span className="font-mono text-ink">${liqUsd.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Open Interest</span>
                  <span className="font-mono text-ink">
                    ${((st.x + st.y) / 2_000_000).toFixed(2)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {allMarkets.length > 0 && (
            <div className="rounded-xl border border-border bg-panel p-5 space-y-3">
              <h3 className="text-sm font-semibold text-ink">Related Markets</h3>
              <div className="divide-y divide-border">
                {allMarkets.map((m) => {
                  const addr = m.publicKey.toBase58();
                  const mTitle = decodeMarketName(m.account.name as any, addr.slice(0, 8));
                  const mSt = marketState(m.account);
                  const mPct = Math.round((mSt.x / Math.max(mSt.x + mSt.y, 1)) * 100);
                  return (
                    <button
                      key={addr}
                      type="button"
                      onClick={() => window.location.assign(`/outcomes/${addr}`)}
                      className="flex w-full cursor-pointer items-center justify-between py-2.5 text-left text-xs hover:bg-hover/40 px-1 rounded"
                    >
                      <span className="font-medium text-ink truncate pr-4">{mTitle}</span>
                      <span className="font-mono text-mint shrink-0">{mPct}% ↗</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(yesBal > 0.001 || noBal > 0.001) && (
            <Card className="border-border bg-panel p-5">
              <h3 className="text-sm font-semibold text-ink">Your Position</h3>
              <div className="mt-3 flex flex-wrap gap-3">
                {yesBal > 0.001 && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSellOrClaim("yes")}
                    className="cursor-pointer rounded-lg border border-mint/40 bg-mint/10 px-4 py-2 text-xs font-semibold text-mint"
                  >
                    {st.resolved ? `Claim YES (${yesBal.toFixed(2)})` : `Sell ${yesBal.toFixed(2)} YES`}
                  </button>
                )}
                {noBal > 0.001 && (
                  <Button
                    variant="danger"
                    size="md"
                    disabled={submitting}
                    onClick={() => handleSellOrClaim("no")}
                  >
                    {st.resolved ? `Claim NO (${noBal.toFixed(2)})` : `Sell ${noBal.toFixed(2)} NO`}
                  </Button>
                )}
              </div>
            </Card>
          )}
        </div>

        <div className="lg:col-span-4">
          <OutcomeTradeCard
            title={title}
            badge={badge}
            side={side}
            onChangeSide={setSide}
            yesPct={yesPct}
            noPct={noPct}
            amountMusdc={amountMusdc}
            onChangeAmountMusdc={setAmountMusdc}
            availableMusdc={liqUsd}
            payoutUsd={quote ? quote.out / 1_000_000 : 0}
            isClosed={isClosed}
            resolved={st.resolved}
            submitting={submitting}
            onSubmit={async (opts) => {
              if (opts?.tradeTab === "sell") {
                await handleSellOrClaim(side);
                return;
              }
              if (opts?.orderType === "Limit") {
                if (submitting) return;
                setSubmitting(true);
                try {
                  const activeKp = await ensureTradingKeypair(
                    wallet.publicKey?.toBase58() || "",
                    wallet.signMessage
                  );
                  bumpSessionVersion();
                  const tx = await buildPlaceConditionalOrderTx({
                    connection,
                    owner: activeKp.publicKey,
                    orderId: BigInt(Date.now()),
                    orderType: "limit",
                    side: side === "yes" ? "long" : "short",
                    sizeLamports: BigInt(Math.max(10_000_000, Math.round(amountMusdc * 1_000_000))),
                    triggerPriceUsd: (opts.limitCents ?? yesPct) / 100,
                    executeImmediately: false,
                  });
                  tx.sign(activeKp);
                  const sig = await connection.sendRawTransaction(tx.serialize());
                  await connection.confirmTransaction(sig, "confirmed");
                  showToast({
                    variant: "success",
                    title: "Limit Outcome Order Placed",
                    message: `Placed ${side.toUpperCase()} Limit @ ${(opts.limitCents ?? yesPct).toFixed(1)}¢ on-chain.`,
                    explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
                  });
                  await loadDetail();
                } catch (err: any) {
                  showToast({
                    variant: "error",
                    title: "Limit Order Failed",
                    message: err?.message || "Failed to place limit order",
                  });
                } finally {
                  setSubmitting(false);
                }
                return;
              }
              await handleBuy();
            }}
          />
        </div>
      </div>
    </div>
  );
}
