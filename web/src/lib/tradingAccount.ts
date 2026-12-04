import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { DEVNET_SPL_MINTS, getVelocityUsdtMint, PM_AMM_MUSDC_MINT, PROGRAM_ID, SOLANA_RPC_URL } from "../config";
import type { AgentWalletInfo, OnChainPermitInfo, WalletBalance } from "../types";

const LEGACY_STORAGE_PREFIX = "treasol-trading-account:";
const PUBKEY_STORAGE_PREFIX = "treasol-trading-pubkey:";
const inMemoryTradingKeypairs = new Map<string, Keypair>();

export function clearLegacyTradingStorage(): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(LEGACY_STORAGE_PREFIX)) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage access errors
  }
}

clearLegacyTradingStorage();

export function buildTradingSessionMessage(ownerAddress: string): string {
  return `Trea Non-Custodial Trading Session v1\nOwner: ${ownerAddress}`;
}

export async function deriveTradingKeypairFromSignature(
  ownerAddress: string,
  signatureBytes: Uint8Array
): Promise<Keypair> {
  const normalized = new Uint8Array(signatureBytes);
  const digest = await crypto.subtle.digest("SHA-256", normalized);
  const seed = new Uint8Array(digest);
  const kp = Keypair.fromSeed(seed);
  inMemoryTradingKeypairs.set(ownerAddress, kp);
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(`${PUBKEY_STORAGE_PREFIX}${ownerAddress}`, kp.publicKey.toBase58());
    } catch {
      // Ignore storage errors
    }
  }
  return kp;
}

export function getKnownTradingAddress(ownerAddress: string): string | null {
  if (!ownerAddress) return null;
  const mem = inMemoryTradingKeypairs.get(ownerAddress);
  if (mem) return mem.publicKey.toBase58();
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      return window.localStorage.getItem(`${PUBKEY_STORAGE_PREFIX}${ownerAddress}`);
    } catch {
      return null;
    }
  }
  return null;
}

export function getTradingKeypair(ownerAddress: string): Keypair | null {
  if (!ownerAddress) return null;
  return inMemoryTradingKeypairs.get(ownerAddress) ?? null;
}

export function clearTradingKeypair(ownerAddress?: string): void {
  if (ownerAddress) {
    inMemoryTradingKeypairs.delete(ownerAddress);
  } else {
    inMemoryTradingKeypairs.clear();
  }
}

export async function ensureTradingKeypair(
  ownerAddress: string,
  signMessage?: ((msg: Uint8Array) => Promise<Uint8Array>) | null
): Promise<Keypair> {
  const existing = getTradingKeypair(ownerAddress);
  if (existing) return existing;
  if (!ownerAddress || ownerAddress === "anon" || !signMessage) {
    throw new Error("Trading session locked. Click 'Establish Connection' to sign once and unlock.");
  }
  const msg = buildTradingSessionMessage(ownerAddress);
  const sig = await signMessage(new TextEncoder().encode(msg));
  return deriveTradingKeypairFromSignature(ownerAddress, sig);
}

export async function fetchOnChainWalletBalances(
  connection: Connection,
  address: string
): Promise<WalletBalance> {
  const pubkey = new PublicKey(address);
  let sol = 0;
  let usdc = 0;

  try {
    const lamports = await connection.getBalance(pubkey, "confirmed");
    sol = lamports / LAMPORTS_PER_SOL;
  } catch {
    sol = 0;
  }

  try {
    const stableMint = new PublicKey(getVelocityUsdtMint());
    const ata = getAssociatedTokenAddressSync(stableMint, pubkey);
    const tokBal = await connection.getTokenAccountBalance(ata, "confirmed");
    usdc = Number(tokBal.value.uiAmount ?? 0);
  } catch {
    try {
      const usdcMint = new PublicKey(DEVNET_SPL_MINTS.USDC);
      const ata = getAssociatedTokenAddressSync(usdcMint, pubkey);
      const tokBal = await connection.getTokenAccountBalance(ata, "confirmed");
      usdc = Number(tokBal.value.uiAmount ?? 0);
    } catch {
      usdc = 0;
    }
  }

  return { sol, usdc, isLiveRpc: true };
}

export async function buildOnChainTradingAccount(
  connection: Connection,
  ownerAddress: string
): Promise<AgentWalletInfo | null> {
  const kp = getTradingKeypair(ownerAddress);
  const agentAddress = kp?.publicKey.toBase58() ?? getKnownTradingAddress(ownerAddress);
  if (!agentAddress) return null;
  const bal = await fetchOnChainWalletBalances(connection, agentAddress);

  return {
    ownerAddress,
    agentAddress,
    label: "Trading Account",
    shortTag: `${agentAddress.slice(0, 4)}..${agentAddress.slice(-4)}`,
    isActive: Boolean(kp),
    isNew: false,
    balance: bal,
    splBalances: {
      usdc: bal.usdc,
      dUSDC: 0,
      dRAY: 0,
      usdp: 0,
    },
    pacificaAccount: null,
  };
}

