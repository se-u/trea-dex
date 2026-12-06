use anchor_lang::prelude::*;

use crate::constants::{
    DEPOSIT_WITHDRAW_COOLDOWN_SECS, LP_SIGNER_SEED, LP_VAULT_SEED, MARKET_RULE_SEED,
    PM_AMM_PROGRAM_ID, SPL_TOKEN_PROGRAM_ID, VAULT_ALLOC_SEED, VAULT_DEPOSITOR_SEED,
    VIRTUAL_ASSETS_OFFSET, VIRTUAL_SHARES_OFFSET,
};
use crate::errors::ResolverError;
use crate::pm_amm_cpi::{
    cpi_deposit_liquidity, cpi_redeem_or_claim, cpi_withdraw_liquidity, read_token_account,
    spl_token_transfer,
};
use crate::state::{LpVault, MarketRule, VaultDepositor, VaultMarketAllocation};

pub fn compute_deposit_shares(amount: u64, total_assets: u64, total_shares: u128) -> Result<u128> {
    require!(amount > 0, ResolverError::InvalidVaultAmount);
    let num = (amount as u128)
        .checked_mul(total_shares.checked_add(VIRTUAL_SHARES_OFFSET).ok_or(ResolverError::MathOverflow)?)
        .ok_or(ResolverError::MathOverflow)?;
    let den = (total_assets as u128)
        .checked_add(VIRTUAL_ASSETS_OFFSET)
        .ok_or(ResolverError::MathOverflow)?;
    num.checked_div(den).ok_or_else(|| error!(ResolverError::MathOverflow))
}

pub fn compute_withdraw_amount(shares: u128, total_assets: u64, total_shares: u128) -> Result<u64> {
    require!(shares > 0, ResolverError::InvalidVaultAmount);
    let num = shares
        .checked_mul((total_assets as u128).checked_add(VIRTUAL_ASSETS_OFFSET).ok_or(ResolverError::MathOverflow)?)
        .ok_or(ResolverError::MathOverflow)?;
    let den = total_shares
        .checked_add(VIRTUAL_SHARES_OFFSET)
        .ok_or(ResolverError::MathOverflow)?;
    let out = num.checked_div(den).ok_or(ResolverError::MathOverflow)?;
    u64::try_from(out).map_err(|_| error!(ResolverError::MathOverflow))
}

pub fn compute_performance_fee(profit_usdc: u64, operator_fee_bps: u16) -> Result<u64> {
    if profit_usdc == 0 || operator_fee_bps == 0 {
        return Ok(0);
    }
    let fee = (profit_usdc as u128)
        .checked_mul(operator_fee_bps as u128)
        .ok_or(ResolverError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(ResolverError::MathOverflow)?;
    u64::try_from(fee).map_err(|_| error!(ResolverError::MathOverflow))
}

#[derive(Accounts)]
#[instruction(vault_id: u64)]
pub struct InitializeLpVault<'info> {
    #[account(mut)]
    pub admin_authority: Signer<'info>,

    /// CHECK: Designated off-chain keeper pubkey (hot wallet, gas-only).
    pub keeper_authority: UncheckedAccount<'info>,

    /// CHECK: Collateral mint (USDC), verified via token account owner/mint checks.
    pub collateral_mint: UncheckedAccount<'info>,

    /// CHECK: Pre-created SPL Token account owned by `vault` PDA for `collateral_mint`.
    #[account(mut)]
    pub vault_usdc: UncheckedAccount<'info>,

    #[account(
        init,
        payer = admin_authority,
        space = LpVault::LEN,
        seeds = [LP_VAULT_SEED, collateral_mint.key().as_ref(), &vault_id.to_le_bytes()],
        bump
    )]
    pub vault: Account<'info, LpVault>,

    pub system_program: Program<'info, System>,
}

