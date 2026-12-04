use anchor_lang::prelude::*;

pub const PERMIT_SEED: &[u8] = b"permit";
pub const VAULT_SEED: &[u8] = b"vault";
pub const ORDER_SEED: &[u8] = b"order";

#[account]
pub struct PermitState {
    pub owner: Pubkey,
    pub agent: Pubkey,
    pub max_spend_per_trade: u64,
    pub max_daily_budget: u64,
    pub spent_today: u64,
    pub last_spend_timestamp: i64,
    pub max_slippage_bps: u16,
    pub is_active: bool,
    pub expiry: i64,
    pub bump: u8,
}

impl PermitState {
    // 8 disc + 32 owner + 32 agent + 8 max_spend + 8 daily_budget + 8 spent_today + 8 timestamp + 2 slippage + 1 active + 8 expiry + 1 bump
    pub const LEN: usize = 8 + 32 + 32 + 8 + 8 + 8 + 8 + 2 + 1 + 8 + 1;
}

#[account]
pub struct AgentVault {
    pub owner: Pubkey,
    pub total_deposited: u64,
    pub locked_margin: u64,
    pub margin_mode: u8,  // 0 = Cross, 1 = Isolated
    pub account_type: u8, // 0 = Default, 1 = Unified, 2 = PortfolioMargin, 3 = Manual
    pub max_leverage: u8, // 1..=20
    pub bump: u8,
}

impl AgentVault {
    // 8 disc + 32 owner + 8 total_deposited + 8 locked_margin + 1 margin_mode + 1 account_type + 1 max_leverage + 1 bump
    pub const LEN: usize = 8 + 32 + 8 + 8 + 1 + 1 + 1 + 1;
}

#[account]
pub struct ConditionalOrder {
    pub owner: Pubkey,
    pub order_id: u64,
    pub order_type: u8, // 0=Limit, 1=StopLimit, 2=StopMarket, 3=TakeLimit, 4=TakeMarket, 5=TrailingStop, 6=TWAP
    pub side: u8,       // 0=Long, 1=Short
    pub size_lamports: u64,
    pub trigger_price_e6: u64,
    pub is_reduce_only: bool,
    pub is_executed: bool,
    pub is_cancelled: bool,
    pub created_at: i64,
    pub bump: u8,
}

impl ConditionalOrder {
    // 8 disc + 32 owner + 8 order_id + 1 order_type + 1 side + 8 size + 8 trigger + 1 reduce + 1 exec + 1 cancel + 8 created + 1 bump
    pub const LEN: usize = 8 + 32 + 8 + 1 + 1 + 8 + 8 + 1 + 1 + 1 + 8 + 1;
}
