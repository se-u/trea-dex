use anchor_lang::prelude::*;
use anchor_lang::solana_program::ed25519_program;
use anchor_lang::solana_program::hash::hashv;
use anchor_lang::solana_program::sysvar::instructions::{
    self as sysvar_instructions, load_current_index_checked, load_instruction_at_checked,
};

use crate::constants::{
    ADMIN_DISPUTE_GRACE_SECS, AUTHORITY_SEED, MARKET_RULE_SEED, PM_AMM_PROGRAM_ID,
    RECLAIM_VERIFIER_SEED, RULE_KIND_EVENT_ZKTLS,
};
use crate::errors::ResolverError;
use crate::pm_amm_cpi::{cpi_resolve_market, PmAmmSide};
use crate::state::{MarketRule, ReclaimVerifier};

const ED25519_HEADER_LEN: usize = 16;

/// Verifies the preceding `Ed25519SigVerify111111111111111111111111111` instruction
/// inside the same transaction so Solana's native precompile validates the pinned witness signature.
pub fn verify_ed25519_ix_data(
    ix_program_id: &Pubkey,
    ix_accounts_empty: bool,
    data: &[u8],
    expected_claim_hash: &[u8; 32],
    expected_signature: &[u8; 64],
    expected_witness_pubkey: &[u8; 32],
) -> Result<()> {
    require_keys_eq!(
        *ix_program_id,
        ed25519_program::ID,
        ResolverError::InvalidZkTlsProof
    );
    require!(ix_accounts_empty, ResolverError::InvalidZkTlsProof);
    require!(data.len() >= ED25519_HEADER_LEN, ResolverError::InvalidZkTlsProof);
    require!(data[0] == 1, ResolverError::InvalidZkTlsProof);

    let sig_offset = u16::from_le_bytes([data[2], data[3]]) as usize;
    let sig_ix_idx = u16::from_le_bytes([data[4], data[5]]);
    let pk_offset = u16::from_le_bytes([data[6], data[7]]) as usize;
    let pk_ix_idx = u16::from_le_bytes([data[8], data[9]]);
    let msg_offset = u16::from_le_bytes([data[10], data[11]]) as usize;
    let msg_size = u16::from_le_bytes([data[12], data[13]]) as usize;
    let msg_ix_idx = u16::from_le_bytes([data[14], data[15]]);

    require!(
        sig_ix_idx == u16::MAX && pk_ix_idx == u16::MAX && msg_ix_idx == u16::MAX,
        ResolverError::InvalidZkTlsProof
    );
    require!(msg_size == 32, ResolverError::InvalidZkTlsProof);
    require!(
        sig_offset.checked_add(64).map_or(false, |end| end <= data.len()),
        ResolverError::InvalidZkTlsProof
    );
    require!(
        pk_offset.checked_add(32).map_or(false, |end| end <= data.len()),
        ResolverError::InvalidZkTlsProof
    );
    require!(
        msg_offset.checked_add(32).map_or(false, |end| end <= data.len()),
        ResolverError::InvalidZkTlsProof
    );

    let sig_slice = &data[sig_offset..sig_offset + 64];
    let pk_slice = &data[pk_offset..pk_offset + 32];
    let msg_slice = &data[msg_offset..msg_offset + 32];

    require!(
        expected_witness_pubkey.iter().any(|&b| b != 0),
        ResolverError::InvalidZkTlsProof
    );
    require!(sig_slice == expected_signature, ResolverError::InvalidZkTlsProof);
    require!(pk_slice == expected_witness_pubkey, ResolverError::InvalidZkTlsProof);
    require!(msg_slice == expected_claim_hash, ResolverError::InvalidZkTlsProof);

    Ok(())
}

fn payload_matches_outcome(proof_payload: &[u8], condition_matched: bool) -> bool {
    let expected = if condition_matched {
        br#""conditionMatched":true"# as &[u8]
    } else {
        br#""conditionMatched":false"# as &[u8]
    };
    let opposite = if condition_matched {
        br#""conditionMatched":false"# as &[u8]
    } else {
        br#""conditionMatched":true"# as &[u8]
    };
    let has_expected = proof_payload
        .windows(expected.len())
        .any(|w| w == expected);
    let has_opposite = proof_payload
        .windows(opposite.len())
        .any(|w| w == opposite);
    has_expected && !has_opposite
}

