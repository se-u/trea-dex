import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface CallCitation {
  id: string;
  provider: "coingecko";
  endpoint: string;
  query_params: Record<string, string>;
  http_status: number;
  response_excerpt: unknown;
  fetched_at: string;
}

interface OnChainContext {
  perpPositions?: Array<{
    kind: string;
    asset: string;
    marketIndex: number;
    side: "long" | "short";
    sizeUnits: number;
    entryNotionalUsd?: number;
    orderId?: number;
  }>;
  pmMarkets?: Array<{
    pubkey: string;
    name: string;
    yesPrice: number;
    noPrice: number;
    secondsLeft: number;
    resolved: boolean;
  }>;
  oraclePrices?: Record<string, number>;
  fundingRates?: Record<string, number>;
  balances?: {
    sol?: number;
    mUsdc?: number;
    usdc?: number;
  };
}

export interface TicketPrefill {
  asset: "SOL" | "BTC" | "ETH";
  side: "long" | "short";
  leverage?: number;
  collateralUsdc?: number;
  hedgeAmountMusdc?: number;
  pmMarketPubkey?: string;
}

export type DecisionArtifact =
  | {
      type: "instrument_verdict";
      title: string;
      asset: string;
      spotPriceUsd: number;
      recommended: "perps" | "pm_amm" | "hybrid";
      perps: {
        roiPct: number;
        feePct: number;
        liquidationRisk: string;
        summary: string;
      };
      pmAmm: {
        roiPct: number;
        feePct: number;
        liquidationRisk: string;
        summary: string;
      };
      prefill?: TicketPrefill;
    }
  | {
      type: "hedge_payoff";
      title: string;
      asset: string;
      spotPriceUsd: number;
      leverage: number;
      collateralUsdc: number;
      hedgeStakeMusdc: number;
      scenarios: Array<{
        label: string;
        priceMovePct: number;
        targetPriceUsd: number;
        unhedgedPnlUsd: number;
        hedgedPnlUsd: number;
      }>;
      prefill?: TicketPrefill;
    }
  | {
      type: "edge_finder";
      title: string;
      asset: string;
      spotPriceUsd: number;
      markets: Array<{
        pubkey: string;
        name: string;
        strikeUsd: number | null;
        distancePct: number | null;
        yesOddsPct: number;
        noOddsPct: number;
        payoutMultiplier: number;
        secondsLeft: number;
      }>;
      prefill?: TicketPrefill;
    }
  | {
      type: "catalyst_matrix";
      title: string;
      events: Array<{
        pubkey: string;
        name: string;
        expiryLabel: string;
        yesOddsPct: number;
        noOddsPct: number;
        strategyOption: string;
      }>;
      prefill?: TicketPrefill;
    };

function extractStrikeFromName(name: string): number | null {
  const m = name.match(/\$\s*([\d,]+(?:\.\d+)?)/);
  if (!m) return null;
  const val = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(val) && val > 0 ? val : null;
}

function formatExpiryLabel(secondsLeft: number): string {
  if (secondsLeft <= 0) return "Expired";
  const hours = Math.floor(secondsLeft / 3600);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  const mins = Math.floor((secondsLeft % 3600) / 60);
  return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
}

