# For Judges

Everything below can be verified locally without private keys.

## Check It in 3 Minutes

| Do | What You Should See |
|---|---|
| Run `make verify` | Runs all **24 Rust unit & negative-guard tests** (`trea-core` + `trea-hedge`), all **93 TypeScript unit, atomic-tx, agent-policy, Velocity, pm-AMM & zkTLS tests**, and the **TypeScript + Vite production build** (`web/dist`). |
| Open `/trade` (Perps + Wick Shield) | Live Pyth Hermes & CoinGecko Spot Anchor prices, real-time **Perp-Spot Basis (%)** (amber warning at `|basis| >= 0.35%`), CoinGecko OHLCV candlestick chart, and atomic Perp + `$PREDICT` pm-AMM hedge execution. |
| Open `/outcomes` & `/outcomes/:marketId` | Pro-Terminal binary prediction markets directory and 8/4 split detail view with real-time **Price To Beat vs Live Pyth Price** chart, Gaussian-CDF probability curve, order ticket, and Reclaim zkTLS Ed25519 verification (`ZKTLS_MODE=live` or mock). |
| Open `/vaults` & `/stats` | Auto-LP Vaults (`LpVault` PDAs with `u128` virtual-offset shares, automatic expiry withdrawal & rotation) and live on-chain `MarketRule` / `pm-AMM` reserve telemetry. |

## Claims & Empirical Proof

| # | Claim | Code Location | Automated Test |
|---|---|---|---|
| C1 | Hedge policy enforces opposing direction (`is_long != hedge_is_yes`), non-zero stake, and valid strike vs entry/liquidation price | `programs/trea-hedge/src/instructions/hedge_policy.rs` | `valid_long_and_short_hedges_pass`, `mismatched_direction_is_rejected`, `wrong_side_strike_is_rejected`, `zero_stake_is_rejected` |
| C2 | Market resolution is permissionless via zero-data `resolver_authority` PDA and enforces `publish_time >= expiry`, staleness, `exponent` match, and `conf <= max_conf_bps` | `programs/trea-hedge/src/instructions/resolve_with_pyth.rs`, `resolve_with_velocity_oracle.rs` | 12 Rust tests across `resolve_with_pyth::tests` and `resolve_with_velocity_oracle::tests` |
| C3 | zkTLS resolution verifies `claim_info_hash == expected_condition_hash`, inspects `sysvar::instructions` for a preceding `Ed25519SigVerify` precompile call, and enforces a 24h timelock (`86_400s`) on `admin_resolve_after_grace` | `programs/trea-hedge/src/instructions/resolve_with_zktls.rs` | `test_zktls_proof_valid_and_rejects_invalid`, `test_admin_dispute_grace_guard`, `tests/reclaim-verification.test.ts` (3 tests), `scripts/e2e-real-case.ts` |
| C4 | Auto-LP Vault resists first-depositor inflation attacks via virtual offsets, rounds down on deposit/withdraw, and takes operator fees only on realized profit | `programs/trea-hedge/src/instructions/lp_vault.rs` | `resists_first_depositor_inflation_attack`, `rounds_down_on_deposit_and_withdraw`, `computes_performance_fee_only_on_profit` |
| C5 | Gaussian-CDF time-decaying pm-AMM math, Velocity multi-instruction tx building, and non-custodial 2-gate session encryption | `web/src/lib/predictive.ts`, `web/src/lib/velocity-perps.ts`, `web/src/lib/tradingAccount.ts` | `predictive.test.ts` (37 tests), `velocity-perps.test.ts` (16 tests), `tradingAccount.test.ts` (4 tests) |

## Program Addresses (Hosted & Local Surfpool Mainnet Fork)

- **Hosted Surfpool RPC:** `https://rpc.fokas.id` (`Trea Surfpool Demo` preset in `web/src/config.ts`, default on non-localhost deployments)
- **Local Surfpool RPC:** `http://127.0.0.1:8899` (`Surfpool Local` preset)

| Component | Address |
|---|---|
| `trea_hedge` (This Repo) | `2ZBcyqxeFq3VWGuiGK1G2VX3r6irC5wzrqs16HwYm84y` |
| `trea_core` (This Repo) | `E42yC9FK9ZJyJthH83f3TodsUGQDVGT5nV8gYbQZK5tE` |
| `$PREDICT pm-AMM` | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| `Velocity Perps` | `vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P` |
| `USDC` Collateral | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
