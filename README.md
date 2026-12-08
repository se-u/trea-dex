# Treasol (Trea DEX) — Cross-Market Liquidation Shield on Solana

Treasol pairs **Velocity Perpetuals** with **Time-Decaying Gaussian-CDF Prediction Markets (`$PREDICT` pm-AMM)** so traders can protect leveraged perp positions against sudden wick liquidations in a single atomic transaction, with trustless on-chain settlement via **Velocity Oracle** and **Reclaim Protocol zkTLS Ed25519 Proofs**.

- **Live App:** https://trea.fokas.id
- **Hosted Surfpool RPC:** `https://rpc.fokas.id` (auto-selected on non-localhost deployments via the **Trea Surfpool Demo** preset)

---

## Core Architecture

### 1. Cross-Market Liquidation Shield (`trea_hedge` + `pm_amm` + `velocity`)
When a trader opens a leveraged perp position (e.g. `SOL-PERP 5x LONG`), Treasol automatically pairs it with an opposing binary outcome market (`NO` below strike for Longs, `YES` above strike for Shorts) and registers an on-chain `HedgePolicy` PDA in `trea_hedge`.
- **Direction & Strike Invariant** (`programs/trea-hedge/src/instructions/hedge_policy.rs`): Enforces `is_long != hedge_is_yes` and validates the hedge strike against `entry_price` and `liquidation_price`.
- **Single-Tx Atomicity** (`buildAtomicPerpHedgeTx` in `web/src/lib/trea-hedge.ts`): Extracts the raw `pm_amm::swap` instruction (`pmClient.ix.swap`), combines it with Velocity Perps order instructions and `register_hedge_policy` into a `VersionedTransaction` (`compileToV0Message` with optional Address Lookup Tables), and simulates atomically (fail-fast, no partial split-tx execution).

### 2. Gaussian-CDF Time-Decaying pm-AMM
Treasol integrates the `$PREDICT` pm-AMM curve (`web/src/lib/predictive.ts`) where liquidity decays smoothly toward expiry so binary option pricing remains arbitrage-free:
- **Effective Liquidity**: $L_{\text{eff}} = L_0 \sqrt{T - t}$
- **Implied YES Probability**: $P(\text{YES}) = \Phi\!\left(\frac{y - x}{L_{\text{eff}}}\right)$, where $\Phi$ is the standard normal CDF
- **Invariant Curve**: $x = L_{\text{eff}}(u\Phi(u) + \phi(u) - u)$, $y = L_{\text{eff}}(u\Phi(u) + \phi(u))$ with a 2% USDC-leg swap fee and free `YES <-> NO` conversions.

### 3. Trustless Resolution (Zero Admin Veto)
Markets are initialized with a zero-data `resolver_authority` PDA (`[b"authority", market.key()]`) as the sole `pm_amm` resolution authority—no admin key can override outcomes:
- **Velocity Oracle (`resolve_with_velocity_oracle.rs`)**: Permissionless crank after `expiry` reading `price_e8` and `publish_time` from Velocity's `PythLazerOracle` account.
- **zkTLS Ed25519 Verification (`resolve_with_zktls.rs`)**: Validates `claim_info_hash == expected_condition_hash` and inspects `sysvar::instructions` to verify that the immediately preceding instruction in the same transaction is a valid `Ed25519SigVerify111111111111111111111111111` precompile call signing `claim_info_hash` with `proof_signature` and a non-zero Reclaim witness public key.
- **24h Timelocked Dispute Fallback (`admin_resolve_after_grace`)**: If an Event zkTLS market remains unresolved 24 hours past `expiry` (`ADMIN_DISPUTE_GRACE_SECS = 86_400`), `reclaim_verifier.authority` can settle it via `admin_resolve_after_grace` (surfaced as `In Review` in the UI during the grace window).

### 4. Auto-LP Vaults (`Protocol Vault #0` & `Community Vaults`)
Passive LPs deposit USDC into `LpVault` PDAs (`programs/trea-hedge/src/instructions/lp_vault.rs`) with virtual-offset `u128` share accounting, on-chain per-market allocation caps, idle liquidity buffers, and segregated `accrued_operator_fees` on realized profit (`claim_operator_fees`). The off-chain keeper (`scripts/lp-vault-keeper.ts`) automatically withdraws LP shares before expiry (respecting `alloc_cooldown_secs`), redeems/claims USDC, and rotates freed liquidity into thin/new active `pm_amm` markets in the same tick.

