use anchor_lang::prelude::*;

#[error_code]
pub enum ResolverError {
    #[msg("Market has already been resolved")]
    AlreadyResolved,
    #[msg("Market has not expired yet")]
    NotExpiredYet,
    #[msg("Pyth price publish_time is earlier than market expiry")]
    PriceBeforeExpiry,
    #[msg("Pyth price is stale or invalid")]
    StaleOrInvalidPrice,
    #[msg("Pyth price confidence interval exceeds max_conf_bps")]
    ConfidenceTooWide,
    #[msg("Pyth price exponent does not match target_exponent")]
    ExponentMismatch,
    #[msg("Invalid market expiry timestamp")]
    InvalidExpiry,
    #[msg("Invalid max_conf_bps (must be 1..=500)")]
    InvalidMaxConfBps,
    #[msg("Invalid target price (must be > 0)")]
    InvalidTargetPrice,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Hedge outcome direction mismatches perp side (Long requires NO, Short requires YES)")]
    HedgeDirectionMismatch,
    #[msg("Hedge strike or liquidation price is on the wrong side of entry price")]
    InvalidHedgeStrike,
    #[msg("Hedge stake amount must be greater than zero")]
    InvalidHedgeStake,
    #[msg("Unsupported Velocity asset code (must be 0=SOL, 1=BTC, 2=ETH)")]
    InvalidVelocityAsset,
    #[msg("Velocity oracle account does not match rule")]
    InvalidVelocityOracle,
    #[msg("MarketRule kind does not match this resolver instruction")]
    InvalidRuleKind,
    #[msg("Initial liquidity L_0 must be greater than zero")]
    InvalidInitialLiquidity,
    #[msg("Source URL is empty or exceeds 128 bytes")]
    InvalidSourceUrl,
    #[msg("Invalid or empty zkTLS Reclaim proof payload")]
    InvalidZkTlsProof,
    #[msg("Dispute grace period (24h post-expiry) has not elapsed yet")]
    GracePeriodNotElapsed,
    #[msg("Vault is currently paused")]
    VaultPaused,
    #[msg("Invalid vault configuration parameter")]
    InvalidVaultConfig,
    #[msg("Vault deposit or withdrawal amount must be greater than zero")]
    InvalidVaultAmount,
    #[msg("Unauthorized vault admin or keeper")]
    UnauthorizedVaultSigner,
    #[msg("Insufficient idle USDC liquidity in vault")]
    InsufficientVaultIdleLiquidity,
    #[msg("Withdrawal cooldown active after recent deposit")]
    WithdrawCooldownActive,
    #[msg("Allocation exceeds per-market cap")]
    AllocationCapExceeded,
    #[msg("Allocation violates minimum idle buffer")]
    IdleBufferViolation,
    #[msg("Market is too close to expiry for vault allocation")]
    MarketTooCloseToExpiry,
    #[msg("Per-market allocation cooldown active")]
    AllocationCooldownActive,
    #[msg("Invalid SPL token account or mint")]
    InvalidTokenAccount,
    #[msg("Velocity perp_user PDA does not match user")]
    InvalidPerpUser,
}