pub fn initialize_lp_vault(
    ctx: Context<InitializeLpVault>,
    vault_id: u64,
    name: [u8; 32],
    operator_fee_bps: u16,
    max_allocation_per_market_bps: u16,
    min_idle_buffer_bps: u16,
    min_seconds_to_expiry: i64,
    alloc_cooldown_secs: i64,
) -> Result<()> {
    require!(
        operator_fee_bps <= 2000,
        ResolverError::InvalidVaultConfig
    );
    require!(
        max_allocation_per_market_bps > 0 && max_allocation_per_market_bps <= 5000,
        ResolverError::InvalidVaultConfig
    );
    require!(
        min_idle_buffer_bps <= 9000,
        ResolverError::InvalidVaultConfig
    );
    require!(
        min_seconds_to_expiry >= 60 && alloc_cooldown_secs >= 0,
        ResolverError::InvalidVaultConfig
    );

    let vault_key = ctx.accounts.vault.key();
    let mint_key = ctx.accounts.collateral_mint.key();
    read_token_account(&ctx.accounts.vault_usdc.to_account_info(), &mint_key, &vault_key)?;

    let now = Clock::get()?.unix_timestamp;
    let vault = &mut ctx.accounts.vault;
    vault.vault_id = vault_id;
    vault.admin_authority = ctx.accounts.admin_authority.key();
    vault.keeper_authority = ctx.accounts.keeper_authority.key();
    vault.collateral_mint = mint_key;
    vault.vault_usdc = ctx.accounts.vault_usdc.key();
    vault.total_shares = 0;
    vault.idle_usdc = 0;
    vault.allocated_usdc = 0;
    vault.realized_pnl = 0;
    vault.max_allocation_per_market_bps = max_allocation_per_market_bps;
    vault.min_idle_buffer_bps = min_idle_buffer_bps;
    vault.min_seconds_to_expiry = min_seconds_to_expiry;
    vault.alloc_cooldown_secs = alloc_cooldown_secs;
    vault.operator_fee_bps = operator_fee_bps;
    vault.accrued_operator_fees = 0;
    vault.is_protocol = vault_id == 0;
    vault.created_at = now;
    vault.name = name;
    vault.paused = false;
    vault.bump = ctx.bumps.vault;

    Ok(())
}

#[derive(Accounts)]
pub struct UpdateLpVaultConfig<'info> {
    pub admin_authority: Signer<'info>,

    #[account(
        mut,
        has_one = admin_authority @ ResolverError::UnauthorizedVaultSigner,
    )]
    pub vault: Account<'info, LpVault>,
}

pub fn update_lp_vault_config(
    ctx: Context<UpdateLpVaultConfig>,
    new_keeper: Option<Pubkey>,
    max_allocation_per_market_bps: Option<u16>,
    min_idle_buffer_bps: Option<u16>,
    min_seconds_to_expiry: Option<i64>,
    alloc_cooldown_secs: Option<i64>,
    paused: Option<bool>,
) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    if let Some(k) = new_keeper {
        vault.keeper_authority = k;
    }
    if let Some(max_bps) = max_allocation_per_market_bps {
        require!(max_bps > 0 && max_bps <= 5000, ResolverError::InvalidVaultConfig);
        vault.max_allocation_per_market_bps = max_bps;
    }
    if let Some(buf_bps) = min_idle_buffer_bps {
        require!(buf_bps <= 9000, ResolverError::InvalidVaultConfig);
        vault.min_idle_buffer_bps = buf_bps;
    }
    if let Some(min_exp) = min_seconds_to_expiry {
        require!(min_exp >= 60, ResolverError::InvalidVaultConfig);
        vault.min_seconds_to_expiry = min_exp;
    }
    if let Some(cd) = alloc_cooldown_secs {
        require!(cd >= 0, ResolverError::InvalidVaultConfig);
        vault.alloc_cooldown_secs = cd;
    }
    if let Some(p) = paused {
        vault.paused = p;
    }
    Ok(())
}

