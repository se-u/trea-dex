use anchor_lang::prelude::*;

pub mod errors;
pub mod instructions;
pub mod state;

use instructions::*;

declare_id!("AbnSM5AnHMmLEymv2KbEYWK8VVSZUouDnSVVpKhnLUWe");

#[program]
pub mod trea_core {
    use super::*;

    pub fn create_permit(
        ctx: Context<CreatePermit>,
        agent: Pubkey,
        max_spend_per_trade: u64,
        max_daily_budget: u64,
        max_slippage_bps: u16,
        duration_seconds: i64,
    ) -> Result<()> {
        instructions::create_permit(
            ctx,
            agent,
            max_spend_per_trade,
            max_daily_budget,
            max_slippage_bps,
            duration_seconds,
        )
    }

    pub fn revoke_permit(ctx: Context<RevokePermit>) -> Result<()> {
        instructions::revoke_permit(ctx)
    }

    pub fn execute_trade_verification(
        ctx: Context<ExecuteTradeVerification>,
        amount: u64,
        slippage_bps: u16,
    ) -> Result<()> {
        instructions::execute_trade_verification(ctx, amount, slippage_bps)
    }

    pub fn deposit_vault(ctx: Context<DepositVault>, amount: u64) -> Result<()> {
        instructions::deposit_vault(ctx, amount)
    }

    pub fn withdraw_vault(ctx: Context<WithdrawVault>, amount: u64) -> Result<()> {
        instructions::withdraw_vault(ctx, amount)
    }

    pub fn set_margin_config(
        ctx: Context<SetMarginConfig>,
        margin_mode: u8,
        account_type: u8,
        max_leverage: u8,
    ) -> Result<()> {
        instructions::set_margin_config(ctx, margin_mode, account_type, max_leverage)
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
        instructions::place_conditional_order(
            ctx,
            order_id,
            order_type,
            side,
            size_lamports,
            trigger_price_e6,
            is_reduce_only,
        )
    }

    pub fn execute_conditional_order(
        ctx: Context<ExecuteConditionalOrder>,
        oracle_price_e6: u64,
    ) -> Result<()> {
        instructions::execute_conditional_order(ctx, oracle_price_e6)
    }

    pub fn cancel_conditional_order(ctx: Context<CancelConditionalOrder>) -> Result<()> {
        instructions::cancel_conditional_order(ctx)
    }
}
