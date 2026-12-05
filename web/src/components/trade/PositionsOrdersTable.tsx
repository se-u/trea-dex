import { useState } from "react";
import { Tabs } from "../ui";
import { decodeMarketName, type MarketListItem } from "../../lib/predictive";
import { type ActivePerpItem } from "../../lib/velocity-perps";
import { TokenBadge } from "../ui/Icons";
import { useAppStore } from "../../store/useAppStore";
import { type OrderHistoryItem } from "./PerpOrderHistoryCard";
import { OrderbookTable, TABLE_CONFIGS } from "./OrderbookTable";
import { SOLANA_RPC_URL } from "../../config";

export interface UserOutcomeItem {
  market: MarketListItem;
  yesBalance: number;
  noBalance: number;
  resolved: boolean;
}

interface PositionsOrdersTableProps {
  bottomTab: "balances" | "positions" | "orders" | "history" | "outcomes";
  onChangeBottomTab: (tab: "balances" | "positions" | "orders" | "history" | "outcomes") => void;
  filledPositions: ActivePerpItem[];
  openOrders: ActivePerpItem[];
  orderHistory?: OrderHistoryItem[];
  userOutcomes: UserOutcomeItem[];
  closingKey: string | null;
  fillingKey?: string | null;
  markPrice?: number;
  markPrices?: Record<string, number>;
  leverage?: number;
  freeVelocityUsdt?: number;
  walletConnected?: boolean;
  onCloseItem: (item: ActivePerpItem, key: string) => void;
  onFillItem?: (item: ActivePerpItem, key: string) => void;
  onOpenOutcome: (marketAddress: string) => void;
}

