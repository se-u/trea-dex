import type { Commitment, Connection } from "@solana/web3.js";

/**
 * Confirms a transaction signature by racing WebSocket `confirmTransaction`
 * against periodic HTTP `getSignatureStatuses` polling. Prevents 30s timeouts
 * when a fast RPC (e.g. Surfpool) finalizes before `signatureSubscribe` arrives.
 */
export async function confirmSignature(
  connection: Connection,
  signature: string,
  commitment: Commitment = "confirmed",
  timeoutMs = 30_000
): Promise<void> {
  let done = false;

  const wsPromise = connection
    .confirmTransaction(signature, commitment)
    .then((res) => {
      if (res.value.err) {
        throw new Error(`Transaction failed: ${JSON.stringify(res.value.err)}`);
      }
    });

  const pollPromise = (async () => {
    const startedAt = Date.now();
    while (!done && Date.now() - startedAt < timeoutMs) {
      await new Promise((r) => setTimeout(r, 600));
      if (done) return;
      try {
        const statuses = await connection.getSignatureStatuses([signature], {
          searchTransactionHistory: true,
        });
        const status = statuses.value[0];
        if (!status) continue;
        if (status.err) {
          throw new Error(`Transaction failed: ${JSON.stringify(status.err)}`);
        }
        if (
          status.confirmationStatus === "confirmed" ||
          status.confirmationStatus === "finalized"
        ) {
          return;
        }
      } catch (err) {
        // Re-throw on-chain execution errors; ignore transient RPC poll hiccups
        if (err instanceof Error && err.message.startsWith("Transaction failed:")) {
          throw err;
        }
      }
    }
    throw new Error(
      `Transaction was not confirmed in ${(timeoutMs / 1000).toFixed(2)} seconds. Check signature ${signature}.`
    );
  })();

  try {
    await Promise.race([wsPromise, pollPromise]);
  } finally {
    done = true;
  }
}
