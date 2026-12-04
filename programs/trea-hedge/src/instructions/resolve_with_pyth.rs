use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

use crate::constants::{AUTHORITY_SEED, MARKET_RULE_SEED, MAX_PRICE_AGE_SECS, PM_AMM_PROGRAM_ID};
use crate::errors::ResolverError;
use crate::pm_amm_cpi::{cpi_resolve_market, PmAmmSide};
use crate::state::MarketRule;

/// Pure deterministic Pyth price evaluation with staleness, expiry, exponent, and confidence guards.
pub fn evaluate_pyth_price(
    price: i64,
    conf: u64,
    exponent: i32,
    publish_time: i64,
    now: i64,
    expiry: i64,
    target_price: i64,
    target_exponent: i32,
    max_conf_bps: u16,
    max_age_secs: u64,
) -> Result<bool> {
    require!(now >= expiry, ResolverError::NotExpiredYet);
    require!(publish_time >= expiry, ResolverError::PriceBeforeExpiry);
    require!(price > 0, ResolverError::StaleOrInvalidPrice);
    require!(exponent == target_exponent, ResolverError::ExponentMismatch);

    let age = now.checked_sub(publish_time).ok_or(ResolverError::StaleOrInvalidPrice)?;
    require!(
        age >= 0 && (age as u64) <= max_age_secs,
        ResolverError::StaleOrInvalidPrice
    );

    let conf_bps = (conf as u128)
        .checked_mul(10_000)
        .ok_or(ResolverError::MathOverflow)?
        .checked_div(price as u128)
        .ok_or(ResolverError::MathOverflow)?;
    require!(
        conf_bps <= max_conf_bps as u128,
        ResolverError::ConfidenceTooWide
    );

    Ok(price >= target_price)
}

pub fn resolve_with_pyth(ctx: Context<ResolveWithPyth>) -> Result<()> {
    let rule = &mut ctx.accounts.market_rule;
    let clock = Clock::get()?;

    require!(!rule.resolved, ResolverError::AlreadyResolved);
    require!(clock.unix_timestamp >= rule.expiry, ResolverError::NotExpiredYet);

    let price_data = ctx
        .accounts
        .price_update
        .get_price_no_older_than(&clock, MAX_PRICE_AGE_SECS, &rule.feed_id)
        .map_err(|_| error!(ResolverError::StaleOrInvalidPrice))?;

    let yes_wins = evaluate_pyth_price(
        price_data.price,
        price_data.conf,
        price_data.exponent,
        price_data.publish_time,
        clock.unix_timestamp,
        rule.expiry,
        rule.target_price,
        rule.target_exponent,
        rule.max_conf_bps,
        MAX_PRICE_AGE_SECS,
    )?;

    let winning_side = if yes_wins {
        PmAmmSide::Yes
    } else {
        PmAmmSide::No
    };

    let market_key = rule.market;
    let authority_seeds: &[&[u8]] = &[AUTHORITY_SEED, market_key.as_ref(), &[rule.authority_bump]];

    cpi_resolve_market(
        &ctx.accounts.pm_amm_program.to_account_info(),
        &ctx.accounts.resolver_authority.to_account_info(),
        &ctx.accounts.market.to_account_info(),
        winning_side,
        &[authority_seeds],
    )?;

    rule.resolved = true;
    rule.winning_yes = yes_wins;
    rule.resolved_price = price_data.price;
    rule.resolved_at = clock.unix_timestamp;

    Ok(())
}

#[derive(Accounts)]
pub struct ResolveWithPyth<'info> {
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

    pub price_update: Account<'info, PriceUpdateV2>,

    /// CHECK: Exact `pm_amm` program ID constraint.
    #[account(address = PM_AMM_PROGRAM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_yes_wins_at_or_above_target() {
        let res = evaluate_pyth_price(
            15_000_000_000, // $150.00 at -8
            5_000_000,      // $0.05 conf (~3.3 bps)
            -8,
            1_700_000_010,
            1_700_000_020,
            1_700_000_000,
            15_000_000_000,
            -8,
            100,
            300,
        )
        .unwrap();
        assert!(res);
    }

    #[test]
    fn test_no_wins_below_target() {
        let res = evaluate_pyth_price(
            14_999_999_999,
            5_000_000,
            -8,
            1_700_000_010,
            1_700_000_020,
            1_700_000_000,
            15_000_000_000,
            -8,
            100,
            300,
        )
        .unwrap();
        assert!(!res);
    }

    #[test]
    fn test_rejects_before_expiry() {
        let err = evaluate_pyth_price(
            15_500_000_000,
            5_000_000,
            -8,
            1_699_999_990,
            1_699_999_995,
            1_700_000_000,
            15_000_000_000,
            -8,
            100,
            300,
        )
        .unwrap_err();
        assert_eq!(err, error!(ResolverError::NotExpiredYet));
    }

    #[test]
    fn test_rejects_price_published_before_expiry() {
        let err = evaluate_pyth_price(
            15_500_000_000,
            5_000_000,
            -8,
            1_699_999_999,
            1_700_000_010,
            1_700_000_000,
            15_000_000_000,
            -8,
            100,
            300,
        )
        .unwrap_err();
        assert_eq!(err, error!(ResolverError::PriceBeforeExpiry));
    }

    #[test]
    fn test_rejects_wide_confidence() {
        // conf = $2.00 on $150.00 = 133 bps > 100 bps
        let err = evaluate_pyth_price(
            15_000_000_000,
            200_000_000,
            -8,
            1_700_000_010,
            1_700_000_020,
            1_700_000_000,
            15_000_000_000,
            -8,
            100,
            300,
        )
        .unwrap_err();
        assert_eq!(err, error!(ResolverError::ConfidenceTooWide));
    }

    #[test]
    fn test_rejects_stale_price() {
        let err = evaluate_pyth_price(
            15_000_000_000,
            5_000_000,
            -8,
            1_700_000_010,
            1_700_000_400, // 390s > 300s max_age
            1_700_000_000,
            15_000_000_000,
            -8,
            100,
            300,
        )
        .unwrap_err();
        assert_eq!(err, error!(ResolverError::StaleOrInvalidPrice));
    }

    #[test]
    fn test_rejects_exponent_mismatch() {
        let err = evaluate_pyth_price(
            15_000_000_000,
            5_000_000,
            -6,
            1_700_000_010,
            1_700_000_020,
            1_700_000_000,
            15_000_000_000,
            -8,
            100,
            300,
        )
        .unwrap_err();
        assert_eq!(err, error!(ResolverError::ExponentMismatch));
    }
}
