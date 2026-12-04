use anchor_lang::prelude::*;

use crate::constants::{
    AUTHORITY_SEED, MARKET_RULE_SEED, PM_AMM_PROGRAM_ID, RULE_KIND_VELOCITY,
    VELOCITY_BTC_ORACLE, VELOCITY_ETH_ORACLE, VELOCITY_PRICE_EXPONENT, VELOCITY_SOL_ORACLE,
};
use crate::errors::ResolverError;
use crate::pm_amm_cpi::initialize_market_with_pda_authority;
use crate::state::MarketRule;

pub fn velocity_oracle_for_asset(asset_code: u8) -> Result<Pubkey> {
    match asset_code {
        0 => Ok(VELOCITY_SOL_ORACLE),
        1 => Ok(VELOCITY_BTC_ORACLE),
        2 => Ok(VELOCITY_ETH_ORACLE),
        _ => err!(ResolverError::InvalidVelocityAsset),
    }
}

#[allow(clippy::too_many_arguments)]
pub fn create_velocity_market(
    ctx: Context<CreateVelocityMarket>,
    market_id: u64,
    expiry: i64,
    name: String,
    initial_price_bps: u16,
    asset_code: u8,
    target_price_e8: i64,
    is_greater_or_equal: bool,
    initial_liquidity_l0: u64,
    authority_funding_lamports: u64,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(expiry > now, ResolverError::InvalidExpiry);
    require!(target_price_e8 > 0, ResolverError::InvalidTargetPrice);
    require!(initial_liquidity_l0 > 0, ResolverError::InvalidInitialLiquidity);

    let oracle_pubkey = velocity_oracle_for_asset(asset_code)?;
    let market_key = ctx.accounts.market.key();
    let authority_bump = ctx.bumps.resolver_authority;

    initialize_market_with_pda_authority(
        &ctx.accounts.payer.to_account_info(),
        &ctx.accounts.resolver_authority.to_account_info(),
        &ctx.accounts.pm_amm_program.to_account_info(),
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
        expiry,
        name,
        initial_price_bps,
        authority_funding_lamports,
        authority_bump,
    )?;

    let rule = &mut ctx.accounts.market_rule;
    rule.market = market_key;
    rule.creator = ctx.accounts.payer.key();
    rule.feed_id = oracle_pubkey.to_bytes();
    rule.target_price = target_price_e8;
    rule.target_exponent = VELOCITY_PRICE_EXPONENT;
    rule.max_conf_bps = 0;
    rule.expiry = expiry;
    rule.resolved = false;
    rule.winning_yes = false;
    rule.resolved_price = 0;
    rule.resolved_at = 0;
    rule.authority_bump = authority_bump;
    rule.bump = ctx.bumps.market_rule;
    rule.rule_kind = RULE_KIND_VELOCITY;
    rule.is_greater_or_equal = is_greater_or_equal;
    rule.velocity_oracle = oracle_pubkey;
    rule.initial_liquidity = initial_liquidity_l0;
    rule.source_url_len = 0;
    rule.source_url = [0u8; 128];
    rule.condition_hash = [0u8; 32];
    rule.event_yes_on_match = false;

    Ok(())
}

#[derive(Accounts)]
pub struct CreateVelocityMarket<'info> {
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

    /// Zero-data PDA locked as `pm_amm` market authority for trustless resolution.
    /// CHECK: Seeds verified by Anchor.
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
