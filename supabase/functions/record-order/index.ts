import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import bs58 from "https://esm.sh/bs58@6.0.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface RecordOrderPayload {
  id?: unknown;
  walletAddress?: unknown;
  asset?: unknown;
  side?: unknown;
  orderType?: unknown;
  filledAmount?: unknown;
  totalAmount?: unknown;
  avgPrice?: unknown;
  limitPrice?: unknown;
  reduceOnly?: unknown;
  status?: unknown;
  txSignature?: unknown;
}

interface RpcAccountKey {
  pubkey?: string;
  signer?: boolean;
}

interface RpcTransactionResult {
  meta?: {
    err: unknown;
  } | null;
  transaction?: {
    message?: {
      accountKeys?: Array<RpcAccountKey | string>;
    };
  };
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isNonNegativeFinite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

function isNullableNonNegativeFinite(v: unknown): v is number | null {
  return v === null || v === undefined || isNonNegativeFinite(v);
}

function isValidSolanaPubkey(value: string): boolean {
  try {
    return bs58.decode(value).length === 32;
  } catch {
    return false;
  }
}

function isValidSolanaSignature(value: string): boolean {
  try {
    return bs58.decode(value).length === 64;
  } catch {
    return false;
  }
}

async function verifyTransactionOnChain(
  rpcUrl: string,
  txSignature: string,
  walletAddress: string
): Promise<{ ok: true } | { ok: false; reason: string; status: number }> {
  const rpcRes = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getTransaction",
      params: [
        txSignature,
        {
          encoding: "jsonParsed",
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        },
      ],
    }),
  });

  if (!rpcRes.ok) {
    return { ok: false, reason: `Solana RPC error (${rpcRes.status}).`, status: 502 };
  }

  const rpcJson = (await rpcRes.json()) as {
    result?: RpcTransactionResult | null;
    error?: { message?: string };
  };

  if (rpcJson.error) {
    return {
      ok: false,
      reason: rpcJson.error.message || "Solana RPC returned an error.",
      status: 502,
    };
  }

  const tx = rpcJson.result;
  if (!tx) {
    return { ok: false, reason: "Transaction not found or not yet confirmed on-chain.", status: 404 };
  }

  if (tx.meta?.err !== null && tx.meta?.err !== undefined) {
    return { ok: false, reason: "On-chain transaction failed (meta.err is non-null).", status: 422 };
  }

  const accountKeys = tx.transaction?.message?.accountKeys ?? [];
  const isSigner = accountKeys.some(
    (k) => typeof k !== "string" && k.pubkey === walletAddress && k.signer === true
  );
  if (!isSigner) {
    return {
      ok: false,
      reason: "walletAddress is not a verified signer of txSignature.",
      status: 403,
    };
  }

  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  try {
    const body = (await req.json().catch(() => ({}))) as RecordOrderPayload;

    const id = typeof body.id === "string" ? body.id.trim() : "";
    const walletAddress = typeof body.walletAddress === "string" ? body.walletAddress.trim() : "";
    const asset = typeof body.asset === "string" ? body.asset.trim() : "";
    const side = body.side;
    const orderType = typeof body.orderType === "string" ? body.orderType.trim() : "";
    const status = body.status;
    const txSignature = typeof body.txSignature === "string" ? body.txSignature.trim() : "";
    const filledAmount = body.filledAmount ?? 0;
    const totalAmount = body.totalAmount ?? 0;
    const avgPrice = body.avgPrice ?? null;
    const limitPrice = body.limitPrice ?? null;
    const reduceOnly = Boolean(body.reduceOnly);

    if (!id || id.length > 128) {
      return jsonResponse({ error: "Valid id is required." }, 400);
    }
    if (!walletAddress || !isValidSolanaPubkey(walletAddress)) {
      return jsonResponse({ error: "Valid Solana walletAddress is required." }, 400);
    }
    if (!txSignature || !isValidSolanaSignature(txSignature)) {
      return jsonResponse({ error: "Valid Solana txSignature is required." }, 400);
    }
    if (!asset || asset.length > 32) {
      return jsonResponse({ error: "Valid asset is required." }, 400);
    }
    if (side !== "long" && side !== "short") {
      return jsonResponse({ error: "side must be 'long' or 'short'." }, 400);
    }
    if (!orderType || orderType.length > 32) {
      return jsonResponse({ error: "Valid orderType is required." }, 400);
    }
    if (status !== "Filled" && status !== "Cancelled") {
      return jsonResponse({ error: "status must be 'Filled' or 'Cancelled'." }, 400);
    }
    if (!isNonNegativeFinite(filledAmount) || !isNonNegativeFinite(totalAmount)) {
      return jsonResponse({ error: "filledAmount and totalAmount must be non-negative numbers." }, 400);
    }
    if (!isNullableNonNegativeFinite(avgPrice) || !isNullableNonNegativeFinite(limitPrice)) {
      return jsonResponse({ error: "avgPrice and limitPrice must be null or non-negative numbers." }, 400);
    }

    const rpcUrl =
      Deno.env.get("SOLANA_RPC_URL") ||
      "https://api.devnet.solana.com";

    const verification = await verifyTransactionOnChain(rpcUrl, txSignature, walletAddress);
    if (!verification.ok) {
      return jsonResponse({ error: verification.reason }, verification.status);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      return jsonResponse({ error: "Supabase service credentials are not configured." }, 500);
    }

    const sb = createClient(supabaseUrl, serviceKey);
    const { error } = await sb.from("order_history").upsert({
      id,
      wallet_address: walletAddress,
      asset,
      side,
      order_type: orderType,
      filled_amount: filledAmount,
      total_amount: totalAmount,
      avg_price: avgPrice,
      limit_price: limitPrice,
      reduce_only: reduceOnly,
      status,
      tx_signature: txSignature,
    });

    if (error) {
      return jsonResponse({ error: error.message }, 500);
    }

    return jsonResponse({ ok: true, id, txSignature });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Failed to record order." },
      500
    );
  }
});