function computeHedgeSimulation(params: {
  asset: "SOL" | "BTC" | "ETH";
  side: "long" | "short";
  entryPriceUsd: number;
  leverage: number;
  collateralUsdc: number;
  hedgeStakeMusdc: number;
  hedgeOdds: number;
}) {
  const lev = Math.max(1, Math.min(20, Number(params.leverage) || 5));
  const collateralUsdc = Math.max(1, Number(params.collateralUsdc) || 50);
  const entry = Math.max(0.01, Number(params.entryPriceUsd) || 150);
  const hedgeStake = Math.max(0, Number(params.hedgeStakeMusdc) || 10);
  const odds = Math.max(0.05, Math.min(0.95, Number(params.hedgeOdds) || 0.35));
  const notional = collateralUsdc * lev;
  const dir = params.side === "long" ? 1 : -1;
  const dumpMove = params.side === "long" ? -0.2 : 0.2;
  const pumpMove = params.side === "long" ? 0.2 : -0.2;
  const hedgePayoutNet = hedgeStake * (1 / odds - 1) * 0.98;

  const calcUnhedged = (move: number) => {
    const raw = notional * dir * move;
    return Math.round(Math.max(-collateralUsdc, raw) * 100) / 100;
  };

  const dumpUnhedged = calcUnhedged(dumpMove);
  const sideUnhedged = 0;
  const pumpUnhedged = calcUnhedged(pumpMove);

  return {
    leverage: lev,
    collateralUsdc,
    hedgeStakeMusdc: hedgeStake,
    scenarios: [
      {
        label: "Dump / Liq",
        priceMovePct: Math.round(dumpMove * 100),
        targetPriceUsd: Math.round(entry * (1 + dumpMove) * 100) / 100,
        unhedgedPnlUsd: dumpUnhedged,
        hedgedPnlUsd: Math.round((dumpUnhedged + hedgePayoutNet) * 100) / 100,
      },
      {
        label: "Sideways",
        priceMovePct: 0,
        targetPriceUsd: Math.round(entry * 100) / 100,
        unhedgedPnlUsd: sideUnhedged,
        hedgedPnlUsd: Math.round((sideUnhedged - hedgeStake) * 100) / 100,
      },
      {
        label: "Pump",
        priceMovePct: Math.round(pumpMove * 100),
        targetPriceUsd: Math.round(entry * (1 + pumpMove) * 100) / 100,
        unhedgedPnlUsd: pumpUnhedged,
        hedgedPnlUsd: Math.round((pumpUnhedged - hedgeStake) * 100) / 100,
      },
    ],
  };
}