### 5. Non-Custodial 2-Gate Session & Visual Copilot
- **Non-Custodial 2-Gate Execution**: Trades sign via an isolated Trading Account keypair encrypted locally with WebCrypto `AES-GCM` + IndexedDB (24h TTL, 60m idle auto-lock, domain-bound `v2` signing message).
- **Read-Only Visual Copilot**: `supabase/functions/market-agent` routes across Cerebras (`gpt-oss-120b`) and Gemini (`gemini-2.5-flash`) with a `100k tokens/week` per-wallet quota (`ai_token_usage`), analyzing oracle prices, funding rates, and pm-AMM odds to render decision cards with a **Prefill Order Ticket** action—never executing transactions autonomously.

---

## Program IDs (Hosted & Local Surfpool Mainnet Fork)

Hosted Surfpool RPC: `https://rpc.fokas.id` (selectable in the UI via the **Trea Surfpool Demo** RPC preset; non-localhost deployments default to it automatically).

| Program | Address | Purpose |
|---|---|---|
| `trea_hedge` | `2ZBcyqxeFq3VWGuiGK1G2VX3r6irC5wzrqs16HwYm84y` | `MarketRule`, `HedgePolicy`, Velocity & zkTLS Ed25519 resolver |
| `pm_amm` | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` | Gaussian-CDF binary prediction market AMM |
| `velocity` | `vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P` | Perpetuals margin, vAMM & PythLazerOracle |
| `trea_core` | `E42yC9FK9ZJyJthH83f3TodsUGQDVGT5nV8gYbQZK5tE` | Vault, permit & conditional TP/SL order helpers |

---

## How CoinGecko API Is Used

CoinGecko API data (`web/src/lib/coingecko.ts`, `web/src/lib/multi-price.ts`) drives market pricing, basis telemetry, and execution context on `/trade`:
- **Spot Anchor & Perp-Spot Basis (`fetchCoinGeckoSpotPrices`)**: Supplies an independent spot reference price (`CG Anchor`) to compute real-time **Perp-Spot Basis (%)** (highlighted in amber when `|basis| >= 0.35%`) and anti-spike composite pricing alongside Pyth and Velocity.
- **OHLCV Candlestick History (`fetchCoinGeckoOhlc`)**: Feeds candlestick history on `/trade` and High/Low swing range charts on `/stats`.
- **Perp Orderbook Depth & Funding (`fetchCoinGeckoPerpOrderBook`)**: Populates live orderbook ticker/spread depth, 24h change, volume, open interest, and funding telemetry.
- **Attribution**: Every chart, orderbook, leaderboard, and anchor strip displays `Data provided by CoinGecko` linking to `https://www.coingecko.com/en/api`.

---

## How Solana Is Used

- **Atomic Perps + Hedge Execution**: Combines Velocity Perps orders, `$PREDICT` pm-AMM swaps, and `trea_hedge::register_hedge_policy` into a single Solana `VersionedTransaction`.
- **On-Chain Programs & PDAs**: `trea_hedge` enforces `MarketRule`, `HedgePolicy`, zero-admin `resolver_authority` PDAs, `Ed25519SigVerify` zkTLS settlement, and `LpVault` / `VaultMarketAllocation` / `VaultDepositor` accounting.
- **Wallet & 2-Gate Session**: Users connect any Solana wallet (Phantom/Solflare), fund an isolated Trading Account keypair, and execute popup-free on-chain trades with real-time telemetry on `/stats`.

---

## Screenshots

- ![Trade Terminal & Wick Shield](docs/screenshots/trade-wick-shield.png)
- ![Outcomes Directory](docs/screenshots/outcomes-directory.png)
- ![Outcome Detail](docs/screenshots/outcome-detail.png)
- ![Auto-LP Vaults](docs/screenshots/vaults-directory.png)

---

## Running Locally (Surfpool / Mainnet Fork)

1. **Install dependencies**:
   ```bash
   pnpm install
   ```
2. **Configure environment** (never commit real API keys):
   - Copy `.env.example` to `.env` (keeper & RPC config)
   - Copy `web/.env.example` to `web/.env` (frontend Vite config)
3. **Start Surfpool local mainnet fork & deploy `trea_hedge`**:
   ```bash
   surfpool start
   anchor build -p trea_hedge && anchor deploy -p trea_hedge
   ```
