use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

use crate::constants::{HEDGE_POLICY_SEED, VELOCITY_PROGRAM_ID};
use crate::errors::ResolverError;
use crate::state::{HedgePolicy, MarketRule};

pub fn validate_hedge_policy_params(
    is_long: bool,
    hedge_is_yes: bool,
    entry_price: i64,
    liquidation_price: i64,
    target_price: i64,
    hedge_stake_amount: u64,
) -> Result<()> {
    require!(hedge_stake_amount > 0, ResolverError::InvalidHedgeStake);
    require!(
        entry_price > 0 && liquidation_price > 0 && target_price > 0,
        ResolverError::InvalidTargetPrice
    );
    // Long positions must hedge against downside (NO); Short positions must hedge against upside (YES).
    require!(is_long != hedge_is_yes, ResolverError::HedgeDirectionMismatch);

    if is_long {
        require!(
            target_price <= entry_price && liquidation_price <= entry_price,
            ResolverError::InvalidHedgeStrike
        );
    } else {
        require!(
            target_price >= entry_price && liquidation_price >= entry_price,
            ResolverError::InvalidHedgeStrike
        );
    }

    Ok(())
}

pub fn validate_perp_user_pda(user: &Pubkey, perp_user: &Pubkey) -> Result<()> {
    let subaccount_le = 0u16.to_le_bytes();
    let (expected_pda, _) = Pubkey::find_program_address(
        &[b"user", user.as_ref(), &subaccount_le],
        &VELOCITY_PROGRAM_ID,
    );
    require_keys_eq!(*perp_user, expected_pda, ResolverError::InvalidPerpUser);
    Ok(())
}

#[derive(Accounts)]
pub struct RegisterHedgePolicy<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    pub market_rule: Account<'info, MarketRule>,

    #[account(
        init,
        payer = user,
        space = HedgePolicy::LEN,
        seeds = [HEDGE_POLICY_SEED, user.key().as_ref(), market_rule.key().as_ref()],
        bump
    )]
    pub hedge_policy: Account<'info, HedgePolicy>,

    /// CHECK: Velocity User PDA associated with this hedged perp position
    pub perp_user: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

pub fn register_hedge_policy(
    ctx: Context<RegisterHedgePolicy>,
    perp_market_index: u16,
    is_long: bool,
    hedge_is_yes: bool,
    entry_price: i64,
    liquidation_price: i64,
    hedge_stake_amount: u64,
    escrow_bond_lamports: u64,
) -> Result<()> {
    let market_rule = &ctx.accounts.market_rule;
    require!(!market_rule.resolved, ResolverError::AlreadyResolved);

    validate_perp_user_pda(&ctx.accounts.user.key(), &ctx.accounts.perp_user.key())?;

    validate_hedge_policy_params(
        is_long,
        hedge_is_yes,
        entry_price,
        liquidation_price,
        market_rule.target_price,
        hedge_stake_amount,
    )?;

    if escrow_bond_lamports > 0 {
        transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.user.to_account_info(),
                    to: ctx.accounts.hedge_policy.to_account_info(),
                },
            ),
            escrow_bond_lamports,
        )?;
    }

    let clock = Clock::get()?;
    let policy = &mut ctx.accounts.hedge_policy;
    policy.user = ctx.accounts.user.key();
    policy.market_rule = market_rule.key();
    policy.pm_market = market_rule.market;
    policy.perp_user = ctx.accounts.perp_user.key();
    policy.perp_market_index = perp_market_index;
    policy.is_long = is_long;
    policy.hedge_is_yes = hedge_is_yes;
    policy.entry_price = entry_price;
    policy.liquidation_price = liquidation_price;
    policy.hedge_stake_amount = hedge_stake_amount;
    policy.created_at = clock.unix_timestamp;
    policy.bump = ctx.bumps.hedge_policy;

    Ok(())
}

#[derive(Accounts)]
pub struct CloseHedgePolicy<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(
        mut,
        close = user,
        has_one = user,
        seeds = [HEDGE_POLICY_SEED, user.key().as_ref(), hedge_policy.market_rule.as_ref()],
        bump = hedge_policy.bump
    )]
    pub hedge_policy: Account<'info, HedgePolicy>,
}

pub fn close_hedge_policy(_ctx: Context<CloseHedgePolicy>) -> Result<()> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valid_long_and_short_hedges_pass() {
        assert!(validate_hedge_policy_params(true, false, 100_00, 83_00, 85_00, 10_000_000).is_ok());
        assert!(validate_hedge_policy_params(false, true, 100_00, 117_00, 115_00, 10_000_000).is_ok());
    }

    #[test]
    fn mismatched_direction_is_rejected() {
        assert!(validate_hedge_policy_params(true, true, 100_00, 83_00, 85_00, 10_000_000).is_err());
        assert!(validate_hedge_policy_params(false, false, 100_00, 117_00, 115_00, 10_000_000).is_err());
    }

    #[test]
    fn wrong_side_strike_is_rejected() {
        // Long cannot hedge above entry
        assert!(validate_hedge_policy_params(true, false, 100_00, 83_00, 110_00, 10_000_000).is_err());
        // Short cannot hedge below entry
        assert!(validate_hedge_policy_params(false, true, 100_00, 117_00, 90_00, 10_000_000).is_err());
    }

    #[test]
    fn zero_stake_is_rejected() {
        assert!(validate_hedge_policy_params(true, false, 100_00, 83_00, 85_00, 0).is_err());
    }

    #[test]
    fn perp_user_pda_validation() {
        let user = Pubkey::new_unique();
        let (expected, _) = Pubkey::find_program_address(
            &[b"user", user.as_ref(), &0u16.to_le_bytes()],
            &VELOCITY_PROGRAM_ID,
        );
        assert!(validate_perp_user_pda(&user, &expected).is_ok());
        assert!(validate_perp_user_pda(&user, &Pubkey::new_unique()).is_err());
    }
}