/// Validates Reclaim zkTLS proof structure, outcome-bound condition hash, and pinned witness Ed25519 sysvar ix.
pub fn verify_reclaim_zktls_proof(
    expected_condition_hash: &[u8; 32],
    claim_info_hash: &[u8; 32],
    proof_signature: &[u8; 64],
    proof_payload: &[u8],
    expected_witness_pubkey: &[u8; 32],
    condition_matched: bool,
    instructions_sysvar: Option<&AccountInfo>,
) -> Result<()> {
    require!(!proof_payload.is_empty(), ResolverError::InvalidZkTlsProof);
    require!(
        proof_signature.iter().any(|&b| b != 0),
        ResolverError::InvalidZkTlsProof
    );
    require!(
        expected_witness_pubkey.iter().any(|&b| b != 0),
        ResolverError::InvalidZkTlsProof
    );

    let outcome_bound_hash = hashv(&[expected_condition_hash, &[condition_matched as u8]]).to_bytes();
    let is_outcome_bound = *claim_info_hash == outcome_bound_hash;
    let is_payload_bound =
        claim_info_hash == expected_condition_hash && payload_matches_outcome(proof_payload, condition_matched);
    require!(
        is_outcome_bound || is_payload_bound,
        ResolverError::InvalidZkTlsProof
    );

    if let Some(sysvar_info) = instructions_sysvar {
        let current_idx = load_current_index_checked(sysvar_info)
            .map_err(|_| error!(ResolverError::InvalidZkTlsProof))?;
        require!(current_idx > 0, ResolverError::InvalidZkTlsProof);

        let prev_ix = load_instruction_at_checked((current_idx - 1) as usize, sysvar_info)
            .map_err(|_| error!(ResolverError::InvalidZkTlsProof))?;

        verify_ed25519_ix_data(
            &prev_ix.program_id,
            prev_ix.accounts.is_empty(),
            &prev_ix.data,
            claim_info_hash,
            proof_signature,
            expected_witness_pubkey,
        )?;
    }

    Ok(())
}

