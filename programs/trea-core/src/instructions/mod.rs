use anchor_lang::prelude::*;
use anchor_lang::system_program;
use crate::errors::PermitError;
use crate::state::*;

pub fn create_permit(
    ctx: Context<CreatePermit>,
    agent: Pubkey,
    max_spend_per_trade: u64,
    max_daily_budget: u64,
    max_slippage_bps: u16,
    duration_seconds: i64,
) -> Result<()> {
    let permit = &mut ctx.accounts.permit;
    let now = Clock::get()?.unix_timestamp;

    permit.owner = ctx.accounts.owner.key();
    permit.agent = agent;
    permit.max_spend_per_trade = max_spend_per_trade;
    permit.max_daily_budget = max_daily_budget;
    permit.spent_today = 0;
    permit.last_spend_timestamp = now;
    permit.max_slippage_bps = max_slippage_bps;
    permit.is_active = true;
    permit.expiry = now.checked_add(duration_seconds).ok_or(PermitError::MathOverflow)?;
    permit.bump = ctx.bumps.permit;

    Ok(())
}

#[derive(Accounts)]
pub struct CreatePermit<'info> {
    #[account(
        init,
        payer = owner,
        space = PermitState::LEN,
        seeds = [PERMIT_SEED, owner.key().as_ref()],
        bump
    )]
    pub permit: Account<'info, PermitState>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

pub fn revoke_permit(ctx: Context<RevokePermit>) -> Result<()> {
    let permit = &mut ctx.accounts.permit;
    permit.is_active = false;
    Ok(())
}

#[derive(Accounts)]
pub struct RevokePermit<'info> {
    #[account(
        mut,
        seeds = [PERMIT_SEED, owner.key().as_ref()],
        bump = permit.bump,
        has_one = owner
    )]
    pub permit: Account<'info, PermitState>,
    pub owner: Signer<'info>,
}

pub fn execute_trade_verification(
    ctx: Context<ExecuteTradeVerification>,
    amount: u64,
    slippage_bps: u16,
) -> Result<()> {
    let permit = &mut ctx.accounts.permit;
    let now = Clock::get()?.unix_timestamp;

    require!(permit.is_active, PermitError::PermitRevoked);
    require!(now <= permit.expiry, PermitError::PermitExpired);
    require!(permit.agent == ctx.accounts.agent.key(), PermitError::UnauthorizedAgent);
    require!(amount <= permit.max_spend_per_trade, PermitError::LimitExceeded);
    require!(slippage_bps <= permit.max_slippage_bps, PermitError::SlippageExceeded);

    let one_day = 86400i64;
    if now.checked_sub(permit.last_spend_timestamp).unwrap_or(0) >= one_day {
        permit.spent_today = 0;
        permit.last_spend_timestamp = now;
    }

    let new_spent_today = permit.spent_today.checked_add(amount).ok_or(PermitError::MathOverflow)?;
    require!(new_spent_today <= permit.max_daily_budget, PermitError::DailyBudgetExceeded);

    permit.spent_today = new_spent_today;

    Ok(())
}

#[derive(Accounts)]
pub struct ExecuteTradeVerification<'info> {
    #[account(
        mut,
        seeds = [PERMIT_SEED, permit.owner.as_ref()],
        bump = permit.bump
    )]
    pub permit: Account<'info, PermitState>,
    pub agent: Signer<'info>,
}

pub fn deposit_vault(ctx: Context<DepositVault>, amount: u64) -> Result<()> {
    require!(amount > 0, PermitError::InsufficientVaultCollateral);

    system_program::transfer(
        CpiContext::new(
            ctx.accounts.system_program.to_account_info(),
            system_program::Transfer {
                from: ctx.accounts.owner.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
            },
        ),
        amount,
    )?;

    let vault = &mut ctx.accounts.vault;
    if vault.owner == Pubkey::default() {
        vault.owner = ctx.accounts.owner.key();
        vault.margin_mode = 0;
        vault.account_type = 0;
        vault.max_leverage = 5;
        vault.bump = ctx.bumps.vault;
    }
    vault.total_deposited = vault
        .total_deposited
        .checked_add(amount)
        .ok_or(PermitError::MathOverflow)?;

    Ok(())
}

#[derive(Accounts)]
pub struct DepositVault<'info> {
    #[account(
        init_if_needed,
        payer = owner,
        space = AgentVault::LEN,
        seeds = [VAULT_SEED, owner.key().as_ref()],
        bump
    )]
    pub vault: Account<'info, AgentVault>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

pub fn withdraw_vault(ctx: Context<WithdrawVault>, amount: u64) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    let available = vault
        .total_deposited
        .checked_sub(vault.locked_margin)
        .ok_or(PermitError::MathOverflow)?;
    require!(amount > 0 && amount <= available, PermitError::InsufficientVaultCollateral);

    vault.total_deposited = vault
        .total_deposited
        .checked_sub(amount)
        .ok_or(PermitError::MathOverflow)?;

    let vault_info = vault.to_account_info();
    let owner_info = ctx.accounts.owner.to_account_info();
    **vault_info.try_borrow_mut_lamports()? = vault_info
        .lamports()
        .checked_sub(amount)
        .ok_or(PermitError::InsufficientVaultCollateral)?;
    **owner_info.try_borrow_mut_lamports()? = owner_info
        .lamports()
        .checked_add(amount)
        .ok_or(PermitError::MathOverflow)?;

    Ok(())
}

#[derive(Accounts)]
pub struct WithdrawVault<'info> {
    #[account(
        mut,
        seeds = [VAULT_SEED, owner.key().as_ref()],
        bump = vault.bump,
        has_one = owner
    )]
    pub vault: Account<'info, AgentVault>,
    #[account(mut)]
    pub owner: Signer<'info>,
}