4. **Start the Keepers (Oracle + 5m Rolling Markets & Auto-LP Vault)**:
   ```bash
   npx tsx scripts/surfpool-velocity-keeper.ts
   npx tsx scripts/lp-vault-keeper.ts
   ```
   **Using Live zkTLS (Reclaim Protocol):**
   - Set `ZKTLS_MODE=live` and either `RECLAIM_ORG_TOKEN` or `RECLAIM_APP_ID` + `RECLAIM_APP_SECRET` in `.env`.
   - When `ZKTLS_MODE=live` is set in `.env`:
     - The Outcome verification UI (`ReclaimVerifyPanel` via `/api/reclaim/config`) automatically defaults to **Live zkFetch (`@reclaimprotocol/zk-fetch`)**.
     - `scripts/surfpool-velocity-keeper.ts` resolves expired Event zkTLS markets using live `ReclaimClient.zkFetch` proofs (otherwise `off` skips event resolution, or `mock` uses mirror proofs).
     - Run standalone zkTLS & real-case settlement proofs with:
       ```bash
       pnpm e2e:zktls            # mirror-mock zkFetch proof flow (pass --live for live zkFetch)
       pnpm e2e:real-case        # Velocity Oracle + zkTLS end-to-end claimWinnings proof
       ```
5. **Run the web app**:
   ```bash
   pnpm dev:web
   ```
6. **Run tests & production build**:
   ```bash
   make verify           # 24 Rust tests + 93 TypeScript tests + tsc & Vite build
   make verify-surfpool  # Verify deployed trea_hedge ELF hash on local Surfpool fork
   ```

---

## What Was Built During the Hackathon

