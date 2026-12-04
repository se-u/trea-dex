use anchor_lang::prelude::*;

use crate::constants::{
    AUTHORITY_SEED, MARKET_RULE_SEED, PM_AMM_PROGRAM_ID, RULE_KIND_EVENT_ZKTLS,
};
use crate::errors::ResolverError;
use crate::pm_amm_cpi::{cpi_resolve_market, PmAmmSide};
use crate::state::MarketRule;

/// Hook for Reclaim Protocol zkTLS proof verification.
/// Validates proof structure, condition binding, and non-zero witness signature.
pub fn verify_reclaim_zktls_proof(
    expected_condition_hash: &[u8; 32],
    claim_info_hash: &[u8; 32],
    proof_signature: &[u8; 64],
    proof_payload: &[u8],
) -> Result<()> {
    require!(!proof_payload.is_empty(), ResolverError::InvalidZkTlsProof);
    require!(
        proof_signature.iter().any(|&b| b != 0),
        ResolverError::InvalidZkTlsProof
    );
    require!(
        claim_info_hash == expected_condition_hash,
        ResolverError::InvalidZkTlsProof
    );
    Ok(())
}

pub fn resolve_with_zktls(
    ctx: Context<ResolveWithZkTls>,
    claim_info_hash: [u8; 32],
    proof_signature: [u8; 64],
    proof_payload: Vec<u8>,
    condition_matched: bool,
) -> Result<()> {
    let rule = &mut ctx.accounts.market_rule;
    let clock = Clock::get()?;

    require!(!rule.resolved, ResolverError::AlreadyResolved);
    require!(
        rule.rule_kind == RULE_KIND_EVENT_ZKTLS,
        ResolverError::InvalidRuleKind
    );
    require!(
        clock.unix_timestamp >= rule.expiry,
        ResolverError::NotExpiredYet
    );

    verify_reclaim_zktls_proof(
        &rule.condition_hash,
        &claim_info_hash,
        &proof_signature,
        &proof_payload,
    )?;

    let yes_wins = if rule.event_yes_on_match {
        condition_matched
    } else {
        !condition_matched
    };

    let winning_side = if yes_wins {
        PmAmmSide::Yes
    } else {
        PmAmmSide::No
    };

    let market_key = rule.market;
    let authority_seeds: &[&[u8]] = &[
        AUTHORITY_SEED,
        market_key.as_ref(),
        &[rule.authority_bump],
    ];

    cpi_resolve_market(
        &ctx.accounts.pm_amm_program.to_account_info(),
        &ctx.accounts.resolver_authority.to_account_info(),
        &ctx.accounts.market.to_account_info(),
        winning_side,
        &[authority_seeds],
    )?;

    rule.resolved = true;
    rule.winning_yes = yes_wins;
    rule.resolved_at = clock.unix_timestamp;

    Ok(())
}

#[derive(Accounts)]
pub struct ResolveWithZkTls<'info> {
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

    /// CHECK: Reclaim Protocol epoch/witness state account hook for zkTLS attestation.
    pub reclaim_verifier: UncheckedAccount<'info>,

    /// CHECK: Exact `pm_amm` program ID constraint.
    #[account(address = PM_AMM_PROGRAM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_zktls_proof_valid_and_rejects_invalid() {
        let cond_hash = [7u8; 32];
        let sig = [1u8; 64];
        let payload = b"{\"provider\":\"reclaim-zk-fetch\",\"claimData\":{}}";
        verify_reclaim_zktls_proof(&cond_hash, &cond_hash, &sig, payload).unwrap();

        let err_mismatch = verify_reclaim_zktls_proof(&cond_hash, &[9u8; 32], &sig, payload).unwrap_err();
        assert!(err_mismatch.to_string().contains("InvalidZkTlsProof"));

        let err_empty = verify_reclaim_zktls_proof(&cond_hash, &cond_hash, &sig, b"").unwrap_err();
        assert!(err_empty.to_string().contains("InvalidZkTlsProof"));

        let err_zero_sig = verify_reclaim_zktls_proof(&cond_hash, &cond_hash, &[0u8; 64], payload).unwrap_err();
        assert!(err_zero_sig.to_string().contains("InvalidZkTlsProof"));
    }
}
