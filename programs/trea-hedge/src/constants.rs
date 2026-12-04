use anchor_lang::prelude::*;

pub const MARKET_RULE_SEED: &[u8] = b"market_rule";
pub const AUTHORITY_SEED: &[u8] = b"authority";
pub const HEDGE_POLICY_SEED: &[u8] = b"hedge_policy";

pub const PM_AMM_PROGRAM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");

pub const VELOCITY_SOL_ORACLE: Pubkey = pubkey!("2k3UHX6ehRFzx5fTVvbL6FwXhMjkucjJDL9MuVKLo8TV");
pub const VELOCITY_BTC_ORACLE: Pubkey = pubkey!("J7Fp8iTKuKdCM7PnzqHXTdTo5Jr7ykAmiDyvpz58GJGZ");
pub const VELOCITY_ETH_ORACLE: Pubkey = pubkey!("6wQ5RiQ7usJ3TqYZSiuAPZHrVCeSWNrvace84khDKEmH");

pub const RULE_KIND_PYTH: u8 = 0;
pub const RULE_KIND_VELOCITY: u8 = 1;
pub const RULE_KIND_EVENT_ZKTLS: u8 = 2;

pub const VELOCITY_PRICE_EXPONENT: i32 = -8;
pub const VELOCITY_ORACLE_MIN_LEN: usize = 24;

pub const MAX_PRICE_AGE_SECS: u64 = 300;
pub const DEFAULT_MAX_CONF_BPS: u16 = 100; // 1.00%
pub const MAX_ALLOWED_CONF_BPS: u16 = 500; // 5.00% hard ceiling
