function extractFailureSummary(text: string): string {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const anchorLine = lines.find((l) => /AnchorError|Error Code:|Error Message:/i.test(l));
  if (anchorLine) {
    return anchorLine.replace(/^Program log:\s*/i, "");
  }

  const failedLine = [...lines].reverse().find((l) => /\bfailed:\s*/i.test(l));
  if (failedLine) {
    return failedLine.replace(/^Program\s+[1-9A-HJ-NP-Za-km-z]{32,44}\s+/i, "");
  }

  return text;
}

export function parseSolanaTxError(err: unknown, logs?: string[] | null): string {
  const msg =
    typeof err === "string"
      ? err
      : err && typeof err === "object" && "message" in err
      ? String((err as { message?: unknown }).message ?? "")
      : "";

  const logText = Array.isArray(logs) && logs.length > 0 ? logs.join("\n") : "";
  const combined = [msg, logText].filter(Boolean).join("\n");
  const lower = combined.toLowerCase();

  if (
    lower.includes("may not be used to pay transaction fees") ||
    lower.includes("found no record of a prior credit")
  ) {
    return "Not enough gas fee (SOL) in Trading Account. Click Top Up / Airdrop SOL.";
  }

  if (lower.includes("0x1770") || lower.includes("6000") || lower.includes("marketalreadyresolved")) {
    return "This market is already resolved. Claim winnings instead.";
  }

  if (lower.includes("0x1771") || lower.includes("6001") || lower.includes("marketnotresolved")) {
    return "This market has not been resolved yet.";
  }

  if (lower.includes("0x1772") || lower.includes("6002") || lower.includes("marketexpired")) {
    return "Market has expired on-chain. Trading is closed.";
  }

  if (lower.includes("0x1773") || lower.includes("6003") || lower.includes("marketnotexpired")) {
    return "Market has not expired yet.";
  }

  if (
    lower.includes("0x1774") ||
    lower.includes("6004") ||
    lower.includes("insufficientliquidity")
  ) {
    return "Pool liquidity is too low for this trade size. Try a smaller amount.";
  }

  if (
    lower.includes("0x1775") ||
    lower.includes("6005") ||
    lower.includes("insufficientoutput") ||
    lower.includes("0x1777") ||
    lower.includes("6007") ||
    lower.includes("slippageexceeded")
  ) {
    return "Slippage tolerance exceeded — price moved or pool depth is low. Try a smaller amount.";
  }

  if (lower.includes("0x1776") || lower.includes("6006") || lower.includes("insufficientbalance")) {
    return "Insufficient token balance in your Trading Account for this swap.";
  }

  if (lower.includes("0x177f") || lower.includes("6015") || lower.includes("insufficientvault")) {
    return "Market vault balance is insufficient for this payout.";
  }

  if (lower.includes("exceeded cus meter") || lower.includes("computational budget exceeded")) {
    return "Transaction exceeded compute unit budget.";
  }

  if (
    lower.includes("insufficient lamports") ||
    lower.includes("insufficient funds") ||
    /custom program error:\s*0x1\b/.test(lower)
  ) {
    return "Insufficient SOL or USDC balance in your Trading Account.";
  }

  if (lower.includes("user rejected")) {
    return "Transaction cancelled by user.";
  }

  if (lower.includes("blockhash not found") || lower.includes("transaction expired")) {
    return "Transaction expired. Please retry.";
  }

  if (lower.includes("429") || lower.includes("rate limit") || lower.includes("too many requests")) {
    return "Solana RPC rate-limited. Please wait a moment and try again.";
  }

  return extractFailureSummary(combined) || "Transaction failed on Solana.";
}