#[derive(Accounts)]
pub struct DepositVault<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        mut,
        seeds = [LP_VAULT_SEED, vault.collateral_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump,
    )]
    pub vault: Account<'info, LpVault>,

    #[account(
        init_if_needed,
        payer = owner,
        space = VaultDepositor::LEN,
        seeds = [VAULT_DEPOSITOR_SEED, vault.key().as_ref(), owner.key().as_ref()],
        bump
    )]
    pub depositor: Account<'info, VaultDepositor>,

    /// CHECK: User's SPL token account for `vault.collateral_mint`.
    #[account(mut)]
    pub user_usdc: UncheckedAccount<'info>,

    /// CHECK: Vault's SPL token account (`vault.vault_usdc`).
    #[account(mut, address = vault.vault_usdc)]
    pub vault_usdc: UncheckedAccount<'info>,

    /// CHECK: SPL Token program.
    #[account(address = SPL_TOKEN_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

pub fn deposit_vault(ctx: Context<DepositVault>, amount_usdc: u64) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    require!(!vault.paused, ResolverError::VaultPaused);
    require!(amount_usdc > 0, ResolverError::InvalidVaultAmount);

    let vault_key = vault.key();
    let mint_key = vault.collateral_mint;
    let before = read_token_account(&ctx.accounts.vault_usdc.to_account_info(), &mint_key, &vault_key)?;

    spl_token_transfer(
        &ctx.accounts.token_program.to_account_info(),
        &ctx.accounts.user_usdc.to_account_info(),
        &ctx.accounts.vault_usdc.to_account_info(),
        &ctx.accounts.owner.to_account_info(),
        amount_usdc,
        &[],
    )?;

    let after = read_token_account(&ctx.accounts.vault_usdc.to_account_info(), &mint_key, &vault_key)?;
    let received = after.checked_sub(before).ok_or(ResolverError::MathOverflow)?;
    require!(received > 0, ResolverError::InvalidVaultAmount);

    let total_assets = vault.total_assets()?;
    let minted_shares = compute_deposit_shares(received, total_assets, vault.total_shares)?;
    require!(minted_shares > 0, ResolverError::InvalidVaultAmount);

    vault.idle_usdc = vault.idle_usdc.checked_add(received).ok_or(ResolverError::MathOverflow)?;
    vault.total_shares = vault.total_shares.checked_add(minted_shares).ok_or(ResolverError::MathOverflow)?;

    let now = Clock::get()?.unix_timestamp;
    let dep = &mut ctx.accounts.depositor;
    dep.vault = vault_key;
    dep.owner = ctx.accounts.owner.key();
    dep.shares = dep.shares.checked_add(minted_shares).ok_or(ResolverError::MathOverflow)?;
    dep.deposited_usdc = dep.deposited_usdc.checked_add(received).ok_or(ResolverError::MathOverflow)?;
    dep.last_deposit_ts = now;
    dep.bump = ctx.bumps.depositor;

    Ok(())
}

#[derive(Accounts)]
pub struct WithdrawVault<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        mut,
        seeds = [LP_VAULT_SEED, vault.collateral_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump,
    )]
    pub vault: Account<'info, LpVault>,

    #[account(
        mut,
        has_one = vault,
        has_one = owner,
        seeds = [VAULT_DEPOSITOR_SEED, vault.key().as_ref(), owner.key().as_ref()],
        bump = depositor.bump,
    )]
    pub depositor: Account<'info, VaultDepositor>,

    /// CHECK: User's SPL token account for `vault.collateral_mint`.
    #[account(mut)]
    pub user_usdc: UncheckedAccount<'info>,

    /// CHECK: Vault's SPL token account (`vault.vault_usdc`).
    #[account(mut, address = vault.vault_usdc)]
    pub vault_usdc: UncheckedAccount<'info>,

    /// CHECK: SPL Token program.
    #[account(address = SPL_TOKEN_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,
}

