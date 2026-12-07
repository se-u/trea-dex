const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// trea_core: permit + vault + conditional-order program (programs/trea-core).
const PROGRAM_ID = "E42yC9FK9ZJyJthH83f3TodsUGQDVGT5nV8gYbQZK5tE";

const ASSETS = {
  SOL: {
    pythId: "0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
    cgId: "solana",
  },
  BTC: {
    pythId: "0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
    cgId: "bitcoin",
  },
  ETH: {
    pythId: "0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
    cgId: "ethereum",
  },
} as const;

type AssetKey = keyof typeof ASSETS;
type PriceSourceName = "pyth" | "coingecko";

interface PriceQuote {
  source: PriceSourceName;
  price: number;
  timestampMs?: number;
}

function computeMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function calculateCompositePrice(quotes: PriceQuote[], maxSourceDeviationPct = 1.5) {
  const nowMs = Date.now();
  const valid: PriceQuote[] = [];
  const rejected: Array<{ source: PriceSourceName; price: number; reason: string }> = [];

  for (const q of quotes) {
    if (!Number.isFinite(q.price) || q.price <= 0) {
      rejected.push({ source: q.source, price: q.price, reason: "invalid" });
      continue;
    }
    if (q.timestampMs !== undefined && nowMs - q.timestampMs > 60_000) {
      rejected.push({ source: q.source, price: q.price, reason: "stale" });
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
      rejected.push({ source: q.source, price: q.price, reason: `outlier_${devPct.toFixed(2)}%` });
      continue;
    }
    healthy.push(q);
  }

  const active = healthy.length > 0 ? healthy : valid;
  const weights: Record<PriceSourceName, number> = { pyth: 0.65, coingecko: 0.35 };
  let totalWeight = 0;
  let weightedSum = 0;
  for (const q of active) {
    const w = weights[q.source];
    totalWeight += w;
    weightedSum += q.price * w;
  }

  return {
    price: Number((totalWeight > 0 ? weightedSum / totalWeight : medianPrice).toFixed(4)),
    medianPrice: Number(medianPrice.toFixed(4)),
    usedSources: active.map((q) => q.source),
    rejectedSources: rejected,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    const pythKey =
      Deno.env.get("PYTH_HERMES_API_KEY") ||
      Deno.env.get("HERMES_API_KEY") ||
      "";
    const cgKey = Deno.env.get("COINGECKO_API_KEY") || "";
    const pythBase = (
      Deno.env.get("PYTH_HERMES_BASE_URL") || "https://hermes.pyth.network"
    ).replace(/\/+$/, "");

    const pythUrl =
      `${pythBase}/v2/updates/price/latest?` +
      Object.values(ASSETS)
        .map((a) => `ids[]=${a.pythId}`)
        .join("&");

    const [pythRes, cgRes] = await Promise.all([
      fetch(pythUrl, {
        headers: pythKey
          ? { accept: "application/json", Authorization: `Bearer ${pythKey}` }
          : { accept: "application/json" },
      }).catch(() => null),
      cgKey
        ? fetch(
            "https://pro-api.coingecko.com/api/v3/simple/price?ids=solana,bitcoin,ethereum&vs_currencies=usd",
            { headers: { accept: "application/json", "x-cg-pro-api-key": cgKey } }
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    const pythJson = pythRes && pythRes.ok ? await pythRes.json().catch(() => ({})) : {};
    const cgJson = cgRes && cgRes.ok ? await cgRes.json().catch(() => ({})) : {};

    const pythByAsset: Partial<Record<AssetKey, { price: number; timestampMs: number }>> = {};
    for (const item of pythJson?.parsed || []) {
      const id = String(item?.id || "").replace(/^0x/, "");
      const asset = (Object.keys(ASSETS) as AssetKey[]).find(
        (k) => ASSETS[k].pythId.replace(/^0x/, "") === id
      );
      if (!asset || !item?.price) continue;
      const price = Number(item.price.price) * Math.pow(10, Number(item.price.expo));
      const timestampMs = Number(item.price.publish_time) * 1000;
      if (Number.isFinite(price) && price > 0) {
        pythByAsset[asset] = { price, timestampMs };
      }
    }

    const prices: Record<string, unknown> = {};
    for (const asset of Object.keys(ASSETS) as AssetKey[]) {
      const quotes: PriceQuote[] = [];
      const p = pythByAsset[asset];
      if (p) quotes.push({ source: "pyth", price: p.price, timestampMs: p.timestampMs });
      const cgPrice = Number(cgJson?.[ASSETS[asset].cgId]?.usd ?? 0);
      if (Number.isFinite(cgPrice) && cgPrice > 0) {
        quotes.push({ source: "coingecko", price: cgPrice });
      }
      prices[asset] = calculateCompositePrice(quotes);
    }

    return new Response(
      JSON.stringify({
        status: "ready",
        programId: PROGRAM_ID,
        pythParsedCount: Array.isArray(pythJson?.parsed) ? pythJson.parsed.length : 0,
        prices,
        checkedAt: new Date().toISOString(),
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: String(err instanceof Error ? err.message : err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