pub fn set_margin_config(
    ctx: Context<SetMarginConfig>,
    margin_mode: u8,
    account_type: u8,
    max_leverage: u8,
) -> Result<()> {
    require!(margin_mode <= 1, PermitError::InvalidMarginConfig);
    require!(account_type <= 3, PermitError::InvalidMarginConfig);
    require!((1..=20).contains(&max_leverage), PermitError::InvalidMarginConfig);

    let vault = &mut ctx.accounts.vault;
    vault.margin_mode = margin_mode;
    vault.account_type = account_type;
    vault.max_leverage = max_leverage;
    Ok(())
}

#[derive(Accounts)]
pub struct SetMarginConfig<'info> {
    #[account(
        mut,
        seeds = [VAULT_SEED, owner.key().as_ref()],
        bump = vault.bump,
        has_one = owner
    )]
    pub vault: Account<'info, AgentVault>,
    pub owner: Signer<'info>,
}

pub fn place_conditional_order(
    ctx: Context<PlaceConditionalOrder>,
    order_id: u64,
    order_type: u8,
    side: u8,
    size_lamports: u64,
    trigger_price_e6: u64,
    is_reduce_only: bool,
) -> Result<()> {
    require!(order_type <= 6, PermitError::InvalidMarginConfig);
    require!(side <= 1, PermitError::InvalidMarginConfig);
    require!(size_lamports > 0, PermitError::InsufficientVaultCollateral);

    let vault = &mut ctx.accounts.vault;
    if !is_reduce_only {
        let new_locked = vault
            .locked_margin
            .checked_add(size_lamports)
            .ok_or(PermitError::MathOverflow)?;
        require!(new_locked <= vault.total_deposited, PermitError::InsufficientVaultCollateral);
        vault.locked_margin = new_locked;
    }

    let order = &mut ctx.accounts.order;
    order.owner = ctx.accounts.owner.key();
    order.order_id = order_id;
    order.order_type = order_type;
    order.side = side;
    order.size_lamports = size_lamports;
    order.trigger_price_e6 = trigger_price_e6;
    order.is_reduce_only = is_reduce_only;
    order.is_executed = false;
    order.is_cancelled = false;
    order.created_at = Clock::get()?.unix_timestamp;
    order.bump = ctx.bumps.order;

    Ok(())
}

#[derive(Accounts)]
#[instruction(order_id: u64)]
pub struct PlaceConditionalOrder<'info> {
    #[account(
        mut,
        seeds = [VAULT_SEED, owner.key().as_ref()],
        bump = vault.bump,
        has_one = owner
    )]
    pub vault: Account<'info, AgentVault>,
    #[account(
        init,
        payer = owner,
        space = ConditionalOrder::LEN,
        seeds = [ORDER_SEED, owner.key().as_ref(), &order_id.to_le_bytes()],
        bump
    )]
    pub order: Account<'info, ConditionalOrder>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

pub fn execute_conditional_order(
    ctx: Context<ExecuteConditionalOrder>,
    oracle_price_e6: u64,
) -> Result<()> {
    let order = &mut ctx.accounts.order;
    require!(!order.is_executed && !order.is_cancelled, PermitError::OrderNotActive);

    let trigger_met = match order.order_type {
        // Limit / TakeLimit / TakeMarket
        0 | 3 | 4 => {
            if order.side == 0 {
                oracle_price_e6 <= order.trigger_price_e6
            } else {
                oracle_price_e6 >= order.trigger_price_e6
            }
        }
        // StopLimit / StopMarket / TrailingStop
        1 | 2 | 5 => {
            if order.side == 0 {
                oracle_price_e6 >= order.trigger_price_e6
            } else {
                oracle_price_e6 <= order.trigger_price_e6
            }
        }
        // TWAP
        _ => true,
    };
    require!(trigger_met, PermitError::TriggerConditionNotMet);

    if !order.is_reduce_only {
        let vault = &mut ctx.accounts.vault;
        vault.locked_margin = vault
            .locked_margin
            .saturating_sub(order.size_lamports);
    }

    order.is_executed = true;
    Ok(())
}

#[derive(Accounts)]
pub struct ExecuteConditionalOrder<'info> {
    #[account(
        mut,
        seeds = [VAULT_SEED, order.owner.as_ref()],
        bump = vault.bump
    )]
    pub vault: Account<'info, AgentVault>,
    #[account(
        mut,
        seeds = [ORDER_SEED, order.owner.as_ref(), &order.order_id.to_le_bytes()],
        bump = order.bump
    )]
    pub order: Account<'info, ConditionalOrder>,
    pub keeper: Signer<'info>,
}

pub fn cancel_conditional_order(ctx: Context<CancelConditionalOrder>) -> Result<()> {
    let order = &mut ctx.accounts.order;
    require!(!order.is_executed && !order.is_cancelled, PermitError::OrderNotActive);

    if !order.is_reduce_only {
        let vault = &mut ctx.accounts.vault;
        vault.locked_margin = vault
            .locked_margin
            .saturating_sub(order.size_lamports);
    }

    order.is_cancelled = true;
    Ok(())
}

#[derive(Accounts)]
pub struct CancelConditionalOrder<'info> {
    #[account(
        mut,
        seeds = [VAULT_SEED, owner.key().as_ref()],
        bump = vault.bump,
        has_one = owner
    )]
    pub vault: Account<'info, AgentVault>,
    #[account(
        mut,
        seeds = [ORDER_SEED, owner.key().as_ref(), &order.order_id.to_le_bytes()],
        bump = order.bump,
        has_one = owner
    )]
    pub order: Account<'info, ConditionalOrder>,
    pub owner: Signer<'info>,
}
