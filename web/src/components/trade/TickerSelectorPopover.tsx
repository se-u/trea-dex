import React, { useEffect, useMemo, useState } from "react";
import { SearchIcon, TokenBadge } from "../ui/Icons";

export interface TickerOption {
  symbol: string;
  pair: string;
  badge: string;
  category: "Crypto" | "Outcomes";
  leverageLabel: string;
  venue: string;
}

const DEFAULT_TICKERS: TickerOption[] = [
  { symbol: "SOL", pair: "SOLUSDT", badge: "sol", category: "Crypto", leverageLabel: "20x", venue: "Velocity" },
  { symbol: "BTC", pair: "BTCUSDT", badge: "btc", category: "Crypto", leverageLabel: "20x", venue: "Velocity" },
  { symbol: "ETH", pair: "ETHUSDT", badge: "eth", category: "Crypto", leverageLabel: "20x", venue: "Velocity" },
];

const PRIMARY_TABS = ["Favorites", "All", "Futures", "Prediction"] as const;
type PrimaryTab = (typeof PRIMARY_TABS)[number];

const CATEGORIES = ["All markets", "Top", "Crypto", "Outcomes"] as const;
type CategoryFilter = (typeof CATEGORIES)[number];

interface TickerSelectorPopoverProps {
  open: boolean;
  currentSymbol: string;
  outcomeOptions?: TickerOption[];
  onClose: () => void;
  onSelect: (symbol: string) => void;
}

export function TickerSelectorPopover({
  open,
  currentSymbol,
  outcomeOptions = [],
  onClose,
  onSelect,
}: TickerSelectorPopoverProps) {
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<PrimaryTab>("All");
  const [activeCat, setActiveCat] = useState<CategoryFilter>("All markets");
  const [favorites, setFavorites] = useState<string[]>(["SOL"]);
  const [sortAsc, setSortAsc] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const toggleFav = (e: React.MouseEvent, symbol: string) => {
    e.stopPropagation();
    setFavorites((prev) =>
      prev.includes(symbol) ? prev.filter((s) => s !== symbol) : [...prev, symbol]
    );
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const allItems = [...DEFAULT_TICKERS, ...outcomeOptions];
    const list = allItems.filter((item) => {
      if (activeTab === "Favorites" && !favorites.includes(item.symbol)) return false;
      if (activeTab === "Futures" && item.category !== "Crypto") return false;
      if (activeTab === "Prediction" && item.category !== "Outcomes") return false;
      if (activeCat === "Crypto" && item.category !== "Crypto") return false;
      if (activeCat === "Outcomes" && item.category !== "Outcomes") return false;
      if (activeCat === "Top" && item.category !== "Crypto") return false;
      if (!q) return true;
      return (
        item.symbol.toLowerCase().includes(q) ||
        item.pair.toLowerCase().includes(q) ||
        item.venue.toLowerCase().includes(q)
      );
    });
    if (sortAsc) {
      return [...list].sort((a, b) => a.symbol.localeCompare(b.symbol));
    }
    return list;
  }, [query, activeTab, activeCat, favorites, sortAsc, outcomeOptions]);

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} aria-hidden="true" />
      <div className="absolute left-0 top-full z-50 mt-1 w-[min(720px,92vw)] rounded-b-2xl border border-white/10 bg-[#141414] text-xs text-white shadow-2xl select-none">
        {/* Search Input */}
        <div className="p-3 pb-2">
          <div className="flex items-center gap-2 rounded-lg bg-[#1e1e1e] px-3 py-2 text-[#8a8a8a]">
            <SearchIcon size={14} />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              className="w-full bg-transparent text-xs text-white placeholder-[#666] outline-none"
            />
          </div>
        </div>

        {/* Primary Tabs + Sort */}
        <div className="flex items-center justify-between border-b border-white/[0.07] px-3">
          <div className="flex items-center gap-5">
            {PRIMARY_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`cursor-pointer border-b-2 py-2 text-xs font-medium transition ${
                  activeTab === tab
                    ? "border-[#e6c79c] text-white"
                    : "border-transparent text-[#7a7a7a] hover:text-white"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setSortAsc((s) => !s)}
            className="inline-flex cursor-pointer items-center gap-1 rounded bg-[#1e1e1e] px-2.5 py-1 text-[11px] text-[#a3a3a3] hover:text-white"
          >
            <span>Sort{sortAsc ? " A-Z" : ""}</span>
            <svg className="h-2.5 w-2.5" viewBox="0 0 10 6" fill="currentColor" aria-hidden="true">
              <path d="M0 0h10L5 6z" />
            </svg>
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto px-3 py-2.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCat(cat)}
              className={`cursor-pointer whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                activeCat === cat
                  ? "bg-[#262626] text-white"
                  : "text-[#7a7a7a] hover:text-white"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Table Header */}
        <div className="grid grid-cols-12 px-3 py-1.5 text-[11px] text-[#6e6e6e]">
          <div className="col-span-6">Symbols</div>
          <div className="col-span-3 text-right">Category</div>
          <div className="col-span-3 text-right">Venue</div>
        </div>

        {/* Market Rows */}
        <div className="max-h-72 overflow-y-auto pb-2">
          {filtered.map((item) => {
            const isFav = favorites.includes(item.symbol);
            const isSelected = currentSymbol
              .toUpperCase()
              .startsWith(item.symbol.replace(/x$/i, "").toUpperCase());
            return (
              <div
                key={item.symbol}
                onClick={() => {
                  onSelect(item.symbol);
                  onClose();
                }}
                className={`grid cursor-pointer grid-cols-12 items-center px-3 py-2 transition hover:bg-white/[0.04] ${
                  isSelected ? "bg-white/[0.03]" : ""
                }`}
              >
                <div className="col-span-6 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={(e) => toggleFav(e, item.symbol)}
                    className="cursor-pointer text-[#555] hover:text-[#e6c79c]"
                    aria-label={`Favorite ${item.symbol}`}
                  >
                    <svg
                      className="h-3.5 w-3.5"
                      viewBox="0 0 24 24"
                      fill={isFav ? "#e6c79c" : "none"}
                      stroke={isFav ? "#e6c79c" : "currentColor"}
                      strokeWidth="1.8"
                    >
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                    </svg>
                  </button>
                  <TokenBadge symbol={item.badge} size={20} />
                  <div>
                    <p className="font-medium text-white">{item.pair}</p>
                    <span className="rounded bg-white/10 px-1 py-0.5 text-[10px] text-[#8a8a8a]">
                      {item.leverageLabel}
                    </span>
                  </div>
                </div>
                <div className="col-span-3 text-right text-[#d4d4d4]">
                  {item.category}
                </div>
                <div className="col-span-3 text-right font-mono text-[11px] text-[#d4d4d4]">
                  {item.venue}
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="px-3 py-6 text-center text-xs text-[#7a7a7a]">
              No matching markets found.
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.07] px-3 py-2 text-[11px] text-[#7a7a7a]">
          <span>Click a market to switch</span>
          <span className="font-mono">Esc Close</span>
        </div>
      </div>
    </>
  );
}
