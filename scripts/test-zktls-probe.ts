import fs from "fs";
import path from "path";
import {
  ReclaimClient,
  transformForOnchain,
  type OnchainProof,
  type Proof,
} from "@reclaimprotocol/zk-fetch";

const FIXTURE_PATH = path.resolve(process.cwd(), "scripts/fixtures/reclaim-proof.sample.json");

function buildMirrorMockProof(url: string, extractedParameterValues: Record<string, string>): Proof {
  const parameters = JSON.stringify({
    url,
    method: "GET",
    responseMatches: [{ type: "regex", value: '"usd":(?<solUsd>[0-9.]+)' }],
    responseRedactions: [{ jsonPath: "$.solana.usd" }],
  });
  const context = JSON.stringify({
    contextAddress: "0x0000000000000000000000000000000000000000",
    contextMessage: "trea-hedge-zktls-mock",
    extractedParameters: extractedParameterValues,
  });
  return {
    identifier: "0x" + "ab".repeat(32),
    claimData: {
      provider: "http",
      parameters,
      owner: "0x1111111111111111111111111111111111111111",
      timestampS: Math.floor(Date.now() / 1000),
      context,
      identifier: "0x" + "ab".repeat(32),
      epoch: 1,
    },
    signatures: ["0x" + "cd".repeat(64) + "1b"],
    witnesses: [{ id: "0x244897572368eadf65bfbc5aec98d8e5443a9072", url: "wss://witness.reclaimprotocol.org/ws" }],
    extractedParameterValues,
  };
}

async function runLiveZkFetch(): Promise<Proof> {
  const orgToken = process.env.RECLAIM_ORG_TOKEN;
  const appId = process.env.RECLAIM_APP_ID;
  const appSecret = process.env.RECLAIM_APP_SECRET;

  let client: ReclaimClient;
  if (orgToken) {
    client = new ReclaimClient({ orgToken, logs: true });
  } else if (appId && appSecret) {
    client = new ReclaimClient(appId, appSecret, true);
  } else {
    throw new Error(
      "Set RECLAIM_ORG_TOKEN (rorg_...) or RECLAIM_APP_ID + RECLAIM_APP_SECRET to run --live (uses 1 zkFetch slot)."
    );
  }

  const targetUrl = "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd";
  console.log(`[LIVE] Calling zkFetch on ${targetUrl} (consumes 1 slot)...`);
  const proof = await client.zkFetch(
    targetUrl,
    { method: "GET", useTee: false },
    {
      responseMatches: [{ type: "regex", value: '"usd":(?<solUsd>[0-9.]+)' }],
    }
  );

  fs.mkdirSync(path.dirname(FIXTURE_PATH), { recursive: true });
  fs.writeFileSync(FIXTURE_PATH, JSON.stringify(proof, null, 2));
  console.log(`[LIVE] Saved real Reclaim proof fixture to ${FIXTURE_PATH}`);
  return proof;
}

async function main() {
  const isLive = process.argv.includes("--live");
  const targetUrl = "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd";

  const proof: Proof = isLive
    ? await runLiveZkFetch()
    : fs.existsSync(FIXTURE_PATH)
      ? (JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8")) as Proof)
      : buildMirrorMockProof(targetUrl, { solUsd: "145.12" });

  const onchain: OnchainProof = transformForOnchain(proof);
  const sigHex = onchain.signedClaim.signatures[0] || "";
  const sigBytes = Buffer.from(sigHex.replace(/^0x/, ""), "hex");

  console.log(`\nMode: ${isLive ? "LIVE (@reclaimprotocol/zk-fetch)" : "MIRROR MOCK (0 quota used)"}`);
  console.log("Proof keys:", Object.keys(proof));
  console.log("claimData:", {
    provider: proof.claimData.provider,
    epoch: proof.claimData.epoch,
    timestampS: proof.claimData.timestampS,
    identifier: proof.claimData.identifier,
  });
  console.log("extractedParameterValues:", proof.extractedParameterValues);
  console.log("transformForOnchain(proof):", {
    claimInfoKeys: Object.keys(onchain.claimInfo),
    signedClaimKeys: Object.keys(onchain.signedClaim.claim),
    signatureBytesLen: sigBytes.length,
  });
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
