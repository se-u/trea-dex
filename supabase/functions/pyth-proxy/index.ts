import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const ALLOWED_PATHS = ["/v2/updates/price/latest", "/v2/updates/price/stream"];

function normalizeFeedId(id: string): string {
  const trimmed = id.trim();
  return trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`;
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
    if (!pythKey) {
      return new Response(
        JSON.stringify({
          error: "PYTH_HERMES_API_KEY secret is not configured in Supabase.",
        }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const baseUrl = (
      Deno.env.get("PYTH_HERMES_BASE_URL") || "https://hermes.pyth.network"
    ).replace(/\/+$/, "");

    const url = new URL(req.url);
    const body =
      req.method === "POST" ? await req.json().catch(() => ({})) : {};

    const isStream =
      Boolean(body.stream) ||
      url.searchParams.get("stream") === "1" ||
      body.path === "/v2/updates/price/stream";

    const requestedPath = String(
      body.path ||
        url.searchParams.get("path") ||
        (isStream ? "/v2/updates/price/stream" : "/v2/updates/price/latest")
    );

    if (!ALLOWED_PATHS.includes(requestedPath)) {
      return new Response(
        JSON.stringify({
          error: "Path not in Pyth Hermes allowlist",
          path: requestedPath,
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const rawIds: string[] = Array.isArray(body.ids)
      ? body.ids.map(String)
      : url.searchParams.getAll("ids[]").length > 0
      ? url.searchParams.getAll("ids[]")
      : url.searchParams.getAll("ids");

    const feedIds = rawIds.map(normalizeFeedId).filter(Boolean);
    if (feedIds.length === 0) {
      return new Response(
        JSON.stringify({ error: "At least one Pyth feed id is required." }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const upstream = new URL(`${baseUrl}${requestedPath}`);
    for (const id of feedIds) {
      upstream.searchParams.append("ids[]", id);
    }

    const upstreamHeaders: Record<string, string> = {
      accept: isStream ? "text/event-stream" : "application/json",
      Authorization: `Bearer ${pythKey}`,
    };

    const res = await fetch(upstream.toString(), { headers: upstreamHeaders });

    if (isStream) {
      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => "");
        return new Response(
          JSON.stringify({ error: errText || "Upstream stream error" }),
          {
            status: res.status || 502,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }

      return new Response(res.body, {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        },
      });
    }

    const data = await res.json().catch(() => ({}));
    const callId = `pyth-${crypto.randomUUID().slice(0, 8)}`;

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (supabaseUrl && serviceKey) {
      const sb = createClient(supabaseUrl, serviceKey);
      await sb.from("api_call_logs").insert({
        id: callId,
        provider: "pyth",
        endpoint: requestedPath,
        query_params: { ids: feedIds },
        http_status: res.status,
        response_excerpt: data?.parsed ? data.parsed.slice(0, 3) : data,
      });
    }

    return new Response(
      JSON.stringify({ callId, status: res.status, endpoint: requestedPath, data }),
      {
        status: res.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: String(err instanceof Error ? err.message : err),
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
