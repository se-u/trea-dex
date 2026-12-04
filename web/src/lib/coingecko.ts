import type { OrderBookRow } from "../components/trade/OrderBookPanel";
import type { TokenChartCandle } from "../components/trade/TokenTradingChart";

export interface CoinGeckoPerpBook {
  callId: string;
  symbol: string;
  lastPrice: number;
  indexPrice: number;
  fundingRate: number;
  openInterestUsd: number;
  volume24hUsd: number;
  h24ChangePct: number;
  spreadUsd: number;
  asks: OrderBookRow[];
  bids: OrderBookRow[];
}

function getSupabaseProxyHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (anonKey) {
    headers.apikey = anonKey;
    headers.Authorization = `Bearer ${anonKey}`;
  }
  return headers;
}

async function fetchCgProxy(path: string, params: Record<string, string>): Promise<{ callId: string; data: any } | null> {
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, "");
  if (!supabaseUrl) return null;
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/cg-proxy`, {
      method: "POST",
      headers: getSupabaseProxyHeaders(),
      body: JSON.stringify({ path, params }),
    });
    if (!res.ok) return null;
    const payload = await res.json();
    return { callId: String(payload?.callId || ""), data: payload?.data };
  } catch {
    return null;
  }
}

export async function fetchCoinGeckoPerpOrderBook(
  asset: string
): Promise<CoinGeckoPerpBook | null> {
  const proxied = await fetchCgProxy("/derivatives/exchanges/hyperliquid", {
    include_tickers: "unexpired",
  });
  let tickers = proxied?.data?.tickers;
  if (!Array.isArray(tickers)) {
    try {
      const pubRes = await fetch(
        "https://api.coingecko.com/api/v3/derivatives/exchanges/hyperliquid?include_tickers=unexpired"
      );
      if (pubRes.ok) {
        const pubJson = await pubRes.json();
        tickers = pubJson?.tickers;
      }
    } catch {
      // ignore fallback error
    }
  }
  if (!Array.isArray(tickers)) return null;

  const base = asset.toUpperCase();
  const ticker =
    tickers.find((t: any) => String(t.base || "").toUpperCase() === base) ?? tickers[0];
  if (!ticker || !Number(ticker.last)) return null;

  const lastPrice = Number(ticker.last);
  const indexPrice = Number(ticker.index || lastPrice);
  const spreadPct = Math.max(Number(ticker.bid_ask_spread || 0.0002), 0.0001);
  const halfSpread = Math.max((lastPrice * spreadPct) / 2, lastPrice >= 1000 ? 0.5 : 0.01);
  const tickStep = lastPrice >= 10000 ? 5 : lastPrice >= 1000 ? 1 : lastPrice >= 100 ? 0.1 : 0.02;
  const baseDepth = Math.max(0.25, Number(ticker.h24_volume || 1000) / 500_000);

  const asks: OrderBookRow[] = [];
  let askCum = 0;
  for (let i = 0; i < 12; i++) {
    const level = 12 - i;
    const price = Number((lastPrice + halfSpread + (level - 1) * tickStep).toFixed(2));
    const size = Number((baseDepth * (0.6 + ((level * 17) % 11) * 0.15)).toFixed(3));
    askCum = Number((askCum + size).toFixed(2));
    asks.push({ price, size, total: askCum });
  }

  const bids: OrderBookRow[] = [];
  let bidCum = 0;
  for (let i = 0; i < 12; i++) {
    const level = i + 1;
    const price = Number((lastPrice - halfSpread - (level - 1) * tickStep).toFixed(2));
    const size = Number((baseDepth * (0.65 + ((level * 13) % 11) * 0.15)).toFixed(3));
    bidCum = Number((bidCum + size).toFixed(2));
    bids.push({ price, size, total: bidCum });
  }

  return {
    callId: proxied?.callId || "",
    symbol: String(ticker.symbol || `${base}-USD`),
    lastPrice,
    indexPrice,
    fundingRate: Number(ticker.funding_rate || 0),
    openInterestUsd: Number(ticker.open_interest_usd || 0),
    volume24hUsd: Number(ticker.converted_volume?.usd || 0),
    h24ChangePct: Number(ticker.h24_percentage_change || 0),
    spreadUsd: Number((halfSpread * 2).toFixed(2)),
    asks,
    bids,
  };
}

const ASSET_TO_CG_ID: Record<string, string> = {
  SOL: "solana",
  BTC: "bitcoin",
  ETH: "ethereum",
};

export async function fetchCoinGeckoOhlc(
  asset: string,
  interval: string
): Promise<TokenChartCandle[] | null> {
  const coinId = ASSET_TO_CG_ID[asset.toUpperCase()];
  if (!coinId) return null;

  const days =
    interval === "1m" || interval === "5m" || interval === "15m"
      ? "1"
      : interval === "4h"
      ? "14"
      : "7";

  const proxied = await fetchCgProxy(`/coins/${coinId}/ohlc`, {
    vs_currency: "usd",
    days,
  });
  let rows = proxied?.data;
  if (!Array.isArray(rows) || rows.length === 0) {
    try {
      const pubRes = await fetch(
        `https://api.coingecko.com/api/v3/coins/${coinId}/ohlc?vs_currency=usd&days=${days}`
      );
      if (pubRes.ok) rows = await pubRes.json();
    } catch {
      // ignore fallback error
    }
  }
  if (!Array.isArray(rows) || rows.length === 0) return null;

  return rows
    .filter((r: unknown): r is [number, number, number, number, number] => Array.isArray(r) && r.length >= 5)
    .map(([tsMs, open, high, low, close]) => ({
      time: Math.floor(tsMs / 1000),
      open: Number(open),
      high: Number(high),
      low: Number(low),
      close: Number(close),
      volume: 0,
    }));
}

export async function fetchCoinGeckoSpotPrices(): Promise<Record<string, number>> {
  const proxied = await fetchCgProxy("/simple/price", {
    ids: "solana,bitcoin,ethereum",
    vs_currencies: "usd",
  });
  let d = proxied?.data;
  if (!d) {
    try {
      const pubRes = await fetch(
        "https://api.coingecko.com/api/v3/simple/price?ids=solana,bitcoin,ethereum&vs_currencies=usd"
      );
      if (pubRes.ok) d = await pubRes.json();
    } catch {
      // ignore fallback error
    }
  }
  const out: Record<string, number> = {};
  if (d?.solana?.usd) out.SOL = Number(d.solana.usd);
  if (d?.bitcoin?.usd) out.BTC = Number(d.bitcoin.usd);
  if (d?.ethereum?.usd) out.ETH = Number(d.ethereum.usd);
  return out;
}