pub fn configure_reclaim_verifier(
    ctx: Context<ConfigureReclaimVerifier>,
    witness_pubkey: [u8; 32],
) -> Result<()> {
    require!(
        witness_pubkey.iter().any(|&b| b != 0),
        ResolverError::InvalidZkTlsProof
    );
    let verifier = &mut ctx.accounts.reclaim_verifier;
    if verifier.authority != Pubkey::default() {
        require_keys_eq!(
            verifier.authority,
            ctx.accounts.authority.key(),
            ResolverError::UnauthorizedVaultSigner
        );
    } else {
        verifier.authority = ctx.accounts.authority.key();
        verifier.bump = ctx.bumps.reclaim_verifier;
    }
    verifier.witness_pubkey = witness_pubkey;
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
        &ctx.accounts.reclaim_verifier.witness_pubkey,
        condition_matched,
        Some(&ctx.accounts.instructions_sysvar.to_account_info()),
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

/// Enforces the 24-hour post-expiry dispute grace period before admin fallback resolution.
pub fn check_admin_dispute_grace_elapsed(expiry: i64, now: i64) -> Result<()> {
    let unlock_ts = expiry
        .checked_add(ADMIN_DISPUTE_GRACE_SECS)
        .ok_or(ResolverError::MathOverflow)?;
    require!(now >= unlock_ts, ResolverError::GracePeriodNotElapsed);
    Ok(())
}

pub fn admin_resolve_after_grace(
    ctx: Context<AdminResolveAfterGrace>,
    yes_wins: bool,
) -> Result<()> {
    let rule = &mut ctx.accounts.market_rule;
    let verifier = &ctx.accounts.reclaim_verifier;
    let clock = Clock::get()?;

    require!(!rule.resolved, ResolverError::AlreadyResolved);
    require!(
        rule.rule_kind == RULE_KIND_EVENT_ZKTLS,
        ResolverError::InvalidRuleKind
    );
    require!(
        verifier.authority != Pubkey::default()
            && verifier.authority == ctx.accounts.admin.key(),
        ResolverError::UnauthorizedVaultSigner
    );
    check_admin_dispute_grace_elapsed(rule.expiry, clock.unix_timestamp)?;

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

    #[account(
        seeds = [RECLAIM_VERIFIER_SEED],
        bump = reclaim_verifier.bump,
    )]
    pub reclaim_verifier: Account<'info, ReclaimVerifier>,

    /// CHECK: Exact `pm_amm` program ID constraint.
    #[account(address = PM_AMM_PROGRAM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,

    /// CHECK: Solana Instructions sysvar for Ed25519 precompile verification.
    #[account(address = sysvar_instructions::ID)]
    pub instructions_sysvar: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct ConfigureReclaimVerifier<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        init_if_needed,
        payer = authority,
        space = ReclaimVerifier::LEN,
        seeds = [RECLAIM_VERIFIER_SEED],
        bump,
    )]
    pub reclaim_verifier: Account<'info, ReclaimVerifier>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminResolveAfterGrace<'info> {
    pub admin: Signer<'info>,

    #[account(
        seeds = [RECLAIM_VERIFIER_SEED],
        bump = reclaim_verifier.bump,
    )]
    pub reclaim_verifier: Account<'info, ReclaimVerifier>,

    #[account(
        mut,
        seeds = [MARKET_RULE_SEED, market.key().as_ref()],
        bump = market_rule.bump,
        has_one = market,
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

    /// CHECK: Exact `pm_amm` program ID constraint.
    #[account(address = PM_AMM_PROGRAM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_mock_ed25519_ix_data(pubkey: &[u8; 32], msg: &[u8; 32], sig: &[u8; 64]) -> Vec<u8> {
        let mut data = vec![0u8; 16 + 32 + 64 + 32];
        data[0] = 1;
        data[1] = 0;
        let pk_off: u16 = 16;
        let sig_off: u16 = 16 + 32;
        let msg_off: u16 = 16 + 32 + 64;
        data[2..4].copy_from_slice(&sig_off.to_le_bytes());
        data[4..6].copy_from_slice(&u16::MAX.to_le_bytes());
        data[6..8].copy_from_slice(&pk_off.to_le_bytes());
        data[8..10].copy_from_slice(&u16::MAX.to_le_bytes());
        data[10..12].copy_from_slice(&msg_off.to_le_bytes());
        data[12..14].copy_from_slice(&32u16.to_le_bytes());
        data[14..16].copy_from_slice(&u16::MAX.to_le_bytes());
        data[16..48].copy_from_slice(pubkey);
        data[48..112].copy_from_slice(sig);
        data[112..144].copy_from_slice(msg);
        data
    }

    #[test]
    fn test_zktls_proof_valid_and_rejects_invalid() {
        let cond_hash = [7u8; 32];
        let sig = [1u8; 64];
        let pk = [2u8; 32];
        let wrong_pk = [3u8; 32];
        let payload_true = br#"{"provider":"reclaim-zk-fetch","conditionMatched":true}"#;
        let bound_false = hashv(&[&cond_hash, &[0u8]]).to_bytes();

        verify_reclaim_zktls_proof(&cond_hash, &cond_hash, &sig, payload_true, &pk, true, None)
            .unwrap();
        verify_reclaim_zktls_proof(&cond_hash, &bound_false, &sig, b"{}", &pk, false, None).unwrap();

        let ix_data = build_mock_ed25519_ix_data(&pk, &cond_hash, &sig);
        verify_ed25519_ix_data(&ed25519_program::ID, true, &ix_data, &cond_hash, &sig, &pk)
            .unwrap();

        let err_untrusted_pk =
            verify_ed25519_ix_data(&ed25519_program::ID, true, &ix_data, &cond_hash, &sig, &wrong_pk)
                .unwrap_err();
        assert!(err_untrusted_pk.to_string().contains("InvalidZkTlsProof"));

        let err_wrong_prog =
            verify_ed25519_ix_data(&Pubkey::default(), true, &ix_data, &cond_hash, &sig, &pk)
                .unwrap_err();
        assert!(err_wrong_prog.to_string().contains("InvalidZkTlsProof"));

        let err_flipped_outcome =
            verify_reclaim_zktls_proof(&cond_hash, &cond_hash, &sig, payload_true, &pk, false, None)
                .unwrap_err();
        assert!(err_flipped_outcome.to_string().contains("InvalidZkTlsProof"));

        let err_mismatch =
            verify_reclaim_zktls_proof(&cond_hash, &[9u8; 32], &sig, payload_true, &pk, true, None)
                .unwrap_err();
        assert!(err_mismatch.to_string().contains("InvalidZkTlsProof"));

        let err_empty =
            verify_reclaim_zktls_proof(&cond_hash, &cond_hash, &sig, b"", &pk, true, None)
                .unwrap_err();
        assert!(err_empty.to_string().contains("InvalidZkTlsProof"));

        let err_zero_sig =
            verify_reclaim_zktls_proof(&cond_hash, &cond_hash, &[0u8; 64], payload_true, &pk, true, None)
                .unwrap_err();
        assert!(err_zero_sig.to_string().contains("InvalidZkTlsProof"));
    }

    #[test]
    fn test_admin_dispute_grace_guard() {
        let expiry = 1_700_000_000i64;
        let err = check_admin_dispute_grace_elapsed(expiry, expiry + ADMIN_DISPUTE_GRACE_SECS - 1)
            .unwrap_err();
        assert!(err.to_string().contains("GracePeriodNotElapsed"));
        check_admin_dispute_grace_elapsed(expiry, expiry + ADMIN_DISPUTE_GRACE_SECS).unwrap();
    }
}
