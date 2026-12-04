import React from "react";

interface OrderSideToggleProps {
  side: "long" | "short";
  onChangeSide: (side: "long" | "short") => void;
  className?: string;
}

export function OrderSideToggle({ side, onChangeSide, className = "" }: OrderSideToggleProps) {
  return (
    <div
      data-ui="order-side-toggle"
      className={`grid grid-cols-2 gap-1 rounded-lg border border-border bg-surface p-1 ${className}`.trim()}
    >
      <button
        type="button"
        onClick={() => onChangeSide("long")}
        className={`cursor-pointer rounded-md py-1.5 text-xs font-semibold transition-colors ${
          side === "long"
            ? "bg-mint text-surface ring-1 ring-mint/40"
            : "text-mint/90 hover:text-mint"
        }`}
      >
        Buy / Long
      </button>
      <button
        type="button"
        onClick={() => onChangeSide("short")}
        className={`cursor-pointer rounded-md py-1.5 text-xs font-semibold transition-colors ${
          side === "short"
            ? "bg-red text-surface ring-1 ring-red/40"
            : "text-red/90 hover:text-red"
        }`}
      >
        Sell / Short
      </button>
    </div>
  );
}

OrderSideToggle.displayName = "OrderSideToggle";
