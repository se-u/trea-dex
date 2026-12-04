const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    const pythUrl =
      "https://hermes.pyth.network/v2/updates/price/latest?ids[]=0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
    const pythRes = await fetch(pythUrl);
    const pythJson = await pythRes.json().catch(() => ({}));
    return new Response(
      JSON.stringify({
        status: "ready",
        programId: "AbnSM5AnHMmLEymv2KbEYWK8VVSZUouDnSVVpKhnLUWe",
        pythParsedCount: Array.isArray(pythJson?.parsed) ? pythJson.parsed.length : 0,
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