- **New on-chain program (`programs/trea-hedge`)**: `MarketRule`, `HedgePolicy` direction/strike invariants, zero-data `resolver_authority` PDAs, permissionless `resolve_with_velocity_oracle` & `resolve_with_pyth`, `Ed25519SigVerify` sysvar introspection (`resolve_with_zktls`), and `LpVault` / `VaultMarketAllocation` / `VaultDepositor` virtual-offset `u128` accounting.
- **Atomic execution & keeper (`web/src/lib/trea-hedge.ts`, `web/src/lib/executePerpWithShield.ts`, `scripts/lp-vault-keeper.ts`)**: Single `VersionedTransaction` (`compileToV0Message`) pairing Velocity Perps orders with `$PREDICT` pm-AMM swaps and `register_hedge_policy`, plus an Auto-LP Vault keeper.
- **Pro-Terminal UI & risk telemetry (`web/src/pages/`, `web/src/lib/coingecko.ts`)**: `/trade` Perps + Wick Shield with CoinGecko Spot Anchor, Perp-Spot Basis, and OHLCV charts, `/outcomes` & `/outcomes/:marketId`, `/vaults`, and non-custodial 2-gate session encryption (`web/src/lib/tradingAccount.ts`).
- **External / pre-existing dependencies**: Integrates Velocity Perps (`vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P`), `$PREDICT` pm-AMM (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`), and `trea_core` (`E42yC9FK9ZJyJthH83f3TodsUGQDVGT5nV8gYbQZK5tE`).

---

## What Works Today (Receipts & Boundaries)

Everything on-chain for `trea_hedge` runs against a **Surfpool mainnet fork** — both the hosted demo RPC (`https://rpc.fokas.id`) and local Surfpool (`http://127.0.0.1:8899`) — rather than Solana `mainnet-beta`. `trea_hedge` is not deployed to `mainnet-beta` as of writing (`web/src/config.ts`).

### Observed & Verified
- **Hosted Surfpool RPC (`https://rpc.fokas.id`)**: `trea_hedge` (`2ZBcyqxeFq3VWGuiGK1G2VX3r6irC5wzrqs16HwYm84y`) is deployed and executable on the hosted Surfpool fork (`Trea Surfpool Demo` preset in `web/src/config.ts`).
- **Byte-for-byte Surfpool deployment (`make verify-surfpool`)**: `trea_hedge` (`2ZBcyqxeFq3VWGuiGK1G2VX3r6irC5wzrqs16HwYm84y`) on `http://127.0.0.1:8899` matches `target/deploy/trea_hedge.so` (`SHA-256: dc1099ccfdf4bce12645c3537c8eef1b10075567e192bfd2329c5fb34d2c479d`).
- **Automated test suite (`make verify`)**:
  - `cargo test`: **24/24 passed** (`trea-core`: 1, `trea-hedge`: 23 — covering `hedge_policy`, `lp_vault`, `resolve_with_pyth`, `resolve_with_velocity_oracle`, `resolve_with_zktls` including `test_admin_dispute_grace_guard`).
  - `pnpm test`: **10 test files, 93/93 passed** (Gaussian-CDF `predictive.ts` math, `velocity-perps.ts` multi-instruction tx builder, `executePerpWithShield.ts` atomic v0 tx & fail-fast, `agentPolicy.ts` bounds, `copilot.ts`, `programGuards.ts`, `stableBalance.ts`, `solanaErrors.ts`, `tradingAccount.ts`, `tests/reclaim-verification.test.ts`).
  - `pnpm build:web`: `tsc && vite build` clean (2,351 modules).
- **Observed negative-path refusals on Surfpool (`scripts/e2e-shield.ts`)**:
  - `create_velocity_market` locks `pm_amm` resolution authority to `resolver_authority` PDA (`9F5du5re1ZHNm8FtqhZusMZaMFwH9ZaGx4AayZsm4Caw`).
  - Manual resolution by creator or admin is rejected on-chain with `Unauthorized (6008)`.
  - `ResolveWithVelocityOracle` when oracle `publish_time < expiry` is rejected on-chain with `PriceBeforeExpiry (6002)` (`9,915 / 200,000 CU`).
- **zkTLS payload shaping (`scripts/e2e-zktls.ts`)**: Reclaim proof transforms to on-chain format (`signatureBytesLen: 65`) in mirror-mock mode.

### Built, Not Observed End-to-End on Mainnet-Beta
- **Mainnet-beta execution of `trea_hedge`**: `trea_hedge` is deployed on the hosted Surfpool mainnet fork (`https://rpc.fokas.id`) and local Surfpool; public `mainnet-beta` clusters reject `trea_hedge` instructions until deployed there.
- **Live Reclaim witness attestation**: Automated tests exercise Reclaim mirror-mock mode (`mode: "mock"`) and on-chain `Ed25519SigVerify` sysvar checks; live external Reclaim witness network calls depend on external witness availability.

### Deliberately Absent
- **Autonomous AI execution**: The Visual Copilot (`supabase/functions/market-agent`) is strictly read-only and prefills the order ticket; it never holds keys or signs transactions.
- **Admin override on market resolution**: `resolver_authority` is a zero-data PDA with no admin veto instruction.

---

## Engineering Decisions (Why, Not Just What)

1. **Single `VersionedTransaction` + Address Lookup Table (`web/src/lib/trea-hedge.ts`)**: Splitting Perp open and pm-AMM hedge into two transactions creates a partial-execution window where a trader holds unhedged leverage. Extracting `pmClient.ix.swap` and compiling with Velocity Perps + `register_hedge_policy` into a v0 message keeps execution atomic inside Solana's 1,232-byte limit.
2. **Zero-data `resolver_authority` PDA (`programs/trea-hedge/src/instructions/create_*.rs`)**: Passing market authority to `[b"authority", market.key()]` guarantees neither the creator nor protocol admin can override an outcome; only deterministic oracle or zkTLS instructions can CPI-resolve.
3. **`Ed25519SigVerify` sysvar introspection (`resolve_with_zktls.rs`)**: Verifying Ed25519 signatures directly inside BPF wastes compute units. Requiring the preceding instruction in the same transaction to be the native `Ed25519SigVerify` precompile over `claim_info_hash` keeps verification cheap and trustless.
4. **Virtual-offset `u128` LP share math (`lp_vault.rs`)**: Standard `assets / total_shares` vaults are vulnerable to first-depositor inflation attacks. Adding virtual offsets and rounding down on both deposit and withdrawal prevents share-price manipulation, while `accrued_operator_fees` isolates fees to realized profit.
5. **CoinGecko Spot Anchor & Basis guard (`web/src/lib/coingecko.ts`, `RpcStatusBar.tsx`)**: Comparing Velocity perp mark price against CoinGecko spot (`|basis| >= 0.35%` highlighted in amber) and anchoring composite pricing (`multi-price.ts`) surfaces spot-perp divergence alongside live OHLCV charts.