pub fn withdraw_vault(ctx: Context<WithdrawVault>, shares_to_burn: u128) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    let dep = &mut ctx.accounts.depositor;
    require!(shares_to_burn > 0 && shares_to_burn <= dep.shares, ResolverError::InvalidVaultAmount);

    let now = Clock::get()?.unix_timestamp;
    require!(
        now - dep.last_deposit_ts >= DEPOSIT_WITHDRAW_COOLDOWN_SECS,
        ResolverError::WithdrawCooldownActive
    );

    let total_assets = vault.total_assets()?;
    let amount_out = compute_withdraw_amount(shares_to_burn, total_assets, vault.total_shares)?;
    require!(amount_out > 0, ResolverError::InvalidVaultAmount);
    require!(vault.idle_usdc >= amount_out, ResolverError::InsufficientVaultIdleLiquidity);

    let mint_key = vault.collateral_mint;
    let vault_id_le = vault.vault_id.to_le_bytes();
    let bump = vault.bump;
    let vault_seeds: &[&[u8]] = &[LP_VAULT_SEED, mint_key.as_ref(), &vault_id_le, &[bump]];

    spl_token_transfer(
        &ctx.accounts.token_program.to_account_info(),
        &ctx.accounts.vault_usdc.to_account_info(),
        &ctx.accounts.user_usdc.to_account_info(),
        &vault.to_account_info(),
        amount_out,
        &[vault_seeds],
    )?;

    vault.idle_usdc = vault.idle_usdc.checked_sub(amount_out).ok_or(ResolverError::MathOverflow)?;
    vault.total_shares = vault.total_shares.checked_sub(shares_to_burn).ok_or(ResolverError::MathOverflow)?;
    dep.shares = dep.shares.checked_sub(shares_to_burn).ok_or(ResolverError::MathOverflow)?;

    Ok(())
}

#[derive(Accounts)]
pub struct AllocateToMarket<'info> {
    #[account(mut)]
    pub keeper_authority: Signer<'info>,

    #[account(
        mut,
        has_one = keeper_authority @ ResolverError::UnauthorizedVaultSigner,
        seeds = [LP_VAULT_SEED, vault.collateral_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump,
    )]
    pub vault: Account<'info, LpVault>,

    #[account(
        seeds = [MARKET_RULE_SEED, market.key().as_ref()],
        bump = market_rule.bump,
        constraint = market_rule.market == market.key() @ ResolverError::InvalidRuleKind,
    )]
    pub market_rule: Account<'info, MarketRule>,

    #[account(
        init_if_needed,
        payer = keeper_authority,
        space = VaultMarketAllocation::LEN,
        seeds = [VAULT_ALLOC_SEED, vault.key().as_ref(), market.key().as_ref()],
        bump
    )]
    pub allocation: Account<'info, VaultMarketAllocation>,

    /// CHECK: Zero-data PDA signer (`["lp_signer", vault]`) so SystemProgram rent transfers succeed in pm_amm.
    #[account(
        mut,
        seeds = [LP_SIGNER_SEED, vault.key().as_ref()],
        bump
    )]
    pub vault_lp_signer: UncheckedAccount<'info>,

    /// CHECK: pm_amm Market PDA owned by PM_AMM_PROGRAM_ID.
    #[account(mut, owner = PM_AMM_PROGRAM_ID)]
    pub market: UncheckedAccount<'info>,

    /// CHECK: Collateral mint (`vault.collateral_mint`).
    #[account(address = vault.collateral_mint)]
    pub collateral_mint: UncheckedAccount<'info>,

    /// CHECK: pm_amm market collateral vault.
    #[account(mut)]
    pub market_vault: UncheckedAccount<'info>,

    /// CHECK: Vault's SPL token account (`vault.vault_usdc`).
    #[account(mut, address = vault.vault_usdc)]
    pub vault_usdc: UncheckedAccount<'info>,

    /// CHECK: `vault_lp_signer`'s SPL token account for `vault.collateral_mint`.
    #[account(mut)]
    pub lp_signer_usdc: UncheckedAccount<'info>,

    /// CHECK: pm_amm LpPosition PDA for `(market, vault_lp_signer)`.
    #[account(mut)]
    pub lp_position: UncheckedAccount<'info>,

    /// CHECK: pm_amm program.
    #[account(address = PM_AMM_PROGRAM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,

    /// CHECK: SPL Token program.
    #[account(address = SPL_TOKEN_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

