import React from "react";

export interface TableColumnConfig {
  key: string;
  label: string;
  sortable?: boolean;
  dashed?: boolean;
  align?: "left" | "right";
}

interface OrderbookTableProps {
  columns: TableColumnConfig[];
  rows?: Array<Record<string, React.ReactNode>>;
  emptyText?: string;
  subTabs?: {
    items: string[];
    active: string;
    onChange: (tab: string) => void;
  };
}

export const TABLE_CONFIGS: Record<
  "openOrders" | "positions" | "records" | "orderHistory",
  { emptyText: string; columns: TableColumnConfig[] }
> = {
  openOrders: {
    emptyText: "No open orders",
    columns: [
      { key: "time", label: "Time" },
      { key: "type", label: "Type" },
      { key: "symbol", label: "Symbol" },
      { key: "side", label: "Side" },
      { key: "orderPrice", label: "Order price", align: "right" },
      { key: "totalAmount", label: "Filled / Total", align: "right" },
      { key: "orderValue", label: "Order value", align: "right" },
      { key: "triggerPrice", label: "Trigger price", align: "right" },
      { key: "reduceOnly", label: "Reduce only" },
      { key: "action", label: "Action", align: "right" },
    ],
  },
  positions: {
    emptyText: "No open positions",
    columns: [
      { key: "symbol", label: "Symbol", sortable: true },
      { key: "size", label: "Size", sortable: true, align: "right" },
      { key: "entryPrice", label: "Entry price", align: "right" },
      { key: "markPrice", label: "Mark price", align: "right" },
      { key: "margin", label: "Margin", sortable: true, align: "right" },
      { key: "liqPrice", label: "Liq. price", align: "right" },
      { key: "unrealizedPnl", label: "Unrealized PnL", sortable: true, dashed: true, align: "right" },
      { key: "action", label: "Action", align: "right" },
    ],
  },
  records: {
    emptyText: "No records",
    columns: [
      { key: "symbol", label: "Market", sortable: true },
      { key: "size", label: "Shares", sortable: true },
      { key: "status", label: "Status" },
      { key: "action", label: "Action", align: "right" },
    ],
  },
  orderHistory: {
    emptyText: "No orders in this range",
    columns: [
      { key: "time", label: "Time" },
      { key: "type", label: "Type" },
      { key: "symbol", label: "Symbol" },
      { key: "side", label: "Side" },
      { key: "filledOrderPrice", label: "Filled / Order price", align: "right" },
      { key: "filledTotalAmount", label: "Filled / Total amount", align: "right" },
      { key: "reduceOnly", label: "Reduce only" },
      { key: "statusOrderId", label: "Status / Order ID" },
      { key: "explorer", label: "Explorer", dashed: true, align: "right" },
    ],
  },
};

export function OrderbookTable({
  columns,
  rows = [],
  emptyText = "No records",
  subTabs,
}: OrderbookTableProps) {
  return (
    <div className="w-full select-none bg-[#0e0e0e] text-xs text-[#8a8a8a]">
      {subTabs && (
        <div className="mb-3 inline-flex rounded-lg border border-white/10 bg-[#141414] p-0.5">
          {subTabs.items.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => subTabs.onChange(tab)}
              className={`cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition ${
                subTabs.active === tab
                  ? "bg-[#242424] text-white"
                  : "text-[#7a7a7a] hover:text-white"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-max border-collapse text-left">
          <thead>
            <tr className="border-b border-white/5 text-[11px] font-normal text-[#8a8a8a]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`whitespace-nowrap px-2.5 py-2 font-normal ${
                    col.align === "right" ? "text-right" : "text-left"
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <span
                      className={
                        col.dashed ? "border-b border-dashed border-[#555] pb-0.5" : ""
                      }
                    >
                      {col.label}
                    </span>
                    {col.sortable && (
                      <svg
                        className="h-2.5 w-2.5 text-[#555]"
                        viewBox="0 0 10 14"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        <path d="M5 1L8.5 5H1.5L5 1ZM5 13L1.5 9H8.5L5 13Z" />
                      </svg>
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          {rows.length > 0 && (
            <tbody className="divide-y divide-white/5 font-mono text-[11.5px] text-white">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="transition-colors hover:bg-white/[0.03]">
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`whitespace-nowrap px-2.5 py-2.5 ${
                        col.align === "right" ? "text-right" : "text-left"
                      }`}
                    >
                      {row[col.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          )}
        </table>

        {rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12">
            <div className="relative flex items-center justify-center">
              <div className="absolute h-20 w-20 rounded-full bg-white/[0.03] blur-xl" />
              <div className="relative flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.06] bg-[#161616]">
                <svg
                  className="h-6 w-6 text-[#2e2e2e]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M7 8h10M7 12h7M7 16h4" />
                </svg>
              </div>
              <div className="absolute -bottom-1.5 -right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-[#0e0e0e]">
                <svg
                  className="h-5 w-5 text-[#c2a887]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <circle cx="10.5" cy="10.5" r="5.5" />
                  <path d="m19 19-4.5-4.5" />
                </svg>
              </div>
            </div>
            <p className="mt-4 text-sm text-[#d4d4d4]">{emptyText}</p>
          </div>
        )}
      </div>
    </div>
  );
}
