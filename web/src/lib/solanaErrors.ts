export function parseSolanaTxError(err: unknown): string {
  const raw =
    typeof err === "string"
      ? err
      : err && typeof err === "object" && "message" in err
      ? String((err as { message?: unknown }).message ?? "")
      : "";

  const lower = raw.toLowerCase();

  if (
    lower.includes("may not be used to pay transaction fees") ||
    lower.includes("found no record of a prior credit")
  ) {
    return "Not enough gas fee (Devnet SOL) in Trading Account. Click Deposit → Airdrop 1 Devnet SOL.";
  }

  if (
    lower.includes("insufficient lamports") ||
    lower.includes("insufficient funds") ||
    /custom program error:\s*0x1\b/.test(lower)
  ) {
    return `Insufficient SOL or collateral balance in Trading Account (${raw}).`;
  }

  if (lower.includes("user rejected")) {
    return "Transaction cancelled by user.";
  }

  if (lower.includes("blockhash not found") || lower.includes("expired")) {
    return "Transaction expired on Devnet. Please retry.";
  }

  if (lower.includes("429") || lower.includes("rate limit") || lower.includes("too many requests")) {
    return "Devnet RPC or faucet rate-limited. Please wait a moment and try again.";
  }

  return raw || "Transaction failed on Solana Devnet.";
}