pub fn allocate_to_market(ctx: Context<AllocateToMarket>, amount_usdc: u64) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    let rule = &ctx.accounts.market_rule;
    let alloc = &mut ctx.accounts.allocation;

    require!(!vault.paused, ResolverError::VaultPaused);
    require!(!rule.resolved, ResolverError::AlreadyResolved);
    require!(amount_usdc > 0, ResolverError::InvalidVaultAmount);
    require!(vault.idle_usdc >= amount_usdc, ResolverError::InsufficientVaultIdleLiquidity);

    let now = Clock::get()?.unix_timestamp;
    require!(
        rule.expiry.saturating_sub(now) >= vault.min_seconds_to_expiry,
        ResolverError::MarketTooCloseToExpiry
    );
    if alloc.last_action_ts > 0 {
        require!(
            now.saturating_sub(alloc.last_action_ts) >= vault.alloc_cooldown_secs,
            ResolverError::AllocationCooldownActive
        );
    }

    let total_assets = vault.total_assets()?;
    let new_idle = vault.idle_usdc.checked_sub(amount_usdc).ok_or(ResolverError::MathOverflow)?;
    let min_idle_required = ((total_assets as u128)
        .checked_mul(vault.min_idle_buffer_bps as u128)
        .ok_or(ResolverError::MathOverflow)?)
    .checked_div(10_000)
    .ok_or(ResolverError::MathOverflow)? as u64;
    require!(new_idle >= min_idle_required, ResolverError::IdleBufferViolation);

    let new_principal = alloc.principal_usdc.checked_add(amount_usdc).ok_or(ResolverError::MathOverflow)?;
    let max_per_market = ((total_assets as u128)
        .checked_mul(vault.max_allocation_per_market_bps as u128)
        .ok_or(ResolverError::MathOverflow)?)
    .checked_div(10_000)
    .ok_or(ResolverError::MathOverflow)? as u64;
    require!(new_principal <= max_per_market, ResolverError::AllocationCapExceeded);

    let mint_key = vault.collateral_mint;
    let vault_id_le = vault.vault_id.to_le_bytes();
    let vault_key = vault.key();
    let bump = vault.bump;
    let vault_seeds: &[&[u8]] = &[LP_VAULT_SEED, mint_key.as_ref(), &vault_id_le, &[bump]];
    let lp_signer_bump = ctx.bumps.vault_lp_signer;
    let lp_signer_seeds: &[&[u8]] = &[LP_SIGNER_SEED, vault_key.as_ref(), &[lp_signer_bump]];

    // Fund zero-data `vault_lp_signer` with temporary SOL for pm_amm `lp_position` init_if_needed rent.
    let min_signer_lamports: u64 = 3_000_000;
    let current_lamports = ctx.accounts.vault_lp_signer.lamports();
    if current_lamports < min_signer_lamports {
        anchor_lang::system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                anchor_lang::system_program::Transfer {
                    from: ctx.accounts.keeper_authority.to_account_info(),
                    to: ctx.accounts.vault_lp_signer.to_account_info(),
                },
            ),
            min_signer_lamports - current_lamports,
        )?;
    }

    spl_token_transfer(
        &ctx.accounts.token_program.to_account_info(),
        &ctx.accounts.vault_usdc.to_account_info(),
        &ctx.accounts.lp_signer_usdc.to_account_info(),
        &vault.to_account_info(),
        amount_usdc,
        &[vault_seeds],
    )?;

    cpi_deposit_liquidity(
        &ctx.accounts.pm_amm_program.to_account_info(),
        &ctx.accounts.vault_lp_signer.to_account_info(),
        &ctx.accounts.market.to_account_info(),
        &ctx.accounts.collateral_mint.to_account_info(),
        &ctx.accounts.market_vault.to_account_info(),
        &ctx.accounts.lp_signer_usdc.to_account_info(),
        &ctx.accounts.lp_position.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        &ctx.accounts.token_program.to_account_info(),
        amount_usdc,
        &[lp_signer_seeds],
    )?;

    let leftover = ctx.accounts.vault_lp_signer.lamports();
    if leftover > 0 {
        anchor_lang::system_program::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.system_program.to_account_info(),
                anchor_lang::system_program::Transfer {
                    from: ctx.accounts.vault_lp_signer.to_account_info(),
                    to: ctx.accounts.keeper_authority.to_account_info(),
                },
                &[lp_signer_seeds],
            ),
            leftover,
        )?;
    }

    vault.idle_usdc = new_idle;
    vault.allocated_usdc = vault.allocated_usdc.checked_add(amount_usdc).ok_or(ResolverError::MathOverflow)?;

    alloc.vault = vault_key;
    alloc.market = ctx.accounts.market.key();
    alloc.principal_usdc = new_principal;
    alloc.last_action_ts = now;
    alloc.active = true;
    alloc.bump = ctx.bumps.allocation;

    Ok(())
}

