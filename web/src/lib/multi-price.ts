import { PYTH_FEEDS } from "../config";
import type { OrderBookRow } from "../components/trade/OrderBookPanel";
import type { CoinGeckoPerpBook } from "./coingecko";

export type PriceSourceName = "pyth" | "velocity" | "coingecko";

export interface PriceQuote {
  source: PriceSourceName;
  price: number;
  confidenceUsd?: number;
  timestampMs?: number;
}

export interface CompositePriceOptions {
  prevPrice?: number;
  maxSourceDeviationPct?: number;
  maxTickJumpPct?: number;
  maxAgeMs?: number;
  nowMs?: number;
}

export interface CompositePriceResult {
  price: number;
  medianPrice: number;
  confidenceUsd: number;
  usedSources: PriceSourceName[];
  rejectedSources: Array<{ source: PriceSourceName; price: number; reason: string }>;
  spikeClamped: boolean;
}

const SOURCE_WEIGHTS: Record<PriceSourceName, number> = {
  pyth: 0.45,
  velocity: 0.35,
  coingecko: 0.2,
};

function computeMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

/**
 * Combines multiple price feeds using median anchoring + outlier rejection
 * so a single stale or spiky feed cannot distort execution or orderbook prices.
 */
export function calculateCompositePrice(
  quotes: PriceQuote[],
  options: CompositePriceOptions = {}
): CompositePriceResult | null {
  const {
    prevPrice,
    maxSourceDeviationPct = 1.5,
    maxTickJumpPct = 2.5,
    maxAgeMs = 60_000,
    nowMs = Date.now(),
  } = options;

  const rejectedSources: CompositePriceResult["rejectedSources"] = [];
  const valid: PriceQuote[] = [];

  for (const q of quotes) {
    if (!Number.isFinite(q.price) || q.price <= 0) {
      rejectedSources.push({ source: q.source, price: q.price, reason: "invalid" });
      continue;
    }
    if (q.timestampMs !== undefined && nowMs - q.timestampMs > maxAgeMs) {
      rejectedSources.push({ source: q.source, price: q.price, reason: "stale" });
      continue;
    }
    valid.push(q);
  }

  if (valid.length === 0) return null;

  const medianPrice = computeMedian(valid.map((q) => q.price));

  const healthy: PriceQuote[] = [];
  for (const q of valid) {
    const devPct = (Math.abs(q.price - medianPrice) / medianPrice) * 100;
    if (valid.length >= 2 && devPct > maxSourceDeviationPct) {
      rejectedSources.push({
        source: q.source,
        price: q.price,
        reason: `outlier_${devPct.toFixed(2)}%`,
      });
      continue;
    }
    healthy.push(q);
  }

  const active = healthy.length > 0 ? healthy : valid;
  let totalWeight = 0;
  let weightedSum = 0;
  for (const q of active) {
    const w = SOURCE_WEIGHTS[q.source] ?? 0.25;
    totalWeight += w;
    weightedSum += q.price * w;
  }

  let price = totalWeight > 0 ? weightedSum / totalWeight : medianPrice;
  let spikeClamped = false;

  // Guard against sudden single-tick jumps unless at least 2 independent sources agree
  if (prevPrice && prevPrice > 0 && active.length < 2) {
    const jumpPct = (Math.abs(price - prevPrice) / prevPrice) * 100;
    if (jumpPct > maxTickJumpPct) {
      const maxDelta = prevPrice * (maxTickJumpPct / 100);
      price = price > prevPrice ? prevPrice + maxDelta : prevPrice - maxDelta;
      spikeClamped = true;
    }
  }

  const confValues = active
    .map((q) => q.confidenceUsd)
    .filter((c): c is number => typeof c === "number" && Number.isFinite(c) && c > 0);
  const confidenceUsd =
    confValues.length > 0
      ? confValues.reduce((a, b) => a + b, 0) / confValues.length
      : price * 0.0002;

  return {
    price,
    medianPrice,
    confidenceUsd,
    usedSources: active.map((q) => q.source),
    rejectedSources,
    spikeClamped,
  };
}

export interface PythProxyTick {
  asset: keyof typeof PYTH_FEEDS;
  price: number;
  confidenceUsd: number;
  publishTimeMs: number;
  callId: string;
}

