import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import nacl from "https://esm.sh/tweetnacl@1.0.3";
import bs58 from "https://esm.sh/bs58@6.0.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const walletAddress = String(body.walletAddress || "").trim();
    const agentPubkey = body.agentPubkey ? String(body.agentPubkey).trim() : null;
    const message = String(body.message || "");
    const signatureB58 = String(body.signature || "").trim();

    if (!walletAddress || !message || !signatureB58) {
      return new Response(
        JSON.stringify({ error: "walletAddress, message, and signature are required." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const pubkeyBytes = bs58.decode(walletAddress);
    const sigBytes = bs58.decode(signatureB58);
    const msgBytes = new TextEncoder().encode(message);

    const verified = nacl.sign.detached.verify(msgBytes, sigBytes, pubkeyBytes);
    if (!verified) {
      return new Response(
        JSON.stringify({ error: "Invalid Ed25519 signature." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (supabaseUrl && serviceKey) {
      const sb = createClient(supabaseUrl, serviceKey);
      await sb.from("wallet_sessions").upsert({
        wallet_address: walletAddress,
        agent_pubkey: agentPubkey,
        signature: signatureB58,
        message,
        verified: true,
        expires_at: expiresAt,
        updated_at: new Date().toISOString(),
      });
    }

    return new Response(
      JSON.stringify({
        verified: true,
        walletAddress,
        agentPubkey,
        expiresAt,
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