#[derive(Accounts)]
pub struct DeallocateFromMarket<'info> {
    pub caller: Signer<'info>,

    #[account(
        mut,
        seeds = [LP_VAULT_SEED, vault.collateral_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump,
    )]
    pub vault: Account<'info, LpVault>,

    #[account(
        seeds = [MARKET_RULE_SEED, market.key().as_ref()],
        bump = market_rule.bump,
        constraint = market_rule.market == market.key() @ ResolverError::InvalidRuleKind,
    )]
    pub market_rule: Account<'info, MarketRule>,

    #[account(
        mut,
        has_one = vault,
        has_one = market,
        seeds = [VAULT_ALLOC_SEED, vault.key().as_ref(), market.key().as_ref()],
        bump = allocation.bump,
    )]
    pub allocation: Account<'info, VaultMarketAllocation>,

    /// CHECK: Zero-data PDA signer (`["lp_signer", vault]`).
    #[account(
        mut,
        seeds = [LP_SIGNER_SEED, vault.key().as_ref()],
        bump
    )]
    pub vault_lp_signer: UncheckedAccount<'info>,

    /// CHECK: pm_amm Market PDA owned by PM_AMM_PROGRAM_ID.
    #[account(mut, owner = PM_AMM_PROGRAM_ID)]
    pub market: UncheckedAccount<'info>,

    /// CHECK: Collateral mint (`vault.collateral_mint`).
    #[account(address = vault.collateral_mint)]
    pub collateral_mint: UncheckedAccount<'info>,

    /// CHECK: pm_amm YES mint.
    #[account(mut)]
    pub yes_mint: UncheckedAccount<'info>,

    /// CHECK: pm_amm NO mint.
    #[account(mut)]
    pub no_mint: UncheckedAccount<'info>,

    /// CHECK: pm_amm market collateral vault.
    #[account(mut)]
    pub market_vault: UncheckedAccount<'info>,

    /// CHECK: pm_amm LpPosition PDA for `(market, vault_lp_signer)`.
    #[account(mut)]
    pub lp_position: UncheckedAccount<'info>,

    /// CHECK: Vault's SPL token account (`vault.vault_usdc`).
    #[account(mut, address = vault.vault_usdc)]
    pub vault_usdc: UncheckedAccount<'info>,

    /// CHECK: `vault_lp_signer`'s USDC token account.
    #[account(mut)]
    pub lp_signer_usdc: UncheckedAccount<'info>,

    /// CHECK: `vault_lp_signer`'s YES token account.
    #[account(mut)]
    pub vault_yes: UncheckedAccount<'info>,

    /// CHECK: `vault_lp_signer`'s NO token account.
    #[account(mut)]
    pub vault_no: UncheckedAccount<'info>,

    /// CHECK: pm_amm program.
    #[account(address = PM_AMM_PROGRAM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,

    /// CHECK: SPL Token program.
    #[account(address = SPL_TOKEN_PROGRAM_ID)]
    pub token_program: UncheckedAccount<'info>,
}

