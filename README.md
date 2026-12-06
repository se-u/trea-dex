# Treasol (Trea DEX) — Cross-Market Liquidation Shield on Solana

Treasol pairs **Velocity Perpetuals** with **Time-Decaying Gaussian-CDF Prediction Markets (`$PREDICT` pm-AMM)** so traders can protect leveraged perp positions against sudden wick liquidations in a single atomic transaction, with trustless on-chain settlement via **Velocity Oracle** and **Reclaim Protocol zkTLS Ed25519 Proofs**.

---

## Core Architecture

### 1. Cross-Market Liquidation Shield (`trea_hedge` + `pm_amm` + `velocity`)
When a trader opens a leveraged perp position (e.g. `SOL-PERP 5x LONG`), Treasol automatically pairs it with an opposing binary outcome market (`NO` below strike for Longs, `YES` above strike for Shorts) and registers an on-chain `HedgePolicy` PDA in `trea_hedge`.
- **Direction & Strike Invariant** (`programs/trea-hedge/src/instructions/hedge_policy.rs`): Enforces `is_long != hedge_is_yes` and validates the hedge strike against `entry_price` and `liquidation_price`.
- **Single-Tx Atomicity** (`buildAtomicPerpHedgeTx` in `web/src/lib/trea-hedge.ts`): Extracts the raw `pm_amm::swap` instruction (`pmClient.ix.swap`), combines it with Velocity Perps order instructions and `register_hedge_policy` into a `VersionedTransaction` (`compileToV0Message` with optional Address Lookup Tables), and enforces Solana's `1232`-byte packet limit with automatic `Promise.all` fallback if exceeded.

### 2. Gaussian-CDF Time-Decaying pm-AMM
Treasol integrates the `$PREDICT` pm-AMM curve (`web/src/lib/predictive.ts`) where liquidity decays smoothly toward expiry so binary option pricing remains arbitrage-free:
- **Effective Liquidity**: $L_{\text{eff}} = L_0 \sqrt{T - t}$
- **Implied YES Probability**: $P(\text{YES}) = \Phi\!\left(\frac{y - x}{L_{\text{eff}}}\right)$, where $\Phi$ is the standard normal CDF
- **Invariant Curve**: $x = L_{\text{eff}}(u\Phi(u) + \phi(u) - u)$, $y = L_{\text{eff}}(u\Phi(u) + \phi(u))$ with a 2% USDC-leg swap fee and free `YES <-> NO` conversions.

### 3. Trustless Resolution (Zero Admin Veto)
Markets are initialized with a zero-data `resolver_authority` PDA (`[b"authority", market.key()]`) as the sole `pm_amm` resolution authority—no admin key can override outcomes:
- **Velocity Oracle (`resolve_with_velocity_oracle.rs`)**: Permissionless crank after `expiry` reading `price_e8` and `publish_time` from Velocity's `PythLazerOracle` account.
- **zkTLS Ed25519 Verification (`resolve_with_zktls.rs`)**: Validates `claim_info_hash == expected_condition_hash` and inspects `sysvar::instructions` to verify that the immediately preceding instruction in the same transaction is a valid `Ed25519SigVerify111111111111111111111111111` precompile call signing `claim_info_hash` with `proof_signature` and a non-zero Reclaim witness public key.

### 4. Non-Custodial Security & Visual Decision Copilot
- **Non-Custodial Execution**: Trades sign via an in-memory trading session keypair derived from the user's wallet signature or Pollar MFA session (`WalletSecurityTab.tsx`).
- **Read-Only Visual Copilot**: `supabase/functions/market-agent` analyzes Velocity Oracle prices, funding rates, and pm-AMM odds to render lightweight decision cards (`instrument_verdict`, `hedge_payoff`, `edge_finder`, `catalyst_matrix`) with a **Prefill Order Ticket** action—never executing transactions autonomously.

---

## Program IDs (Solana Mainnet / Surfpool Fork)

| Program | Address | Purpose |
|---|---|---|
| `trea_hedge` | `2ZBcyqxeFq3VWGuiGK1G2VX3r6irC5wzrqs16HwYm84y` | `MarketRule`, `HedgePolicy`, Velocity & zkTLS Ed25519 resolver |
| `pm_amm` | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` | Gaussian-CDF binary prediction market AMM |
| `velocity` | `vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P` | Perpetuals margin, vAMM & PythLazerOracle |
| `trea_core` | `AbnSM5AnHMmLEymv2KbEYWK8VVSZUouDnSVVpKhnLUWe` | Vault, permit & conditional TP/SL order helpers |

---

## How Solana & CoinGecko API Are Used

- **Solana**: On-chain perpetuals execution (Velocity), Gaussian-CDF pm-AMM swaps, `HedgePolicy` PDAs, `Ed25519SigVerify` zkTLS settlement, and live RPC telemetry in `/stats` (`Total Protected Perp Volume`, `pm-AMM Liquidity & Fees`, `Active Wick Liquidation Shields`, and `Recent Trustless Settlements`).
- **CoinGecko API**: Powers live spot prices, 24h perp orderbook depth fallback, OHLCV candles, and market briefings inside the `market-agent` copilot (`web/src/lib/coingecko.ts`).

---

## Running Locally (Surfpool / Mainnet Fork)

1. **Install dependencies**:
   ```bash
   pnpm install
   ```
2. **Configure environment**:
   Copy `web/.env.example` to `web/.env` and fill in your public Supabase / RPC values (never commit real API keys).
3. **Start Surfpool local mainnet fork** (optional, default RPC preset `http://127.0.0.1:8899`):
   ```bash
   surfpool start
   ```
4. **Run the web app**:
   ```bash
   pnpm dev:web
   ```
5. **Run tests & production build**:
   ```bash
   cargo test --manifest-path programs/trea-hedge/Cargo.toml
   pnpm exec vitest run tests/reclaim-verification.test.ts
   pnpm --prefix web build
   ```
