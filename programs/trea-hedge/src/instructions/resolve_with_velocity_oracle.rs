use anchor_lang::prelude::*;

use crate::constants::{
    AUTHORITY_SEED, MARKET_RULE_SEED, MAX_PRICE_AGE_SECS, PM_AMM_PROGRAM_ID, RULE_KIND_VELOCITY,
    VELOCITY_ORACLE_MIN_LEN,
};
use crate::errors::ResolverError;
use crate::pm_amm_cpi::{cpi_resolve_market, PmAmmSide};
use crate::state::MarketRule;

/// Reads `price_e8` (i64 @ offset 8) and `publish_time` (i64 @ offset 16) from a Velocity `PythLazerOracle` account.
pub fn read_velocity_oracle_price(data: &[u8]) -> Result<(i64, i64)> {
    require!(
        data.len() >= VELOCITY_ORACLE_MIN_LEN,
        ResolverError::StaleOrInvalidPrice
    );
    let price_e8 = i64::from_le_bytes(
        data[8..16]
            .try_into()
            .map_err(|_| error!(ResolverError::StaleOrInvalidPrice))?,
    );
    let publish_time = i64::from_le_bytes(
        data[16..24]
            .try_into()
            .map_err(|_| error!(ResolverError::StaleOrInvalidPrice))?,
    );
    Ok((price_e8, publish_time))
}

pub fn evaluate_velocity_price(
    price_e8: i64,
    publish_time: i64,
    now: i64,
    expiry: i64,
    target_price_e8: i64,
    is_greater_or_equal: bool,
    max_age_secs: u64,
) -> Result<bool> {
    require!(now >= expiry, ResolverError::NotExpiredYet);
    require!(price_e8 > 0, ResolverError::StaleOrInvalidPrice);
    require!(publish_time >= expiry, ResolverError::PriceBeforeExpiry);

    let age = now
        .checked_sub(publish_time)
        .ok_or(ResolverError::StaleOrInvalidPrice)?;
    require!(
        age >= 0 && (age as u64) <= max_age_secs,
        ResolverError::StaleOrInvalidPrice
    );

    Ok(if is_greater_or_equal {
        price_e8 >= target_price_e8
    } else {
        price_e8 < target_price_e8
    })
}

pub fn resolve_with_velocity_oracle(ctx: Context<ResolveWithVelocityOracle>) -> Result<()> {
    let rule = &mut ctx.accounts.market_rule;
    let clock = Clock::get()?;

    require!(!rule.resolved, ResolverError::AlreadyResolved);
    require!(
        rule.rule_kind == RULE_KIND_VELOCITY,
        ResolverError::InvalidRuleKind
    );
    require!(
        clock.unix_timestamp >= rule.expiry,
        ResolverError::NotExpiredYet
    );
    require_keys_eq!(
        ctx.accounts.velocity_oracle.key(),
        rule.velocity_oracle,
        ResolverError::InvalidVelocityOracle
    );

    let oracle_data = ctx.accounts.velocity_oracle.try_borrow_data()?;
    let (price_e8, publish_time) = read_velocity_oracle_price(&oracle_data)?;
    drop(oracle_data);

    let yes_wins = evaluate_velocity_price(
        price_e8,
        publish_time,
        clock.unix_timestamp,
        rule.expiry,
        rule.target_price,
        rule.is_greater_or_equal,
        MAX_PRICE_AGE_SECS,
    )?;

    let winning_side = if yes_wins {
        PmAmmSide::Yes
    } else {
        PmAmmSide::No
    };

    let market_key = rule.market;
    let authority_seeds: &[&[u8]] = &[
        AUTHORITY_SEED,
        market_key.as_ref(),
        &[rule.authority_bump],
    ];

    cpi_resolve_market(
        &ctx.accounts.pm_amm_program.to_account_info(),
        &ctx.accounts.resolver_authority.to_account_info(),
        &ctx.accounts.market.to_account_info(),
        winning_side,
        &[authority_seeds],
    )?;

    rule.resolved = true;
    rule.winning_yes = yes_wins;
    rule.resolved_price = price_e8;
    rule.resolved_at = clock.unix_timestamp;

    Ok(())
}

#[derive(Accounts)]
pub struct ResolveWithVelocityOracle<'info> {
    #[account(
        mut,
        seeds = [MARKET_RULE_SEED, market.key().as_ref()],
        bump = market_rule.bump,
        has_one = market
    )]
    pub market_rule: Account<'info, MarketRule>,

    /// CHECK: Zero-data PDA authority verified by seeds & bump.
    #[account(
        seeds = [AUTHORITY_SEED, market.key().as_ref()],
        bump = market_rule.authority_bump
    )]
    pub resolver_authority: UncheckedAccount<'info>,

    /// CHECK: `pm_amm` market account updated by CPI.
    #[account(mut)]
    pub market: UncheckedAccount<'info>,

    /// CHECK: Velocity `PythLazerOracle` account verified against `market_rule.velocity_oracle`.
    pub velocity_oracle: UncheckedAccount<'info>,

    /// CHECK: Exact `pm_amm` program ID constraint.
    #[account(address = PM_AMM_PROGRAM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_velocity_gte_yes_wins() {
        let mut raw = [0u8; 32];
        raw[8..16].copy_from_slice(&15_000_000_000i64.to_le_bytes()); // $150.00
        raw[16..24].copy_from_slice(&1_700_000_010i64.to_le_bytes());
        let (p, ts) = read_velocity_oracle_price(&raw).unwrap();
        assert!(evaluate_velocity_price(p, ts, 1_700_000_020, 1_700_000_000, 14_000_000_000, true, 300).unwrap());
    }

    #[test]
    fn test_velocity_lt_yes_wins_on_drop() {
        let yes = evaluate_velocity_price(
            13_000_000_000,
            1_700_000_010,
            1_700_000_020,
            1_700_000_000,
            13_500_000_000,
            false,
            300,
        )
        .unwrap();
        assert!(yes);
    }

    #[test]
    fn test_velocity_rejects_stale() {
        let err = evaluate_velocity_price(
            15_000_000_000,
            1_700_000_000,
            1_700_000_500,
            1_700_000_000,
            14_000_000_000,
            true,
            300,
        )
        .unwrap_err();
        assert!(err.to_string().contains("StaleOrInvalidPrice"));
    }

    #[test]
    fn test_velocity_rejects_before_expiry() {
        let err = evaluate_velocity_price(
            14_000_000_000,
            1_699_999_990,
            1_699_999_995,
            1_700_000_000,
            15_000_000_000,
            true,
            300,
        )
        .unwrap_err();
        assert!(err.to_string().contains("NotExpiredYet"));
    }

    #[test]
    fn test_velocity_rejects_publish_time_before_expiry() {
        let err = evaluate_velocity_price(
            14_000_000_000,
            1_699_999_995,
            1_700_000_010,
            1_700_000_000,
            15_000_000_000,
            true,
            300,
        )
        .unwrap_err();
        assert!(err.to_string().contains("PriceBeforeExpiry"));
    }
}