pub fn deallocate_from_market(
    ctx: Context<DeallocateFromMarket>,
    shares_to_burn: u128,
    redeem_amount: u64,
    is_claim_winnings: bool,
) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    let rule = &ctx.accounts.market_rule;
    let alloc = &mut ctx.accounts.allocation;

    let now = Clock::get()?.unix_timestamp;
    let is_ended = rule.resolved || now >= rule.expiry;
    if !is_ended {
        require_keys_eq!(
            ctx.accounts.caller.key(),
            vault.keeper_authority,
            ResolverError::UnauthorizedVaultSigner
        );
        if alloc.last_action_ts > 0 {
            require!(
                now.saturating_sub(alloc.last_action_ts) >= vault.alloc_cooldown_secs,
                ResolverError::AllocationCooldownActive
            );
        }
    }

    let mint_key = vault.collateral_mint;
    let vault_key = vault.key();
    let lp_signer_key = ctx.accounts.vault_lp_signer.key();
    let lp_signer_bump = ctx.bumps.vault_lp_signer;
    let lp_signer_seeds: &[&[u8]] = &[LP_SIGNER_SEED, vault_key.as_ref(), &[lp_signer_bump]];

    let before_usdc = read_token_account(&ctx.accounts.vault_usdc.to_account_info(), &mint_key, &vault_key)?;

    if shares_to_burn > 0 {
        cpi_withdraw_liquidity(
            &ctx.accounts.pm_amm_program.to_account_info(),
            &ctx.accounts.vault_lp_signer.to_account_info(),
            &ctx.accounts.market.to_account_info(),
            &ctx.accounts.collateral_mint.to_account_info(),
            &ctx.accounts.yes_mint.to_account_info(),
            &ctx.accounts.no_mint.to_account_info(),
            &ctx.accounts.lp_position.to_account_info(),
            &ctx.accounts.vault_yes.to_account_info(),
            &ctx.accounts.vault_no.to_account_info(),
            &ctx.accounts.token_program.to_account_info(),
            shares_to_burn,
            &[lp_signer_seeds],
        )?;
    }

    if redeem_amount > 0 {
        cpi_redeem_or_claim(
            &ctx.accounts.pm_amm_program.to_account_info(),
            &ctx.accounts.vault_lp_signer.to_account_info(),
            &ctx.accounts.market.to_account_info(),
            &ctx.accounts.collateral_mint.to_account_info(),
            &ctx.accounts.yes_mint.to_account_info(),
            &ctx.accounts.no_mint.to_account_info(),
            &ctx.accounts.market_vault.to_account_info(),
            &ctx.accounts.vault_yes.to_account_info(),
            &ctx.accounts.vault_no.to_account_info(),
            &ctx.accounts.lp_signer_usdc.to_account_info(),
            &ctx.accounts.token_program.to_account_info(),
            redeem_amount,
            is_claim_winnings,
            &[lp_signer_seeds],
        )?;
    }

    let signer_usdc_bal = read_token_account(
        &ctx.accounts.lp_signer_usdc.to_account_info(),
        &mint_key,
        &lp_signer_key,
    )?;
    if signer_usdc_bal > 0 {
        spl_token_transfer(
            &ctx.accounts.token_program.to_account_info(),
            &ctx.accounts.lp_signer_usdc.to_account_info(),
            &ctx.accounts.vault_usdc.to_account_info(),
            &ctx.accounts.vault_lp_signer.to_account_info(),
            signer_usdc_bal,
            &[lp_signer_seeds],
        )?;
    }

    let after_usdc = read_token_account(&ctx.accounts.vault_usdc.to_account_info(), &mint_key, &vault_key)?;
    let returned_usdc = after_usdc.saturating_sub(before_usdc);

    let principal_reduced = returned_usdc.min(alloc.principal_usdc);
    let realized_profit = returned_usdc.saturating_sub(principal_reduced);
    let operator_fee = compute_performance_fee(realized_profit, vault.operator_fee_bps)?;
    let net_returned = returned_usdc
        .checked_sub(operator_fee)
        .ok_or(ResolverError::MathOverflow)?;
    let pnl_delta = (net_returned as i128)
        .checked_sub(principal_reduced as i128)
        .ok_or(ResolverError::MathOverflow)?;

    vault.idle_usdc = vault.idle_usdc.checked_add(net_returned).ok_or(ResolverError::MathOverflow)?;
    vault.accrued_operator_fees = vault
        .accrued_operator_fees
        .checked_add(operator_fee)
        .ok_or(ResolverError::MathOverflow)?;
    vault.allocated_usdc = vault.allocated_usdc.saturating_sub(principal_reduced);
    vault.realized_pnl = vault
        .realized_pnl
        .checked_add(i64::try_from(pnl_delta).map_err(|_| ResolverError::MathOverflow)?)
        .ok_or(ResolverError::MathOverflow)?;

    alloc.principal_usdc = alloc.principal_usdc.saturating_sub(principal_reduced);
    alloc.last_action_ts = now;
    if alloc.principal_usdc == 0 && shares_to_burn > 0 {
        alloc.active = false;
    }

    Ok(())
}