async function fetchCg(
  cgKey: string,
  callId: string,
  endpoint: string,
  params: Record<string, string> = {}
): Promise<{ citation: CallCitation; data: unknown }> {
  const url = new URL(`https://pro-api.coingecko.com/api/v3${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url.toString(), {
    headers: { accept: "application/json", "x-cg-pro-api-key": cgKey },
  });
  const data = await res.json().catch(() => ({}));
  const excerpt = Array.isArray(data) ? data.slice(0, 5) : data;
  return {
    citation: {
      id: callId,
      provider: "coingecko",
      endpoint,
      query_params: params,
      http_status: res.status,
      response_excerpt: excerpt,
      fetched_at: new Date().toISOString(),
    },
    data,
  };
}

const GEMINI_TOOLS = [
  {
    functionDeclarations: [
      {
        name: "get_velocity_oracle_and_funding",
        description:
          "Read-only lookup of Velocity Oracle spot price, funding rate, and open perp positions for SOL, BTC, or ETH.",
        parameters: {
          type: "OBJECT",
          properties: {
            asset: { type: "STRING", enum: ["SOL", "BTC", "ETH"] },
          },
          required: ["asset"],
        },
      },
      {
        name: "get_pm_amm_pools_snapshot",
        description:
          "Read-only lookup of active pm-AMM prediction pools, YES/NO implied odds, payout multipliers, and expiry.",
        parameters: {
          type: "OBJECT",
          properties: {
            assetFilter: { type: "STRING", description: "Optional asset filter (SOL, BTC, ETH)" },
          },
        },
      },
      {
        name: "build_decision_artifact",
        description:
          "Builds a structured visual decision-support artifact (instrument_verdict, hedge_payoff, edge_finder, or catalyst_matrix) with optional PerpOrderTicket prefill parameters. Never executes any transaction.",
        parameters: {
          type: "OBJECT",
          properties: {
            artifactType: {
              type: "STRING",
              enum: ["instrument_verdict", "hedge_payoff", "edge_finder", "catalyst_matrix"],
            },
            asset: { type: "STRING", enum: ["SOL", "BTC", "ETH"] },
            side: { type: "STRING", enum: ["long", "short"] },
            leverage: { type: "NUMBER" },
            collateralUsdc: { type: "NUMBER" },
            hedgeStakeMusdc: { type: "NUMBER" },
          },
          required: ["artifactType"],
        },
      },
      {
        name: "get_coingecko_market_briefing",
        description: "Fetches live CoinGecko prices, top movers, and crypto news.",
        parameters: {
          type: "OBJECT",
          properties: {
            includeMovers: { type: "BOOLEAN" },
            includeNews: { type: "BOOLEAN" },
          },
        },
      },
    ],
  },
];

function resolveGeminiModel(requested?: string): string {
  if (requested === "gemini-2.5-flash-lite") return "gemini-2.5-flash-lite";
  if (requested === "gemini-2.5-flash") return "gemini-2.5-flash";
  return "gemini-2.5-flash";
}

function buildArtifactFromSnapshot(
  artifactType: DecisionArtifact["type"],
  rawParams: {
    asset: "SOL" | "BTC" | "ETH";
    side: "long" | "short";
    leverage: number;
    collateralUsdc: number;
    hedgeStakeMusdc: number;
  },
  ctx: OnChainContext
): DecisionArtifact {
  const params = {
    asset: rawParams.asset === "BTC" || rawParams.asset === "ETH" ? rawParams.asset : ("SOL" as const),
    side: rawParams.side === "short" ? ("short" as const) : ("long" as const),
    leverage: Math.min(20, Math.max(1, Number.isFinite(rawParams.leverage) ? rawParams.leverage : 5)),
    collateralUsdc: Math.min(10_000, Math.max(1, Number.isFinite(rawParams.collateralUsdc) ? rawParams.collateralUsdc : 25)),
    hedgeStakeMusdc: Math.min(5_000, Math.max(0, Number.isFinite(rawParams.hedgeStakeMusdc) ? rawParams.hedgeStakeMusdc : 0)),
  };
  const spot =
    ctx.oraclePrices?.[params.asset] ??
    (params.asset === "BTC" ? 95000 : params.asset === "ETH" ? 3400 : 150);
  const activeMarkets = (ctx.pmMarkets ?? []).filter((m) => !m.resolved && m.secondsLeft > 0);
  const matchedMarket = activeMarkets.find((m) => m.name.toUpperCase().includes(params.asset));

  if (artifactType === "instrument_verdict") {
    const yesPrice = matchedMarket?.yesPrice ?? 0.48;
    const pmRoi = Math.round(((1 / Math.max(0.05, yesPrice) - 1) * 100) * 10) / 10;
    const perpRoi = Math.round(params.leverage * 15 * 10) / 10;
    return {
      type: "instrument_verdict",
      title: `${params.asset} Perps vs PM-AMM Verdict`,
      asset: params.asset,
      spotPriceUsd: spot,
      recommended: params.leverage >= 8 ? "hybrid" : "perps",
      perps: {
        roiPct: perpRoi,
        feePct: 0.05,
        liquidationRisk: `${params.leverage}x (~${Math.round((100 / params.leverage) * 10) / 10}% adverse move)`,
        summary: `Linear ${params.side.toUpperCase()} exposure with continuous funding.`,
      },
      pmAmm: {
        roiPct: pmRoi,
        feePct: 2.0,
        liquidationRisk: "Zero liquidation (capped at stake)",
        summary: matchedMarket
          ? `Binary payout on ${matchedMarket.name}`
          : "Fixed-loss convex payoff until expiry.",
      },
      prefill: {
        asset: params.asset,
        side: params.side,
        leverage: params.leverage,
        collateralUsdc: params.collateralUsdc,
        hedgeAmountMusdc: params.hedgeStakeMusdc,
        pmMarketPubkey: matchedMarket?.pubkey,
      },
    };
  }

  if (artifactType === "hedge_payoff") {
    const hedgeOdds =
      params.side === "long"
        ? (matchedMarket?.noPrice ?? 0.35)
        : (matchedMarket?.yesPrice ?? 0.35);
    const sim = computeHedgeSimulation({
      asset: params.asset,
      side: params.side,
      entryPriceUsd: spot,
      leverage: params.leverage,
      collateralUsdc: params.collateralUsdc,
      hedgeStakeMusdc: params.hedgeStakeMusdc,
      hedgeOdds,
    });
    return {
      type: "hedge_payoff",
      title: `${params.asset} ${params.side.toUpperCase()} ${params.leverage}x Hedge Payoff`,
      asset: params.asset,
      spotPriceUsd: spot,
      leverage: sim.leverage,
      collateralUsdc: sim.collateralUsdc,
      hedgeStakeMusdc: sim.hedgeStakeMusdc,
      scenarios: sim.scenarios,
      prefill: {
        asset: params.asset,
        side: params.side,
        leverage: sim.leverage,
        collateralUsdc: sim.collateralUsdc,
        hedgeAmountMusdc: sim.hedgeStakeMusdc,
        pmMarketPubkey: matchedMarket?.pubkey,
      },
    };
  }

  if (artifactType === "edge_finder") {
    return {
      type: "edge_finder",
      title: `${params.asset} PM-AMM Edge Finder`,
      asset: params.asset,
      spotPriceUsd: spot,
      markets: activeMarkets.slice(0, 4).map((m) => {
        const strike = extractStrikeFromName(m.name);
        const distancePct =
          strike && spot > 0 ? Math.round(((strike - spot) / spot) * 1000) / 10 : null;
        const yesOddsPct = Math.round(m.yesPrice * 1000) / 10;
        const noOddsPct = Math.round(m.noPrice * 1000) / 10;
        const bestSidePrice = Math.min(Math.max(0.05, m.yesPrice), Math.max(0.05, m.noPrice));
        return {
          pubkey: m.pubkey,
          name: m.name,
          strikeUsd: strike,
          distancePct,
          yesOddsPct,
          noOddsPct,
          payoutMultiplier: Math.round((1 / bestSidePrice) * 100) / 100,
          secondsLeft: m.secondsLeft,
        };
      }),
      prefill: {
        asset: params.asset,
        side: params.side,
        leverage: params.leverage,
        collateralUsdc: params.collateralUsdc,
        hedgeAmountMusdc: params.hedgeStakeMusdc,
        pmMarketPubkey: matchedMarket?.pubkey,
      },
    };
  }

  return {
    type: "catalyst_matrix",
    title: "Active Catalyst & Volatility Matrix",
    events: activeMarkets.slice(0, 4).map((m) => ({
      pubkey: m.pubkey,
      name: m.name,
      expiryLabel: formatExpiryLabel(m.secondsLeft),
      yesOddsPct: Math.round(m.yesPrice * 1000) / 10,
      noOddsPct: Math.round(m.noPrice * 1000) / 10,
      strategyOption:
        m.yesPrice > 0.65
          ? "Fade crowded YES or hedge long perp"
          : m.yesPrice < 0.35
            ? "Asymmetric YES tail-hedge"
            : "Straddle / Perp + opposite PM shield",
    })),
    prefill: {
      asset: params.asset,
      side: params.side,
      leverage: params.leverage,
      collateralUsdc: params.collateralUsdc,
      hedgeAmountMusdc: params.hedgeStakeMusdc,
      pmMarketPubkey: matchedMarket?.pubkey,
    },
  };
}

function runDeterministicFallback(
  message: string,
  ctx: OnChainContext
): { reply: string; artifact: DecisionArtifact } {
  const lower = message.toLowerCase();
  const asset: "SOL" | "BTC" | "ETH" = /\bbtc\b/.test(lower)
    ? "BTC"
    : /\beth\b/.test(lower)
      ? "ETH"
      : "SOL";
  const side: "long" | "short" = /\b(short|jual)\b/.test(lower) ? "short" : "long";
  const levMatch = lower.match(/(\d+(?:\.\d+)?)\s*x\b/);
  const leverage = levMatch ? Math.max(1, Math.min(20, Number(levMatch[1]))) : 5;
  const amtMatches = [...lower.matchAll(/\$?\s*(\d+(?:\.\d+)?)\s*(?:usdc|musdc|usd|dollar)?/g)];
  const collateralUsdc = amtMatches[0] ? Math.max(10, Number(amtMatches[0][1])) : 50;
  const hedgeStakeMusdc = 10;

  let artifactType: DecisionArtifact["type"] = "hedge_payoff";
  if (/\b(edge|odds|strike|pool|multiplier)\b/.test(lower)) {
    artifactType = "edge_finder";
  } else if (/\b(catalyst|event|news|volatil|expiry)\b/.test(lower)) {
    artifactType = "catalyst_matrix";
  } else if (/\b(vs|compare|banding|roi|verdict|perps or pm)\b/.test(lower)) {
    artifactType = "instrument_verdict";
  }

  const artifact = buildArtifactFromSnapshot(
    artifactType,
    { asset, side, leverage, collateralUsdc, hedgeStakeMusdc },
    ctx
  );

  return {
    reply: `Decision analysis ready for **${asset}** (${artifactType.replace(/_/g, " ")}). Review the card below and click **Prefill Order Ticket** to load parameters into the trade ticket.`,
    artifact,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const cgKey = Deno.env.get("COINGECKO_API_KEY") || "";
    const geminiKey = Deno.env.get("GEMINI_API_KEY") || "";

    const body = await req.json().catch(() => ({}));
    const walletAddress = String(body.walletAddress || "").trim();
    const tradingAddress = String(body.tradingAddress || "").trim();
    const userMessage = String(body.message || body.question || "").trim();
    const isChatMode = body.mode === "chat" || Boolean(body.message);
    const onChainContext: OnChainContext =
      body.onChainContext && typeof body.onChainContext === "object" ? body.onChainContext : {};

    const citations: CallCitation[] = [];
    let seq = 1;
    const nextId = () => `c${seq++}-${crypto.randomUUID().slice(0, 4)}`;

    if (isChatMode) {
      const toolCalls: Array<{ tool: string; args: unknown; result: unknown }> = [];
      let artifact: DecisionArtifact | undefined = undefined;

      if (!geminiKey || body.model === "deterministic-mcp") {
        const fb = runDeterministicFallback(userMessage, onChainContext);
        return new Response(
          JSON.stringify({
            reply: fb.reply,
            artifact: fb.artifact,
            toolCalls: [{ tool: "deterministic_copilot", args: { userMessage }, result: fb.artifact }],
            citations,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const systemInstruction = [
        "You are Treasol's Read-Only Decision-Support Visual Copilot for Solana Velocity Perps & Time-Decaying pm-AMM.",
        "You NEVER execute transactions or queue pending approvals directly from chat.",
        "Instead, analyze live Velocity Oracle prices, funding rates, and pm-AMM pool odds, then call `build_decision_artifact` to attach a visual card (`instrument_verdict`, `hedge_payoff`, `edge_finder`, or `catalyst_matrix`) with optional `prefill` parameters for the user's Order Ticket.",
        `User Main Wallet: ${walletAddress || "disconnected"} | Trading Account: ${tradingAddress || "none"}`,
        `On-Chain Snapshot: ${JSON.stringify(onChainContext).slice(0, 8000)}`,
      ].join("\n");

      const historyParts = Array.isArray(body.history)
        ? body.history.slice(-6).map((h: { role?: string; content?: string; text?: string }) => ({
            role: h.role === "user" ? "user" : "model",
            parts: [{ text: String(h.content || h.text || "") }],
          }))
        : [];

      const contents: Array<{ role: string; parts: unknown[] }> = [
        ...historyParts,
        { role: "user", parts: [{ text: userMessage }] },
      ];

      const modelName = resolveGeminiModel(body.model);
      let finalReply = "Analysis ready.";

      for (let step = 0; step < 4; step++) {
        const gemRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${geminiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents,
              tools: GEMINI_TOOLS,
            }),
          }
        );

        const gemJson = await gemRes.json().catch(() => ({}));
        const candidate = gemJson?.candidates?.[0]?.content;
        const parts: Array<Record<string, unknown>> = Array.isArray(candidate?.parts)
          ? candidate.parts
          : [];

        const fnCalls = parts.filter((p) => Boolean(p.functionCall));
        if (fnCalls.length === 0) {
          const textPart = parts.find((p) => typeof p.text === "string");
          if (textPart?.text) finalReply = String(textPart.text).trim();
          break;
        }

        contents.push({ role: "model", parts });
        const fnResponses: unknown[] = [];

        for (const p of fnCalls) {
          const call = p.functionCall as { name: string; args?: Record<string, unknown> };
          const args = call.args ?? {};
          let result: unknown = {};

          if (call.name === "get_velocity_oracle_and_funding") {
            const asset = String(args.asset || "SOL").toUpperCase();
            result = {
              asset,
              oraclePriceUsd: onChainContext.oraclePrices?.[asset] ?? null,
              fundingRatePct: onChainContext.fundingRates?.[asset] ?? null,
              openPositions: (onChainContext.perpPositions ?? []).filter(
                (pos) => pos.asset.toUpperCase() === asset
              ),
            };
          } else if (call.name === "get_pm_amm_pools_snapshot") {
            const filter = args.assetFilter ? String(args.assetFilter).toUpperCase() : "";
            const pools = (onChainContext.pmMarkets ?? []).filter(
              (m) => !m.resolved && (!filter || m.name.toUpperCase().includes(filter))
            );
            result = { activePoolsCount: pools.length, pools: pools.slice(0, 8) };
          } else if (call.name === "build_decision_artifact") {
            const artifactType = String(args.artifactType || "hedge_payoff") as DecisionArtifact["type"];
            const asset = (String(args.asset || "SOL").toUpperCase() as "SOL" | "BTC" | "ETH");
            const side = args.side === "short" ? "short" : "long";
            const leverage = Number(args.leverage || 5);
            const collateralUsdc = Number(args.collateralUsdc || 50);
            const hedgeStakeMusdc = Number(args.hedgeStakeMusdc || 10);
            artifact = buildArtifactFromSnapshot(
              artifactType,
              { asset, side, leverage, collateralUsdc, hedgeStakeMusdc },
              onChainContext
            );
            result = { ok: true, artifact };
          } else if (call.name === "get_coingecko_market_briefing" && cgKey) {
            const prices = await fetchCg(cgKey, nextId(), "/simple/price", {
              ids: "solana,bitcoin,ethereum",
              vs_currencies: "usd",
              include_24hr_change: "true",
            });
            citations.push(prices.citation);
            result = { prices: prices.data };
          }

          toolCalls.push({ tool: call.name, args, result });
          fnResponses.push({ functionResponse: { name: call.name, response: result } });
        }

        contents.push({ role: "user", parts: fnResponses });
      }

      return new Response(
        JSON.stringify({ reply: finalReply, artifact, toolCalls, citations }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Legacy Market Briefing mode
    if (!cgKey) {
      return new Response(
        JSON.stringify({ error: "COINGECKO_API_KEY secret is not configured in Supabase." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const question = userMessage || "What moved my portfolio today and what news matters?";
    const tasks: Promise<{ key: string; res: { citation: CallCitation; data: unknown } }>[] = [
      fetchCg(cgKey, nextId(), "/coins/top_gainers_losers", {
        vs_currency: "usd",
        duration: "24h",
        top_coins: "300",
      }).then((res) => ({ key: "movers", res })),
      fetchCg(cgKey, nextId(), "/news", { per_page: "15", page: "1" }).then((res) => ({
        key: "news",
        res,
      })),
      fetchCg(cgKey, nextId(), "/global").then((res) => ({ key: "global", res })),
    ];

    if (walletAddress && walletAddress !== "anon") {
      tasks.push(
        fetchCg(cgKey, nextId(), `/onchain/wallets/${walletAddress}/balances`, {
          networks: "solana",
          per_page: "50",
          value_usd_min: "1",
        }).then((res) => ({ key: "balances", res }))
      );
    }

    const settled = await Promise.all(tasks);
    const results: Record<string, unknown> = {};
    for (const item of settled) {
      citations.push(item.res.citation);
      results[item.key] = { callId: item.res.citation.id, data: item.res.data };
    }

    let summary = "Market briefing generated from live CoinGecko endpoints.";
    if (geminiKey) {
      const prompt = [
        "You are Treasol's 24/7 Solana Market Agent.",
        `User question: ${question}`,
        "Use ONLY the JSON tool outputs below. Every single number, price, percentage, or USD amount MUST be cited inline using the exact syntax {{callId|value}} (e.g. {{c1-abcd|+4.2%}}).",
        "Explain what the movers and news mean for the wallet's holdings (if present), and suggest if a Perp or PM-AMM hedge is relevant.",
        JSON.stringify(results).slice(0, 24000),
      ].join("\n\n");

      const gemRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        }
      );
      const gemJson = await gemRes.json().catch(() => ({}));
      const text = gemJson?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof text === "string" && text.trim()) {
        summary = text.trim();
      }
    }

    const briefingId = `brief-${crypto.randomUUID().slice(0, 8)}`;
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (supabaseUrl && serviceKey) {
      const sb = createClient(supabaseUrl, serviceKey);
      if (citations.length > 0) {
        await sb.from("api_call_logs").insert(citations);
      }
      await sb.from("market_briefings").insert({
        id: briefingId,
        wallet_address: walletAddress || "anon",
        question,
        summary,
        holdings_snapshot: (results.balances as { data?: unknown })?.data ?? [],
        movers_snapshot: (results.movers as { data?: unknown })?.data ?? [],
        citations: citations.map((c) => ({ id: c.id, endpoint: c.endpoint, status: c.http_status })),
      });
    }

    return new Response(
      JSON.stringify({
        briefingId,
        walletAddress: walletAddress || "anon",
        question,
        summary,
        citations,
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
