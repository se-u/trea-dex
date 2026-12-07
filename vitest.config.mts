import { defineConfig } from "vitest/config";

// Web unit tests run from the repo root because the root is where vitest and
// the hoisted Solana/Anchor deps resolve. `resolve.conditions` keeps
// @solana/web3.js and @pm-amm/sdk on the ESM entry points under `web/node_modules`.
export default defineConfig({
  resolve: { conditions: ["node", "import"], mainFields: ["module", "main"] },
  test: { include: ["web/src/**/*.test.ts", "tests/**/*.test.ts"], environment: "node" },
});