#[derive(Accounts)]
pub struct ClaimOperatorFees<'info> {
    pub admin_authority: Signer<'info>,

    #[account(
        mut,
        has_one = admin_authority @ ResolverError::UnauthorizedVaultSigner,
        seeds = [LP_VAULT_SEED, vault.collateral_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump,
    )]
    pub vault: Account<'info, LpVault>,

    /// CHECK: Verified against `admin_authority` and `vault.collateral_mint`.
    #[account(mut)]
    pub admin_usdc: UncheckedAccount<'info>,

    /// CHECK: Verified against `vault.vault_usdc`.
    #[account(mut, address = vault.vault_usdc @ ResolverError::InvalidTokenAccount)]
    pub vault_usdc: UncheckedAccount<'info>,

    /// CHECK: SPL Token program.
    #[account(address = SPL_TOKEN_PROGRAM_ID @ ResolverError::InvalidTokenAccount)]
    pub token_program: UncheckedAccount<'info>,
}

pub fn claim_operator_fees(ctx: Context<ClaimOperatorFees>) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    let amount = vault.accrued_operator_fees;
    require!(amount > 0, ResolverError::InvalidVaultAmount);

    let mint_key = vault.collateral_mint;
    read_token_account(
        &ctx.accounts.admin_usdc.to_account_info(),
        &mint_key,
        &ctx.accounts.admin_authority.key(),
    )?;

    let vault_id_le = vault.vault_id.to_le_bytes();
    let bump = vault.bump;
    let vault_seeds: &[&[u8]] = &[LP_VAULT_SEED, mint_key.as_ref(), &vault_id_le, &[bump]];

    spl_token_transfer(
        &ctx.accounts.token_program.to_account_info(),
        &ctx.accounts.vault_usdc.to_account_info(),
        &ctx.accounts.admin_usdc.to_account_info(),
        &vault.to_account_info(),
        amount,
        &[vault_seeds],
    )?;

    vault.accrued_operator_fees = 0;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_down_on_deposit_and_withdraw() {
        let s1 = compute_deposit_shares(100_000_000, 0, 0).unwrap();
        assert_eq!(s1, 100_000_000);

        let total_assets = 110_000_000; // +10% yield
        let s2 = compute_deposit_shares(100_000_000, total_assets, s1).unwrap();
        assert!(s2 < 100_000_000);

        let out = compute_withdraw_amount(s2, total_assets, s1 + s2).unwrap();
        assert!(out <= 100_000_000);
    }

    #[test]
    fn computes_performance_fee_only_on_profit() {
        assert_eq!(compute_performance_fee(0, 1500).unwrap(), 0);
        assert_eq!(compute_performance_fee(50_000_000, 0).unwrap(), 0);
        assert_eq!(compute_performance_fee(20_000_000, 1000).unwrap(), 2_000_000);
    }

    #[test]
    fn resists_first_depositor_inflation_attack() {
        // Attacker deposits 1 micro-USDC. Virtual offset ensures second depositor still receives meaningful shares.
        let s_attacker = compute_deposit_shares(1, 0, 0).unwrap();
        assert_eq!(s_attacker, 1);

        // Even if internal assets are bumped, virtual offset prevents 0-share rounding for normal deposits
        let s_victim = compute_deposit_shares(1_000_000, 1_000_000, s_attacker).unwrap();
        assert!(s_victim > 0);
    }
}
