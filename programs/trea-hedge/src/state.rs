use anchor_lang::prelude::*;

#[account]
pub struct MarketRule {
    pub market: Pubkey,
    pub creator: Pubkey,
    pub feed_id: [u8; 32],
    pub target_price: i64,
    pub target_exponent: i32,
    pub max_conf_bps: u16,
    pub expiry: i64,
    pub resolved: bool,
    pub winning_yes: bool,
    pub resolved_price: i64,
    pub resolved_at: i64,
    pub authority_bump: u8,
    pub bump: u8,
    pub rule_kind: u8,
    pub is_greater_or_equal: bool,
    pub velocity_oracle: Pubkey,
    pub initial_liquidity: u64,
    pub source_url_len: u8,
    pub source_url: [u8; 128],
    pub condition_hash: [u8; 32],
    pub event_yes_on_match: bool,
}

impl MarketRule {
    // 8 disc + 32 market + 32 creator + 32 feed_id + 8 target_price + 4 target_exponent
    // + 2 max_conf_bps + 8 expiry + 1 resolved + 1 winning_yes + 8 resolved_price
    // + 8 resolved_at + 1 authority_bump + 1 bump
    // + 1 rule_kind + 1 is_greater_or_equal + 32 velocity_oracle + 8 initial_liquidity
    // + 1 source_url_len + 128 source_url + 32 condition_hash + 1 event_yes_on_match
    pub const LEN: usize = 8 + 32 + 32 + 32 + 8 + 4 + 2 + 8 + 1 + 1 + 8 + 8 + 1 + 1 + 1 + 1 + 32 + 8 + 1 + 128 + 32 + 1;
}

#[account]
pub struct HedgePolicy {
    pub user: Pubkey,
    pub market_rule: Pubkey,
    pub pm_market: Pubkey,
    pub perp_user: Pubkey,
    pub perp_market_index: u16,
    pub is_long: bool,
    pub hedge_is_yes: bool,
    pub entry_price: i64,
    pub liquidation_price: i64,
    pub hedge_stake_amount: u64,
    pub created_at: i64,
    pub bump: u8,
}

impl HedgePolicy {
    pub const LEN: usize = 8 + 32 + 32 + 32 + 32 + 2 + 1 + 1 + 8 + 8 + 8 + 8 + 1;
}