export async function airdropDevnetSol(
  connection: Connection,
  address: string,
  solAmount = 1
): Promise<string> {
  const pubkey = new PublicKey(address);
  const sig = await connection.requestAirdrop(pubkey, Math.round(solAmount * LAMPORTS_PER_SOL));
  await connection.confirmTransaction(sig, "confirmed");
  return sig;
}

export function isSurfpoolRpc(rpcUrl = SOLANA_RPC_URL): boolean {
  return rpcUrl.includes("127.0.0.1") || rpcUrl.includes("localhost");
}

export async function surfpoolSetTokenAccount(
  ownerAddress: string,
  mintAddress: string,
  uiAmount: number,
  decimals = 6,
  rpcUrl = SOLANA_RPC_URL
): Promise<void> {
  const rawAmount = Math.max(0, Math.round(uiAmount * Math.pow(10, decimals)));
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "surfnet_setTokenAccount",
      params: [ownerAddress, mintAddress, { amount: rawAmount, state: "initialized" }],
    }),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: unknown };
  if (!res.ok || json.error) {
    throw new Error(`surfnet_setTokenAccount failed: ${JSON.stringify(json.error || res.status)}`);
  }
}

export async function fundTradingAccountViaSurfpool(
  connection: Connection,
  tradingPubkey: PublicKey,
  amount: number,
  asset: "SOL" | "USDT" | "USDC" | "mUSDC"
): Promise<string> {
  if (asset === "SOL") {
    return airdropDevnetSol(connection, tradingPubkey.toBase58(), amount);
  }
  const mint =
    asset === "mUSDC"
      ? PM_AMM_MUSDC_MINT
      : asset === "USDT"
        ? getVelocityUsdtMint()
        : DEVNET_SPL_MINTS.USDC;
  const ata = getAssociatedTokenAddressSync(new PublicKey(mint), tradingPubkey);
  const currentBal = await connection.getTokenAccountBalance(ata, "confirmed").catch(() => null);
  const currentUi = Number(currentBal?.value?.uiAmount ?? 0);
  await surfpoolSetTokenAccount(tradingPubkey.toBase58(), mint, currentUi + amount, 6);
  return `surfpool-${asset.toLowerCase()}-${Date.now()}`;
}

export async function fetchOnChainPermit(
  connection: Connection,
  ownerAddress: string
): Promise<OnChainPermitInfo | null> {
  try {
    const owner = new PublicKey(ownerAddress);
    const programId = new PublicKey(PROGRAM_ID);
    const [permitPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("permit"), owner.toBuffer()],
      programId
    );
    const info = await connection.getAccountInfo(permitPda, "confirmed");
    const pdaAddress = permitPda.toBase58();
    const explorerUrl = `https://explorer.solana.com/address/${pdaAddress}?cluster=devnet`;
    if (!info || info.data.length < 116) {
      return {
        exists: false,
        programId: PROGRAM_ID,
        pdaAddress,
        owner: ownerAddress,
        isActive: false,
        explorerUrl,
      };
    }
    const data = info.data;
    // Anchor discriminator (8) + owner (32) + agent (32) + maxSpendPerTrade (8) + maxDailyBudget (8) + spentToday (8) + lastSpendTimestamp (8) + maxSlippageBps (2) + isActive (1) + expiry (8) + bump (1)
    const agent = new PublicKey(data.subarray(40, 72)).toBase58();
    const maxSpendPerTradeUsd = Number(data.readBigUInt64LE(72)) / 1_000_000;
    const maxDailyBudgetUsd = Number(data.readBigUInt64LE(80)) / 1_000_000;
    const spentTodayUsd = Number(data.readBigUInt64LE(88)) / 1_000_000;
    const maxSlippageBps = data.readUInt16LE(104);
    const isActiveFlag = data[106] === 1;
    const expiresAt = Number(data.readBigInt64LE(107));
    const nowSec = Math.floor(Date.now() / 1000);

    return {
      exists: true,
      programId: PROGRAM_ID,
      pdaAddress,
      owner: ownerAddress,
      agent,
      isActive: isActiveFlag && expiresAt > nowSec,
      maxSpendPerTradeUsd,
      maxDailyBudgetUsd,
      spentTodayUsd,
      maxSlippageBps,
      explorerUrl,
    };
  } catch {
    return null;
  }
}
