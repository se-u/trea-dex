import React, { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { getTradingKeypair, isSurfpoolRpc, touchTradingSession } from "../lib/tradingAccount";
import {
  assertTradingAccountSolBalance,
  InsufficientTradingSolError,
  MIN_PM_AMM_SOL_LAMPORTS,
  signAndSendTxWithKeypair,
} from "../lib/pmAmmExec";
import { useAppStore } from "../store/useAppStore";
import { SOLANA_RPC_URL } from "../config";
import {
  decodeMarketName,
  marketState,
  quoteSwap,
} from "../lib/predictive";
import { pmAmmKeys } from "../lib/queryKeys";
import {
  useChainNowQuery,
  usePmAmmClient,
  usePmAmmMarketDetailQuery,
  usePmAmmMarketRuleQuery,
  usePmAmmMarketsQuery,
  useTradingAccountBalancesQuery,
} from "../hooks/queries/usePmAmmQueries";
import {
  usePmAmmClaimWinningsMutation,
  usePmAmmSwapMutation,
  useTopUpTradingSolMutation,
} from "../hooks/mutations/usePmAmmMutations";
import { useToastStore } from "../store/useToastStore";
import { OutcomeProbabilityChart } from "../components/outcomes/OutcomeProbabilityChart";
import { OutcomeProbabilityChartSkeleton } from "../components/outcomes/OutcomeProbabilityChart.skeleton";
import { OutcomeTradeCard } from "../components/outcomes/OutcomeTradeCard";
import { OutcomeTradeCardSkeleton } from "../components/outcomes/OutcomeTradeCard.skeleton";
import { ReclaimVerifyPanel } from "../components/outcomes/ReclaimVerifyPanel";
import { buildPlaceConditionalOrderTx } from "../lib/trea-core";
import { deriveResolverAuthorityPda } from "../lib/trea-hedge";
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
  const agentWallet = useAppStore((s) => s.agentWallet);
  const ownerAddress = wallet.publicKey?.toBase58() || agentWallet?.ownerAddress || "";
  const connection = useMemo(() => new Connection(SOLANA_RPC_URL, "confirmed"), []);
  const tradingKeypair = useMemo(
    () => getTradingKeypair(ownerAddress),
    [ownerAddress, sessionVersion]
  );
  const client = usePmAmmClient(connection, tradingKeypair);
  const queryClient = useQueryClient();

  const { data: market = null, isLoading: loading } = usePmAmmMarketDetailQuery(client, marketId);
  const { data: marketRule = null } = usePmAmmMarketRuleQuery(connection, marketId);
  const { data: rawMarkets = [] } = usePmAmmMarketsQuery(client);
  const { data: chainNow } = useChainNowQuery(connection, { refetchInterval: 15_000 });
  const allMarkets = useMemo(
    () => rawMarkets.filter((m) => m.publicKey.toBase58() !== marketId).slice(0, 4),
    [rawMarkets, marketId]
  );
  const { data: balances } = useTradingAccountBalancesQuery(connection, tradingKeypair, market);

  const [side, setSide] = useState<"yes" | "no">(initialSide);
  const [tradeTab, setTradeTab] = useState<"buy" | "sell">("buy");
  const [amountMusdc, setAmountMusdc] = useState<number>(10);
  const [slippageBps, setSlippageBps] = useState<number>(500);
  const [solBalOverride, setSolBalOverride] = useState<number | null>(null);
  const [limitSubmitting, setLimitSubmitting] = useState(false);
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const showToast = useToastStore((s) => s.showToast);
  const clusterParam = "mainnet-beta";

  const swapMutation = usePmAmmSwapMutation();
  const claimMutation = usePmAmmClaimWinningsMutation();
  const topUpMutation = useTopUpTradingSolMutation();

  const yesBal = balances?.yesBal ?? 0;
  const noBal = balances?.noBal ?? 0;
  const tradingUsdcBal = balances?.tradingUsdcBal ?? null;
  const tradingSolBal = solBalOverride ?? balances?.tradingSolBal ?? null;
  const toppingUpSol = topUpMutation.isPending;
  const submitting = swapMutation.isPending || claimMutation.isPending || limitSubmitting;

  const invalidatePmAmm = () => queryClient.invalidateQueries({ queryKey: pmAmmKeys.all });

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
              className="cursor-pointer rounded-lg bg-mint px-4 py-2 text-xs font-bold text-surface"
            >
              Back to Outcomes
            </button>
          }
        />
      </div>
    );
  }

  const st = marketState(market.account, chainNow);
  const title = decodeMarketName(market.account.name as any, marketId.slice(0, 8));
  const badge = inferBadgeSymbol(title);
  const yesPct = Math.round(st.price * 100);
  const noPct = 100 - yesPct;
  const liqUsd = (st.x + st.y) / 2_000_000;
  const isClosed = st.resolved || st.expired;

  const quote = (() => {
    if (isClosed || amountMusdc <= 0) return null;
    try {
      const dir =
        tradeTab === "sell"
          ? side === "yes"
            ? "yesToUsdc"
            : "noToUsdc"
          : side === "yes"
            ? "usdcToYes"
            : "usdcToNo";
      return quoteSwap(market.account, dir, Math.round(amountMusdc * 1_000_000), chainNow);
    } catch {
      return null;
    }
  })();

  const priceImpactPct = (() => {
    if (!quote || quote.out <= 0) return null;
    const spot = side === "yes" ? st.price : 1 - st.price;
    if (spot <= 0) return null;
    const rawIn = Math.round(amountMusdc * 1_000_000);
    const netIn = rawIn * 0.98;
    const execPrice = tradeTab === "sell" ? quote.out / netIn : netIn / quote.out;
    if (execPrice <= 0) return null;
    const impact =
      tradeTab === "sell"
        ? ((spot - execPrice) / spot) * 100
        : ((execPrice - spot) / spot) * 100;
    return Math.max(0, impact);
  })();

  const resolveActiveTradingKeypair = async () => {
    if (!tradingKeypair) {
      throw new Error("Trading session locked. Click 'Establish Connection' first.");
    }
    touchTradingSession(ownerAddress);
    return tradingKeypair;
  };

  const handleTopUpSol = async () => {
    try {
      const activeKp = await resolveActiveTradingKeypair();
      const sig = await topUpMutation.mutateAsync({
        connection,
        tradingPubkey: activeKp.publicKey,
        mainWalletPubkey: wallet.publicKey ?? null,
        sendTransaction: wallet.sendTransaction,
        amountSol: 0.05,
      });
      setSolBalOverride(null);
      showToast({
        variant: "success",
        title: "Trading Account Funded",
        message: "Added SOL for gas & ATA rent to your Trading Account.",
        explorerUrl: isSurfpoolRpc() ? undefined : `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
      });
    } catch (err: any) {
      showToast({
        variant: "error",
        title: "Top Up Failed",
        message: err?.message || "Failed to top up SOL",
      });
    }
  };

  const handleBuy = async () => {
    if (!quote || isClosed || submitting) return;
    try {
      const activeKp = await resolveActiveTradingKeypair();
      const rawIn = Math.round(amountMusdc * 1_000_000);
      const minOut = Math.floor((quote.out * (10_000 - slippageBps)) / 10_000);
      const sig = await swapMutation.mutateAsync({
        connection,
        signer: activeKp,
        market: market.publicKey,
        marketAccount: market.account,
        direction: side === "yes" ? "usdcToYes" : "usdcToNo",
        amountInRaw: rawIn,
        minOutputRaw: minOut,
      });
      showToast({
        variant: "success",
        title: `Bought ${side.toUpperCase()}`,
        message: `Swapped ${amountMusdc} USDC into ${side.toUpperCase()} shares.`,
        explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
      });
    } catch (err: any) {
      if (err instanceof InsufficientTradingSolError) {
        setSolBalOverride(err.currentLamports / LAMPORTS_PER_SOL);
      }
      showToast({
        variant: "error",
        title: "Swap Failed",
        message: err?.message || "Swap failed",
      });
    }
  };

  const handleSellOrClaim = async (outcome: "yes" | "no", customShares?: number) => {
    if (submitting) return;
    try {
      const activeKp = await resolveActiveTradingKeypair();
      if (st.resolved) {
        const sig = await claimMutation.mutateAsync({
          connection,
          signer: activeKp,
          market: market.publicKey,
          collateralMint: market.account.collateralMint,
        });
        showToast({
          variant: "success",
          title: "Winnings Claimed",
          message: "Claimed resolved market winnings.",
          explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
        });
      } else {
        const bal = outcome === "yes" ? yesBal : noBal;
        const sellAmt = customShares !== undefined ? Math.min(customShares, bal) : bal;
        const rawIn = Math.floor(sellAmt * 1_000_000);
        if (rawIn <= 0) {
          throw new Error(`No ${outcome.toUpperCase()} shares available to sell.`);
        }
        const dir = outcome === "yes" ? "yesToUsdc" : "noToUsdc";
        const q = quoteSwap(market.account, dir, rawIn, chainNow);
        const minOut = Math.max(1, Math.floor((q.out * (10_000 - slippageBps)) / 10_000));
        const sig = await swapMutation.mutateAsync({
          connection,
          signer: activeKp,
          market: market.publicKey,
          marketAccount: market.account,
          direction: dir,
          amountInRaw: rawIn,
          minOutputRaw: minOut,
        });
        showToast({
          variant: "success",
          title: `Sold ${outcome.toUpperCase()}`,
          message: `Exited ${sellAmt.toFixed(2)} ${outcome.toUpperCase()} shares.`,
          explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
        });
      }
    } catch (err: any) {
      if (err instanceof InsufficientTradingSolError) {
        setSolBalOverride(err.currentLamports / LAMPORTS_PER_SOL);
      }
      showToast({
        variant: "error",
        title: "Exit / Claim Failed",
        message: err?.message || "Exit / Claim failed",
      });
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-4 py-6 text-ink">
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
        <StatusBadge variant={marketRule?.ruleKind === 2 ? "amber" : "mint"}>
          {marketRule?.ruleKind === 2 ? "zkTLS Reclaim Proof" : "Velocity Oracle"}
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
              onResolved={invalidatePmAmm}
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
                  <span className="text-muted">Resolver Authority PDA</span>
                  <a
                    href={`https://explorer.solana.com/address/${deriveResolverAuthorityPda(market.publicKey).toBase58()}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-mint hover:underline"
                  >
                    {deriveResolverAuthorityPda(market.publicKey).toBase58().slice(0, 6)}...
                    {deriveResolverAuthorityPda(market.publicKey).toBase58().slice(-4)}
                  </a>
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
            tradeTab={tradeTab}
            onChangeTradeTab={setTradeTab}
            amountMusdc={amountMusdc}
            onChangeAmountMusdc={setAmountMusdc}
            availableMusdc={tradingUsdcBal ?? liqUsd}
            availableYesShares={yesBal}
            availableNoShares={noBal}
            payoutUsd={quote ? quote.out / 1_000_000 : 0}
            priceImpactPct={priceImpactPct}
            slippageBps={slippageBps}
            onChangeSlippageBps={setSlippageBps}
            isClosed={isClosed}
            resolved={st.resolved}
            submitting={submitting}
            solWarning={
              tradingSolBal !== null && tradingSolBal < MIN_PM_AMM_SOL_LAMPORTS / LAMPORTS_PER_SOL
                ? {
                    message: `Low Trading Account SOL (${tradingSolBal.toFixed(4)} SOL). Top up at least 0.01 SOL for gas & ATA rent.`,
                    onTopUpSol: handleTopUpSol,
                    toppingUp: toppingUpSol,
                    ctaLabel: isSurfpoolRpc()
                      ? "Airdrop 1 SOL to Trading Account"
                      : "Top Up 0.05 SOL from Main Wallet",
                  }
                : null
            }
            onSubmit={async (opts) => {
              if (opts?.tradeTab === "sell") {
                await handleSellOrClaim(side, amountMusdc);
                return;
              }
              if (opts?.orderType === "Limit") {
                if (submitting) return;
                setLimitSubmitting(true);
                try {
                  const activeKp = await resolveActiveTradingKeypair();
                  await assertTradingAccountSolBalance(connection, activeKp.publicKey, 5_000_000);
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
                  const sig = await signAndSendTxWithKeypair(connection, tx, activeKp);
                  showToast({
                    variant: "success",
                    title: "Limit Outcome Order Placed",
                    message: `Placed ${side.toUpperCase()} Limit @ ${(opts.limitCents ?? yesPct).toFixed(1)}¢ on-chain.`,
                    explorerUrl: `https://explorer.solana.com/tx/${sig}?cluster=${clusterParam}`,
                  });
                  await invalidatePmAmm();
                } catch (err: any) {
                  showToast({
                    variant: "error",
                    title: "Limit Order Failed",
                    message: err?.message || "Failed to place limit order",
                  });
                } finally {
                  setLimitSubmitting(false);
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
