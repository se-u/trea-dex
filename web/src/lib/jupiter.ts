import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  TransactionInstruction,
} from "@solana/web3.js";
import { SOLANA_RPC_URL } from "../config";
import { isSurfpoolRpc } from "./tradingAccount";

export const JUPITER_PROGRAM_ID = new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");

const JUPITER_API_URL = (
  import.meta.env?.VITE_JUPITER_API_URL || "https://lite-api.jup.ag/swap/v1"
).replace(/\/+$/, "");
const JUPITER_API_KEY: string | undefined = import.meta.env?.VITE_JUPITER_API_KEY || undefined;

interface JupiterApiInstruction {
  programId: string;
  accounts: Array<{ pubkey: string; isSigner: boolean; isWritable: boolean }>;
  data: string;
}

interface JupiterQuote {
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  routePlan?: Array<{ swapInfo?: { label?: string } }>;
  [k: string]: unknown;
}

interface JupiterSwapInstructionsResponse {
  setupInstructions: JupiterApiInstruction[];
  swapInstruction: JupiterApiInstruction;
  cleanupInstruction?: JupiterApiInstruction | null;
  addressLookupTableAddresses: string[];
}

export interface JupiterSwapBuild {
  ixs: TransactionInstruction[];
  alts: AddressLookupTableAccount[];
  inAmountEstimate: bigint;
  inAmountMax: bigint;
  outAmount: bigint;
  routeLabel: string;
}

export type JupiterAvailability = { available: true } | { available: false; reason: string };

function toInstruction(ix: JupiterApiInstruction): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programId),
    keys: ix.accounts.map((a) => ({
      pubkey: new PublicKey(a.pubkey),
      isSigner: a.isSigner,
      isWritable: a.isWritable,
    })),
    data: Buffer.from(ix.data, "base64"),
  });
}

function apiHeaders(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (JUPITER_API_KEY) h["x-api-key"] = JUPITER_API_KEY;
  return h;
}

/** Jupiter is usable on mainnet RPCs, or on a localhost Surfpool fork that has the Jupiter program cloned. */
export async function checkJupiterAvailability(connection: Connection): Promise<JupiterAvailability> {
  if (isSurfpoolRpc()) {
    const info = await connection.getAccountInfo(JUPITER_PROGRAM_ID, "confirmed").catch(() => null);
    if (info?.executable) return { available: true };
    return {
      available: false,
      reason:
        "Jupiter program not found on local RPC. Start Surfpool as a mainnet fork (surfpool start --rpc-url <mainnet RPC>) to enable USDC/USDT auto-swap.",
    };
  }
  if (/devnet|testnet/i.test(SOLANA_RPC_URL)) {
    return {
      available: false,
      reason: "Jupiter auto-swap is only available on Solana mainnet (or a mainnet-fork Surfpool).",
    };
  }
  return { available: true };
}

async function fetchJupiterQuote(params: {
  inputMint: string;
  outputMint: string;
  amountRaw: bigint;
  slippageBps: number;
  onlyDirectRoutes: boolean;
  maxAccounts: number;
}): Promise<JupiterQuote> {
  const qs = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    amount: params.amountRaw.toString(),
    slippageBps: String(params.slippageBps),
    swapMode: "ExactOut",
    onlyDirectRoutes: String(params.onlyDirectRoutes),
    maxAccounts: String(params.maxAccounts),
    restrictIntermediateTokens: "true",
  });
  const quoteRes = await fetch(`${JUPITER_API_URL}/quote?${qs.toString()}`, { headers: apiHeaders() });
  if (!quoteRes.ok) {
    throw new Error(`Jupiter quote failed (${quoteRes.status}): ${(await quoteRes.text()).slice(0, 200)}`);
  }
  const quote = (await quoteRes.json()) as JupiterQuote;
  if (!quote.routePlan || quote.routePlan.length === 0) {
    throw new Error("Jupiter quote returned empty routePlan");
  }
  return quote;
}

/**
 * Builds Jupiter raw swap instructions (ExactOut, so the target stablecoin amount is received exactly)
 * for the trading account. Prefers a compact 1-pool direct route (onlyDirectRoutes=true, maxAccounts=14)
 * with fallback to multi-hop (onlyDirectRoutes=false, maxAccounts=18).
 */
async function syncSurfpoolClock(): Promise<void> {
  if (!isSurfpoolRpc()) return;
  try {
    await fetch(SOLANA_RPC_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "surfnet_timeTravel",
        params: [{ absoluteTimestamp: Date.now() + 2000 }],
      }),
    });
  } catch {
    // Best-effort clock sync for local Surfpool forks
  }
}

export async function getJupiterSwapBuild(params: {
  connection: Connection;
  inputMint: string;
  outputMint: string;
  amountRaw: bigint;
  takerPubkey: PublicKey;
  slippageBps?: number;
}): Promise<JupiterSwapBuild> {
  await syncSurfpoolClock();
  const slippageBps = params.slippageBps ?? 50;
  let quote: JupiterQuote;
  try {
    quote = await fetchJupiterQuote({
      inputMint: params.inputMint,
      outputMint: params.outputMint,
      amountRaw: params.amountRaw,
      slippageBps,
      onlyDirectRoutes: true,
      maxAccounts: 14,
    });
  } catch (directErr) {
    console.warn("[jupiter] Direct route unavailable, falling back to maxAccounts=18:", directErr);
    quote = await fetchJupiterQuote({
      inputMint: params.inputMint,
      outputMint: params.outputMint,
      amountRaw: params.amountRaw,
      slippageBps,
      onlyDirectRoutes: false,
      maxAccounts: 18,
    });
  }

  const swapRes = await fetch(`${JUPITER_API_URL}/swap-instructions`, {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({
      quoteResponse: quote,
      userPublicKey: params.takerPubkey.toBase58(),
      wrapAndUnwrapSol: false,
      useSharedAccounts: true,
    }),
  });
  if (!swapRes.ok) {
    throw new Error(`Jupiter swap-instructions failed (${swapRes.status}): ${(await swapRes.text()).slice(0, 200)}`);
  }
  const built = (await swapRes.json()) as JupiterSwapInstructionsResponse;

  const alts = (
    await Promise.all(
      (built.addressLookupTableAddresses ?? []).map(async (addr) => {
        const res = await params.connection.getAddressLookupTable(new PublicKey(addr));
        if (!res.value) {
          console.warn(`[jupiter] Failed to resolve AddressLookupTableAccount: ${addr}`);
        }
        return res.value;
      })
    )
  ).filter((a): a is AddressLookupTableAccount => a !== null);

  const ixs = [
    ...(built.setupInstructions ?? []).map(toInstruction),
    toInstruction(built.swapInstruction),
    ...(built.cleanupInstruction ? [toInstruction(built.cleanupInstruction)] : []),
  ].filter((ix) => !ix.programId.equals(ComputeBudgetProgram.programId));

  return {
    ixs,
    alts,
    inAmountEstimate: BigInt(quote.inAmount),
    inAmountMax: BigInt(quote.otherAmountThreshold),
    outAmount: BigInt(quote.outAmount),
    routeLabel: quote.routePlan?.map((r) => r.swapInfo?.label).filter(Boolean).join(" → ") || "Jupiter",
  };
}