export function PositionsOrdersTable({
  bottomTab,
  onChangeBottomTab,
  filledPositions,
  openOrders,
  orderHistory = [],
  userOutcomes,
  closingKey,
  fillingKey,
  markPrice = 0,
  markPrices,
  leverage = 5,
  freeVelocityUsdt = 0,
  walletConnected = true,
  onCloseItem,
  onFillItem,
  onOpenOutcome,
}: PositionsOrdersTableProps) {
  const { walletBalance, agentWallet } = useAppStore();
  const [outcomeFilter, setOutcomeFilter] = useState<"Open" | "Settled">("Open");
  const filteredOutcomes = userOutcomes.filter((o) =>
    outcomeFilter === "Open" ? !o.resolved : o.resolved
  );

  return (
    <div className="border border-border bg-panel h-full rounded-xl">
      <Tabs
        variant="underline"
        className="px-3 gap-4.5 pt-3"
        value={bottomTab}
        onChange={onChangeBottomTab}
        items={[
          { value: "balances", label: "Balances" },
          { value: "positions", label: `Positions (${filledPositions.length})` },
          { value: "orders", label: `Open Orders (${openOrders.length})` },
          { value: "history", label: `Order History (${orderHistory.length})` },
          { value: "outcomes", label: `Outcomes (${userOutcomes.length})` },
        ]}
      />

      {!walletConnected ? (
        <div className="flex min-h-[220px] flex-col items-center justify-center py-8 text-[#d4d4d4]">
          <div className="relative flex items-center justify-center">
            <div className="absolute h-28 w-28 rounded-full bg-white/[0.03] blur-xl" />
            <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-white/[0.06] bg-[#161616] shadow-inner">
              <svg
                className="h-10 w-10 text-[#2e2e2e]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
                <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
              </svg>
            </div>
            <div className="absolute -bottom-2 -right-2 flex h-11 w-11 items-center justify-center rounded-full bg-panel">
              <svg
                className="h-9 w-9 text-[#c2a887]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="10.5" cy="10.5" r="6" />
                <path d="m20 20-5-5" />
              </svg>
            </div>
          </div>
          <p className="mt-6 text-lg font-normal tracking-tight text-[#d4d4d4]">
            Please connect a wallet first
          </p>
        </div>
      ) : (
        <>
          {bottomTab === "balances" && (
        <div className="grid grid-cols-1 gap-6 text-xs p-3 sm:grid-cols-2">
          <div>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
              Main Wallet
            </div>
            <div className="divide-y divide-border/70">
              <div className="flex items-center justify-between py-2">
                <div className="flex items-center gap-2">
                  <TokenBadge symbol="sol" size={18} />
                  <span className="font-medium text-ink">SOL</span>
                </div>
                <span className="font-mono text-ink">
                  {walletBalance ? walletBalance.sol.toFixed(4) : "0.0000"}
                </span>
              </div>
              <div className="flex items-center justify-between py-2">
                <div className="flex items-center gap-2">
                  <TokenBadge symbol="usdc" size={18} />
                  <span className="font-medium text-ink">USDC</span>
                </div>
                <span className="font-mono text-ink">
                  {walletBalance ? walletBalance.usdc.toFixed(2) : "0.00"}
                </span>
              </div>
              <div className="flex items-center justify-between py-2">
                <div className="flex items-center gap-2">
                  <TokenBadge symbol="usdt" size={18} />
                  <span className="font-medium text-ink">USDT</span>
                </div>
                <span className="font-mono text-ink">
                  {walletBalance?.usdt != null ? walletBalance.usdt.toFixed(2) : "0.00"}
                </span>
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted">
              <span>Trading Account</span>
              {agentWallet && (
                <span onClick={() => navigator.clipboard.writeText(agentWallet.agentAddress)} className="font-mono font-normal normal-case text-muted">
                  {agentWallet.agentAddress.slice(0, 4)}...{agentWallet.agentAddress.slice(-4)}
                </span>
              )}
            </div>
            <div className="divide-y divide-border/70">
              <div className="flex items-center justify-between py-2">
                <div className="flex items-center gap-2">
                  <TokenBadge symbol="sol" size={18} />
                  <span className="font-medium text-ink">SOL</span>
                </div>
                <span className="font-mono text-ink">
                  {agentWallet?.balance ? agentWallet.balance.sol.toFixed(4) : "0.0000"}
                </span>
              </div>
              <div className="flex items-center justify-between py-2">
                <div className="flex items-center gap-2">
                  <TokenBadge symbol="usdc" size={18} />
                  <span className="font-medium text-ink">USDC</span>
                </div>
                <span className="font-mono text-ink">
                  {(agentWallet?.splBalances?.usdc ?? 0).toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between py-2">
                <div className="flex items-center gap-2">
                  <TokenBadge symbol="usdt" size={18} />
                  <span className="font-medium text-ink">USDT</span>
                </div>
                <span className="font-mono text-ink">
                  {((agentWallet?.splBalances?.usdt ?? 0) + freeVelocityUsdt).toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {bottomTab === "positions" && (
        <OrderbookTable
          columns={TABLE_CONFIGS.positions.columns}
          emptyText={TABLE_CONFIGS.positions.emptyText}
          rows={filledPositions.map((item, idx) => {
            const key = `${item.kind}-${item.marketIndex}-${item.orderId ?? idx}`;
            const mPrice = markPrices?.[item.asset] ?? markPrice;
            const isLong = item.side === "long";
            const notional = item.entryNotionalUsd ?? item.sizeUnits * mPrice;
            const entryPriceUsd = (item as ActivePerpItem & { entryPriceUsd?: number }).entryPriceUsd;
            const entry =
              entryPriceUsd && entryPriceUsd > 0
                ? entryPriceUsd
                : item.sizeUnits > 0
                ? notional / item.sizeUnits
                : mPrice;
            const marginUsd = leverage > 0 ? notional / leverage : notional;
            const pnlUsd =
              mPrice > 0
                ? isLong
                  ? (mPrice - entry) * item.sizeUnits
                  : (entry - mPrice) * item.sizeUnits
                : 0;
            const roePct = marginUsd > 0 && mPrice > 0 ? (pnlUsd / marginUsd) * 100 : 0;
            const liqPrice = isLong
              ? Math.max(0, entry * (1 - 0.85 / Math.max(leverage, 1)))
              : entry * (1 + 0.85 / Math.max(leverage, 1));
            const pnlPos = pnlUsd >= 0;

            return {
              symbol: (
                <div className="flex items-center gap-2 font-sans">
                  <span
                    className={`inline-flex h-4 w-4 items-center justify-center rounded text-[10px] font-bold ${
                      isLong ? "bg-[#26a69a]/20 text-[#26a69a]" : "bg-[#ef5350]/20 text-[#ef5350]"
                    }`}
                  >
                    {isLong ? "B" : "S"}
                  </span>
                  <span className="font-semibold text-white">{item.asset}USDT</span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#a3a3a3]">
                    {item.marginMode ?? "Cross"} {leverage}x
                  </span>
                </div>
              ),
              size: (
                <span className={isLong ? "text-[#26a69a]" : "text-[#ef5350]"}>
                  {isLong ? "" : "-"}
                  {item.sizeUnits.toFixed(4)} {item.asset}
                </span>
              ),
              entryPrice: `$${entry.toFixed(2)}`,
              markPrice: mPrice > 0 ? `$${mPrice.toFixed(2)}` : "--",
              margin: `$${marginUsd.toFixed(2)}`,
              liqPrice: liqPrice > 0 ? `$${liqPrice.toFixed(2)}` : "--",
              unrealizedPnl: (
                <span className={pnlPos ? "text-[#26a69a]" : "text-[#ef5350]"}>
                  {pnlPos ? "+" : "-"}${Math.abs(pnlUsd).toFixed(2)} ({pnlPos ? "+" : ""}
                  {roePct.toFixed(2)}%)
                </span>
              ),
              action: (
                <button
                  type="button"
                  disabled={closingKey === key}
                  onClick={() => onCloseItem(item, key)}
                  className="cursor-pointer rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-white/20 disabled:opacity-50"
                >
                  {closingKey === key ? "Closing..." : "Close"}
                </button>
              ),
            };
          })}
        />
      )}

      {bottomTab === "orders" && (
        <OrderbookTable
          columns={TABLE_CONFIGS.openOrders.columns}
          emptyText={TABLE_CONFIGS.openOrders.emptyText}
          rows={openOrders.map((item, idx) => {
            const key = `${item.kind}-${item.marketIndex}-${item.orderId ?? idx}`;
            const isLong = item.side === "long";
            const entryPriceUsd = (item as ActivePerpItem & { entryPriceUsd?: number }).entryPriceUsd;
            const priceDisplay = entryPriceUsd ? `$${entryPriceUsd.toFixed(2)}` : "Market";
            const orderVal =
              item.entryNotionalUsd ??
              (entryPriceUsd ? entryPriceUsd * item.sizeUnits : 0);
            return {
              time: <span className="text-[#8a8a8a]">Active</span>,
              type: <span className="text-white">{entryPriceUsd ? "Limit" : "Market"}</span>,
              symbol: (
                <div className="flex items-center gap-1.5 font-sans">
                  <span className="font-semibold text-white">{item.asset}USDT</span>
                  <span className="rounded bg-white/10 px-1 py-0.5 text-[10px] text-[#a3a3a3]">
                    {item.marginMode ?? "Cross"}
                  </span>
                </div>
              ),
              side: (
                <span className={isLong ? "text-[#26a69a]" : "text-[#ef5350]"}>
                  {isLong ? "Buy/Long" : "Sell/Short"}
                </span>
              ),
              orderPrice: priceDisplay,
              totalAmount: `0.00 / ${item.sizeUnits.toFixed(4)} ${item.asset}`,
              orderValue: orderVal > 0 ? `$${orderVal.toFixed(2)}` : "--",
              triggerPrice: entryPriceUsd
                ? `Mark ${isLong ? "<=" : ">="} $${entryPriceUsd.toFixed(2)}`
                : "--",
              reduceOnly: <span className="text-[#8a8a8a]">No</span>,
              action: (
                <div className="inline-flex items-center gap-1.5">
                  {onFillItem && (
                    <button
                      type="button"
                      disabled={closingKey === key || fillingKey === key}
                      onClick={() => onFillItem(item, key)}
                      className="cursor-pointer rounded-md bg-[#26a69a]/20 px-2.5 py-1 text-[11px] font-semibold text-[#26a69a] transition hover:bg-[#26a69a]/30 disabled:opacity-50"
                    >
                      {fillingKey === key ? "Filling..." : "Fill"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={closingKey === key || fillingKey === key}
                    onClick={() => onCloseItem(item, key)}
                    className="cursor-pointer rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-white/20 disabled:opacity-50"
                  >
                    {closingKey === key ? "Canceling..." : "Cancel"}
                  </button>
                </div>
              ),
            };
          })}
        />
      )}

      {bottomTab === "history" && (
        <OrderbookTable
          columns={TABLE_CONFIGS.orderHistory.columns}
          emptyText={TABLE_CONFIGS.orderHistory.emptyText}
          rows={orderHistory.map((h) => {
            const isLong = h.side === "long";
            const txSig = (h as OrderHistoryItem & { txSignature?: string }).txSignature;
            const cluster = "";
            return {
              time: <span className="text-[#8a8a8a]">{h.timestamp}</span>,
              type: <span className="text-white">{h.orderType}</span>,
              symbol: <span className="font-sans font-semibold text-white">{h.asset}USDT</span>,
              side: (
                <span className={isLong ? "text-[#26a69a]" : "text-[#ef5350]"}>
                  {isLong ? "Buy/Long" : "Sell/Short"}
                </span>
              ),
              filledOrderPrice: `${h.avgPrice !== null ? `$${h.avgPrice.toFixed(2)}` : "-"} / ${
                h.limitPrice !== null ? `$${h.limitPrice.toFixed(2)}` : "Market"
              }`,
              filledTotalAmount: `${h.filledAmount.toFixed(4)} / ${h.totalAmount.toFixed(4)}`,
              reduceOnly: <span className="text-[#8a8a8a]">{h.reduceOnly ? "Yes" : "No"}</span>,
              statusOrderId: (
                <span className="rounded bg-white/10 px-2 py-0.5 text-[10.5px] text-white">
                  {h.status}
                </span>
              ),
              explorer: txSig ? (
                <a
                  href={`https://explorer.solana.com/tx/${txSig}${cluster}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#e6c79c] underline decoration-dashed underline-offset-2 hover:brightness-110"
                >
                  {txSig.slice(0, 6)}...
                </a>
              ) : (
                <span className="text-[#555]">--</span>
              ),
            };
          })}
        />
      )}

      {bottomTab === "outcomes" && (
        <OrderbookTable
          columns={TABLE_CONFIGS.records.columns}
          emptyText={`No ${outcomeFilter.toLowerCase()} outcome shares.`}
          subTabs={{
            items: ["Open", "Settled"],
            active: outcomeFilter,
            onChange: (t) => setOutcomeFilter(t as "Open" | "Settled"),
          }}
          rows={filteredOutcomes.map((item) => {
            const addr = item.market.publicKey.toBase58();
            const title = decodeMarketName(item.market.account.name as any, addr.slice(0, 8));
            return {
              symbol: <span className="font-sans font-medium text-white">{title}</span>,
              size: (
                <div className="flex items-center gap-3">
                  {item.yesBalance > 0.001 && (
                    <span className="text-[#26a69a]">YES {item.yesBalance.toFixed(2)}</span>
                  )}
                  {item.noBalance > 0.001 && (
                    <span className="text-[#ef5350]">NO {item.noBalance.toFixed(2)}</span>
                  )}
                </div>
              ),
              status: (
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    item.resolved
                      ? "bg-[#26a69a]/15 text-[#26a69a]"
                      : "bg-white/10 text-[#d4d4d4]"
                  }`}
                >
                  {item.resolved ? "RESOLVED" : "OPEN"}
                </span>
              ),
              action: (
                <button
                  type="button"
                  onClick={() => onOpenOutcome(addr)}
                  className="cursor-pointer rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-medium text-[#e6c79c] transition hover:bg-white/20"
                >
                  Open Outcome →
                </button>
              ),
            };
          })}
        />
      )}
        </>
      )}
    </div>
  );
}
