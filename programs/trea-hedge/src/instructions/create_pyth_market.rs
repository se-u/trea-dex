use anchor_lang::prelude::*;
use anchor_lang::system_program;

use crate::constants::{
    AUTHORITY_SEED, MARKET_RULE_SEED, MAX_ALLOWED_CONF_BPS, PM_AMM_PROGRAM_ID, RULE_KIND_PYTH,
};
use crate::errors::ResolverError;
use crate::pm_amm_cpi::cpi_initialize_market;
use crate::state::MarketRule;

pub fn create_pyth_market(
    ctx: Context<CreatePythMarket>,
    market_id: u64,
    end_ts: i64,
    name: String,
    initial_price_bps: u16,
    feed_id: [u8; 32],
    target_price: i64,
    target_exponent: i32,
    max_conf_bps: u16,
    authority_funding_lamports: u64,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(end_ts > now, ResolverError::InvalidExpiry);
    require!(target_price > 0, ResolverError::InvalidTargetPrice);
    require!(
        (1..=MAX_ALLOWED_CONF_BPS).contains(&max_conf_bps),
        ResolverError::InvalidMaxConfBps
    );

    // Fund zero-data PDA authority so it can pay rent for pm-AMM's `initialize_market`.
    if authority_funding_lamports > 0 {
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer {
                    from: ctx.accounts.payer.to_account_info(),
                    to: ctx.accounts.resolver_authority.to_account_info(),
                },
            ),
            authority_funding_lamports,
        )?;
    }

    let market_key = ctx.accounts.market.key();
    let authority_bump = ctx.bumps.resolver_authority;
    let authority_seeds: &[&[u8]] = &[AUTHORITY_SEED, market_key.as_ref(), &[authority_bump]];

    cpi_initialize_market(
        &ctx.accounts.pm_amm_program.to_account_info(),
        &ctx.accounts.resolver_authority.to_account_info(),
        &ctx.accounts.market.to_account_info(),
        &ctx.accounts.collateral_mint.to_account_info(),
        &ctx.accounts.yes_mint.to_account_info(),
        &ctx.accounts.no_mint.to_account_info(),
        &ctx.accounts.vault.to_account_info(),
        &ctx.accounts.yes_metadata.to_account_info(),
        &ctx.accounts.no_metadata.to_account_info(),
        &ctx.accounts.token_metadata_program.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        &ctx.accounts.token_program.to_account_info(),
        &ctx.accounts.rent.to_account_info(),
        market_id,
        end_ts,
        name,
        initial_price_bps,
        &[authority_seeds],
    )?;

    // Refund any excess lamports left in the zero-data PDA back to payer.
    let leftover = ctx.accounts.resolver_authority.lamports();
    if leftover > 0 {
        system_program::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer {
                    from: ctx.accounts.resolver_authority.to_account_info(),
                    to: ctx.accounts.payer.to_account_info(),
                },
                &[authority_seeds],
            ),
            leftover,
        )?;
    }

    let rule = &mut ctx.accounts.market_rule;
    rule.market = market_key;
    rule.creator = ctx.accounts.payer.key();
    rule.feed_id = feed_id;
    rule.target_price = target_price;
    rule.target_exponent = target_exponent;
    rule.max_conf_bps = max_conf_bps;
    rule.expiry = end_ts;
    rule.resolved = false;
    rule.winning_yes = false;
    rule.resolved_price = 0;
    rule.resolved_at = 0;
    rule.authority_bump = authority_bump;
    rule.bump = ctx.bumps.market_rule;
    rule.rule_kind = RULE_KIND_PYTH;
    rule.is_greater_or_equal = true;
    rule.velocity_oracle = Pubkey::default();
    rule.initial_liquidity = 0;
    rule.source_url_len = 0;
    rule.source_url = [0u8; 128];
    rule.condition_hash = [0u8; 32];
    rule.event_yes_on_match = false;

    Ok(())
}

#[derive(Accounts)]
pub struct CreatePythMarket<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(
        init,
        payer = payer,
        space = MarketRule::LEN,
        seeds = [MARKET_RULE_SEED, market.key().as_ref()],
        bump
    )]
    pub market_rule: Account<'info, MarketRule>,

    /// Zero-data PDA that acts as `pm_amm` market authority so resolution is trustless.
    /// CHECK: Seeds verified by Anchor; must carry zero data so SystemProgram transfers succeed.
    #[account(
        mut,
        seeds = [AUTHORITY_SEED, market.key().as_ref()],
        bump
    )]
    pub resolver_authority: UncheckedAccount<'info>,

    /// CHECK: Verified by `pm_amm` CPI (`["market", market_id]`).
    #[account(mut)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: Collateral mint passed through to `pm_amm`.
    pub collateral_mint: UncheckedAccount<'info>,
    /// CHECK: Created by `pm_amm`.
    #[account(mut)]
    pub yes_mint: UncheckedAccount<'info>,
    /// CHECK: Created by `pm_amm`.
    #[account(mut)]
    pub no_mint: UncheckedAccount<'info>,
    /// CHECK: Created by `pm_amm`.
    #[account(mut)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: Created by `pm_amm` via Metaplex.
    #[account(mut)]
    pub yes_metadata: UncheckedAccount<'info>,
    /// CHECK: Created by `pm_amm` via Metaplex.
    #[account(mut)]
    pub no_metadata: UncheckedAccount<'info>,

    /// CHECK: Exact `pm_amm` program ID constraint.
    #[account(address = PM_AMM_PROGRAM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    /// CHECK: Passed through to `pm_amm`.
    pub token_metadata_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    /// CHECK: Passed through to `pm_amm`.
    pub token_program: UncheckedAccount<'info>,
    pub rent: Sysvar<'info, Rent>,
}