export async function fetchPythProxyPrices(
  assets: Array<keyof typeof PYTH_FEEDS>
): Promise<Partial<Record<keyof typeof PYTH_FEEDS, PythProxyTick>>> {
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, "");
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!supabaseUrl || !anonKey || assets.length === 0) return {};

  const ids = assets.map((a) => PYTH_FEEDS[a].feedId);
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/pyth-proxy`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
      },
      body: JSON.stringify({ ids }),
    });
    if (!res.ok) return {};
    const payload = await res.json();
    const out: Partial<Record<keyof typeof PYTH_FEEDS, PythProxyTick>> = {};
    for (const item of payload?.data?.parsed || []) {
      const asset = assets.find((a) => PYTH_FEEDS[a].feedId === item.id);
      if (!asset || !item?.price) continue;
      const expo = Number(item.price.expo);
      const price = Number(item.price.price) * Math.pow(10, expo);
      const confidenceUsd = Number(item.price.conf) * Math.pow(10, expo);
      const publishTimeMs = Number(item.price.publish_time) * 1000;
      if (Number.isFinite(price) && price > 0) {
        out[asset] = {
          asset,
          price,
          confidenceUsd: Number.isFinite(confidenceUsd) ? confidenceUsd : 0,
          publishTimeMs,
          callId: String(payload?.callId || ""),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function subscribePythProxyStream(
  assets: Array<keyof typeof PYTH_FEEDS>,
  onTick: (tick: PythProxyTick) => void,
  onStatus?: (connected: boolean) => void
): () => void {
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, "");
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!supabaseUrl || !anonKey || assets.length === 0) {
    onStatus?.(false);
    return () => {};
  }

  let stopped = false;
  let controller: AbortController | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = async () => {
    if (stopped) return;
    controller = new AbortController();
    const params = new URLSearchParams({ stream: "1" });
    for (const a of assets) {
      params.append("ids[]", PYTH_FEEDS[a].feedId);
    }

    try {
      const res = await fetch(`${supabaseUrl}/functions/v1/pyth-proxy?${params.toString()}`, {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        throw new Error(`SSE HTTP ${res.status}`);
      }
      onStatus?.(true);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (!stopped) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const parsed = JSON.parse(jsonStr);
            for (const item of parsed?.parsed || []) {
              const asset = assets.find((a) => PYTH_FEEDS[a].feedId === item.id);
              if (!asset || !item?.price) continue;
              const expo = Number(item.price.expo);
              const price = Number(item.price.price) * Math.pow(10, expo);
              const confidenceUsd = Number(item.price.conf) * Math.pow(10, expo);
              const publishTimeMs = Number(item.price.publish_time) * 1000;
              if (Number.isFinite(price) && price > 0) {
                onTick({
                  asset,
                  price,
                  confidenceUsd: Number.isFinite(confidenceUsd) ? confidenceUsd : 0,
                  publishTimeMs,
                  callId: "pyth-sse",
                });
              }
            }
          } catch {
            // ignore malformed event chunk
          }
        }
      }
    } catch {
      // reconnect below
    } finally {
      onStatus?.(false);
      if (!stopped) {
        reconnectTimer = setTimeout(connect, 2000);
      }
    }
  };

  connect();

  return () => {
    stopped = true;
    onStatus?.(false);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    controller?.abort();
  };
}

export function buildOrderBookFromCompositePrice(params: {
  symbol: string;
  price: number;
  confidenceUsd?: number;
  nSigFigs?: number;
  volume24hUsd?: number;
  fundingRate?: number;
  openInterestUsd?: number;
  h24ChangePct?: number;
  callId?: string;
}): CoinGeckoPerpBook {
  const {
    symbol,
    price,
    confidenceUsd = 0,
    nSigFigs = 4,
    volume24hUsd = 0,
    fundingRate = 0,
    openInterestUsd = 0,
    h24ChangePct = 0,
    callId = "",
  } = params;

  const minHalfSpread = price >= 10000 ? 1.5 : price >= 1000 ? 0.25 : 0.01;
  const halfSpread = Math.max(confidenceUsd * 0.5, minHalfSpread);
  const baseStep =
    price >= 10000 ? 5 : price >= 1000 ? 1 : price >= 100 ? 0.1 : 0.02;
  const tickStep =
    nSigFigs >= 5
      ? Number((baseStep * 0.5).toFixed(3))
      : nSigFigs <= 3
      ? baseStep * 5
      : baseStep;
  const decimals = nSigFigs >= 5 ? 3 : 2;
  const baseDepth = Math.max(0.35, volume24hUsd > 0 ? volume24hUsd / 50_000_000 : 1.2);
  const phase = Math.floor(Date.now() / 1800) % 7;

  const asks: OrderBookRow[] = [];
  let askCum = 0;
  for (let i = 0; i < 12; i++) {
    const level = i + 1;
    const lvlPrice = Number((price + halfSpread + (level - 1) * tickStep).toFixed(decimals));
    const wave = 0.92 + ((level * 7 + phase) % 5) * 0.04;
    const size = Number((baseDepth * (0.7 + level * 0.12) * wave).toFixed(3));
    askCum = Number((askCum + size).toFixed(2));
    asks.push({ price: lvlPrice, size, total: askCum });
  }
  asks.reverse();

  const bids: OrderBookRow[] = [];
  let bidCum = 0;
  for (let i = 0; i < 12; i++) {
    const level = i + 1;
    const lvlPrice = Number((price - halfSpread - (level - 1) * tickStep).toFixed(decimals));
    const wave = 0.92 + ((level * 5 + phase) % 5) * 0.04;
    const size = Number((baseDepth * (0.7 + level * 0.12) * wave).toFixed(3));
    bidCum = Number((bidCum + size).toFixed(2));
    bids.push({ price: lvlPrice, size, total: bidCum });
  }

  return {
    callId,
    symbol,
    lastPrice: price,
    indexPrice: price,
    fundingRate,
    openInterestUsd,
    volume24hUsd,
    h24ChangePct,
    spreadUsd: Number((halfSpread * 2).toFixed(decimals)),
    asks,
    bids,
  };
}
