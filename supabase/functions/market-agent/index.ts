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
  balances?: {
    sol?: number;
    mUsdc?: number;
    usdc?: number;
  };
}

interface PendingAction {
  id: string;
  tool: "execute_perp_order" | "execute_cross_market_hedge" | "execute_pm_amm_swap";
  args: Record<string, unknown>;
  summary: string;
  inputToken: string;
  outputToken: string;
  amountLabel: string;
  slippageBps: number;
  status: "pending";
  shieldReport: {
    riskLevel: "low" | "medium" | "high";
    warnings: Array<{ code: string; severity: "info" | "warning" | "high"; message: string }>;
    simulationSummary: {
      simulated: boolean;
      summary: string;
      balanceChanges: string[];
    };
  };
}

function computeDeterministicHedgeQuote(params: {
  asset: "SOL" | "BTC" | "ETH";
  side: "long" | "short";
  entryPriceUsd: number;
  leverage: number;
  collateralUsdc: number;
}) {
  const lev = Math.max(1, Math.min(20, Number(params.leverage) || 1));
  const collateralUsdc = Math.max(1, Number(params.collateralUsdc) || 10);
  const entryPriceUsd = Math.max(0.01, Number(params.entryPriceUsd) || 100);
  const notionalUsd = collateralUsdc * lev;
  const maintenanceRatio = 0.03125;

  const rawLiq =
    params.side === "long"
      ? entryPriceUsd * Math.max(0.01, 1 - 1 / lev + maintenanceRatio)
      : entryPriceUsd * (1 + 1 / lev - maintenanceRatio);

  const recommendedStrikeUsd =
    params.side === "long"
      ? Math.round(rawLiq * 1.02 * 100) / 100
      : Math.round(rawLiq * 0.98 * 100) / 100;

  return {
    asset: params.asset,
    side: params.side,
    entryPriceUsd,
    leverage: lev,
    collateralUsdc,
    notionalUsd: Math.round(notionalUsd * 100) / 100,
    estimatedLiquidationPriceUsd: Math.round(rawLiq * 100) / 100,
    recommendedStrikeUsd,
    recommendedOutcome: params.side === "long" ? ("no" as const) : ("yes" as const),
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
        name: "compute_perp_hedge_quote",
        description:
          "Deterministically computes Velocity Perp notional, liquidation price, and matching $PREDICT pm-AMM hedge outcome/strike, and queues a PendingTradeAction for user approval.",
        parameters: {
          type: "OBJECT",
          properties: {
            asset: { type: "STRING", enum: ["SOL", "BTC", "ETH"] },
            side: { type: "STRING", enum: ["long", "short"] },
            leverage: { type: "NUMBER", description: "Leverage 1 to 20" },
            collateralUsdc: { type: "NUMBER", description: "Margin collateral in USD" },
            hedgeAmountMusdc: {
              type: "NUMBER",
              description: "Optional mUSDC stake for pm-AMM liquidation hedge (0 if no hedge)",
            },
            pmMarketPubkey: {
              type: "STRING",
              description: "Optional pm-AMM market pubkey from onChainContext.pmMarkets",
            },
            orderType: { type: "STRING", enum: ["market", "limit"] },
            limitPriceUsd: { type: "NUMBER" },
          },
          required: ["asset", "side", "leverage", "collateralUsdc"],
        },
      },
      {
        name: "prepare_pm_amm_swap",
        description:
          "Prepares a standalone $PREDICT pm-AMM prediction market swap (YES or NO) using mUSDC.",
        parameters: {
          type: "OBJECT",
          properties: {
            pmMarketPubkey: { type: "STRING" },
            marketName: { type: "STRING" },
            outcome: { type: "STRING", enum: ["yes", "no"] },
            amountMusdc: { type: "NUMBER" },
          },
          required: ["pmMarketPubkey", "outcome", "amountMusdc"],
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

function runDeterministicFallback(
  message: string,
  ctx: OnChainContext
): { reply: string; pendingActions: PendingAction[] } | null {
  const lower = message.toLowerCase();
  const isShort = /\b(short|jual)\b/.test(lower);
  const isLong = /\b(long|beli|buy)\b/.test(lower);
  if (!isShort && !isLong) return null;

  const asset: "SOL" | "BTC" | "ETH" = /\bbtc\b/.test(lower)
    ? "BTC"
    : /\beth\b/.test(lower)
      ? "ETH"
      : "SOL";
  const side: "long" | "short" = isShort ? "short" : "long";
  const levMatch = lower.match(/(\d+(?:\.\d+)?)\s*x\b/);
  const leverage = levMatch ? Math.max(1, Math.min(20, Number(levMatch[1]))) : 5;
  const amtMatches = [...lower.matchAll(/\$?\s*(\d+(?:\.\d+)?)\s*(?:usdc|musdc|usd|dollar)?/g)];
  const collateralUsdc = amtMatches[0] ? Math.max(1, Number(amtMatches[0][1])) : 25;
  const hedgeMatch = lower.match(/hedge\s+\$?(\d+(?:\.\d+)?)/);
  const hedgeAmountMusdc = hedgeMatch ? Number(hedgeMatch[1]) : 0;

  const entryPriceUsd =
    ctx.oraclePrices?.[asset] ?? (asset === "BTC" ? 95000 : asset === "ETH" ? 3400 : 150);
  const quote = computeDeterministicHedgeQuote({
    asset,
    side,
    entryPriceUsd,
    leverage,
    collateralUsdc,
  });

  const market =
    ctx.pmMarkets?.find((m) => !m.resolved && m.name.toUpperCase().includes(asset)) ??
    ctx.pmMarkets?.find((m) => !m.resolved);
  const withHedge = hedgeAmountMusdc > 0 && Boolean(market);
  const tool = withHedge ? "execute_cross_market_hedge" : "execute_perp_order";

  const action: PendingAction = {
    id: `act-${crypto.randomUUID().slice(0, 8)}`,
    tool,
    args: {
      ...quote,
      hedgeAmountMusdc: withHedge ? hedgeAmountMusdc : 0,
      pmMarketPubkey: withHedge ? market!.pubkey : undefined,
      pmMarketName: withHedge ? market!.name : undefined,
      orderType: "market",
    },
    summary: withHedge
      ? `${side.toUpperCase()} ${asset} ${leverage}x ($${quote.notionalUsd}) + Hedge ${quote.recommendedOutcome.toUpperCase()} ($${hedgeAmountMusdc} mUSDC)`
      : `${side.toUpperCase()} ${asset} ${leverage}x ($${quote.notionalUsd} notional)`,
    inputToken: "USDC",
    outputToken: `${asset}-PERP`,
    amountLabel: `$${collateralUsdc} x ${leverage}x`,
    slippageBps: 50,
    status: "pending",
    shieldReport: {
      riskLevel: leverage >= 10 ? "high" : leverage >= 5 ? "medium" : "low",
      warnings: [],
      simulationSummary: {
        simulated: false,
        summary: `Est. Liq: $${quote.estimatedLiquidationPriceUsd} | Strike: $${quote.recommendedStrikeUsd}`,
        balanceChanges: [
          `-${collateralUsdc} USDC margin (${asset}-PERP ${leverage}x)`,
          ...(withHedge
            ? [`-${hedgeAmountMusdc} mUSDC -> ${quote.recommendedOutcome.toUpperCase()} (${market!.name})`]
            : []),
        ],
      },
    },
  };

  return {
    reply: `Prepared **${action.summary}** at mark **$${entryPriceUsd.toFixed(2)}** (Est. Liq: **$${quote.estimatedLiquidationPriceUsd}**). Click **Approve & Execute** below to sign on-chain.`,
    pendingActions: [action],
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
      const pendingActions: PendingAction[] = [];
      const toolCalls: Array<{ tool: string; args: unknown; result: unknown }> = [];

      if (!geminiKey || body.model === "deterministic-mcp") {
        const fb = runDeterministicFallback(userMessage, onChainContext);
        if (fb) {
          return new Response(
            JSON.stringify({
              reply: fb.reply,
              pendingActions: fb.pendingActions,
              toolCalls: [{ tool: "deterministic_parser", args: { userMessage }, result: fb }],
              citations,
            }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({
            reply:
              "Offline/fallback mode active. Try a concrete command like `long SOL 5x $50 hedge $10` or configure `GEMINI_API_KEY` in Supabase.",
            pendingActions: [],
            toolCalls: [],
            citations,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const systemInstruction = [
        "You are Treasol's Solana Velocity Perps & Time-Decaying pm-AMM Trading Agent.",
        "NEVER guess liquidation prices, notional values, or hedge outcomes — ALWAYS call `compute_perp_hedge_quote` or `prepare_pm_amm_swap`.",
        "Use `onChainContext` below for live user positions, balances, oracle prices, and active pm-AMM markets.",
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
      let finalReply = "Ready.";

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

          if (call.name === "compute_perp_hedge_quote") {
            const asset = (String(args.asset || "SOL").toUpperCase() as "SOL" | "BTC" | "ETH");
            const side = args.side === "short" ? "short" : "long";
            const leverage = Number(args.leverage || 5);
            const collateralUsdc = Number(args.collateralUsdc || 25);
            const hedgeAmountMusdc = Number(args.hedgeAmountMusdc || 0);
            const entryPriceUsd =
              onChainContext.oraclePrices?.[asset] ??
              (asset === "BTC" ? 95000 : asset === "ETH" ? 3400 : 150);

            const quote = computeDeterministicHedgeQuote({
              asset,
              side,
              entryPriceUsd,
              leverage,
              collateralUsdc,
            });

            const matchedMarket =
              (args.pmMarketPubkey
                ? onChainContext.pmMarkets?.find((m) => m.pubkey === String(args.pmMarketPubkey))
                : undefined) ??
              onChainContext.pmMarkets?.find(
                (m) => !m.resolved && m.name.toUpperCase().includes(asset)
              ) ??
              onChainContext.pmMarkets?.find((m) => !m.resolved);

            const withHedge = hedgeAmountMusdc > 0 && Boolean(matchedMarket);
            const action: PendingAction = {
              id: `act-${crypto.randomUUID().slice(0, 8)}`,
              tool: withHedge ? "execute_cross_market_hedge" : "execute_perp_order",
              args: {
                ...quote,
                hedgeAmountMusdc: withHedge ? hedgeAmountMusdc : 0,
                pmMarketPubkey: withHedge ? matchedMarket!.pubkey : undefined,
                pmMarketName: withHedge ? matchedMarket!.name : undefined,
                orderType: args.orderType === "limit" ? "limit" : "market",
                limitPriceUsd: args.limitPriceUsd ? Number(args.limitPriceUsd) : undefined,
              },
              summary: withHedge
                ? `${side.toUpperCase()} ${asset} ${quote.leverage}x ($${quote.notionalUsd}) + Hedge ${quote.recommendedOutcome.toUpperCase()} ($${hedgeAmountMusdc} mUSDC)`
                : `${side.toUpperCase()} ${asset} ${quote.leverage}x ($${quote.notionalUsd})`,
              inputToken: "USDC",
              outputToken: `${asset}-PERP`,
              amountLabel: `$${quote.collateralUsdc} x ${quote.leverage}x`,
              slippageBps: 50,
              status: "pending",
              shieldReport: {
                riskLevel: quote.leverage >= 10 ? "high" : quote.leverage >= 5 ? "medium" : "low",
                warnings: [],
                simulationSummary: {
                  simulated: false,
                  summary: `Est. Liq: $${quote.estimatedLiquidationPriceUsd} | Strike: $${quote.recommendedStrikeUsd}`,
                  balanceChanges: [
                    `-${quote.collateralUsdc} USDC margin (${asset}-PERP)`,
                    ...(withHedge
                      ? [
                          `-${hedgeAmountMusdc} mUSDC -> ${quote.recommendedOutcome.toUpperCase()} (${matchedMarket!.name})`,
                        ]
                      : []),
                  ],
                },
              },
            };
            pendingActions.push(action);
            result = { quote, queuedActionId: action.id, pmMarket: matchedMarket ?? null };
          } else if (call.name === "prepare_pm_amm_swap") {
            const pubkey = String(args.pmMarketPubkey || "");
            const outcome = args.outcome === "no" ? "no" : "yes";
            const amountMusdc = Math.max(1, Number(args.amountMusdc || 10));
            const market = onChainContext.pmMarkets?.find((m) => m.pubkey === pubkey);
            const action: PendingAction = {
              id: `act-${crypto.randomUUID().slice(0, 8)}`,
              tool: "execute_pm_amm_swap",
              args: {
                pmMarketPubkey: pubkey,
                marketName: market?.name || String(args.marketName || pubkey.slice(0, 8)),
                outcome,
                amountMusdc,
              },
              summary: `BUY ${outcome.toUpperCase()} ($${amountMusdc} mUSDC)`,
              inputToken: "mUSDC",
              outputToken: outcome.toUpperCase(),
              amountLabel: `${amountMusdc} mUSDC`,
              slippageBps: 200,
              status: "pending",
              shieldReport: {
                riskLevel: "low",
                warnings: [],
                simulationSummary: {
                  simulated: false,
                  summary: `pm-AMM swap on ${market?.name || pubkey.slice(0, 8)}`,
                  balanceChanges: [`-${amountMusdc} mUSDC`, `+${outcome.toUpperCase()} shares`],
                },
              },
            };
            pendingActions.push(action);
            result = { queuedActionId: action.id, market: market ?? null };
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
        JSON.stringify({ reply: finalReply, pendingActions, toolCalls, citations }),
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
