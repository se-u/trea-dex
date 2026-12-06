use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;

use crate::constants::{PM_AMM_PROGRAM_ID, SPL_TOKEN_PROGRAM_ID};
use crate::errors::ResolverError;

/// Exact discriminator for `pm_amm::initialize_market` from `@pm-amm/sdk/src/idl/pm_amm.json`.
const INITIALIZE_MARKET_DISC: [u8; 8] = [35, 35, 189, 193, 155, 48, 170, 203];

/// Exact discriminator for `pm_amm::resolve_market` from `@pm-amm/sdk/src/idl/pm_amm.json`.
const RESOLVE_MARKET_DISC: [u8; 8] = [155, 23, 80, 173, 46, 74, 23, 239];

/// Exact discriminator for `pm_amm::deposit_liquidity` from `@pm-amm/sdk/src/idl/pm_amm.json`.
const DEPOSIT_LIQUIDITY_DISC: [u8; 8] = [245, 99, 59, 25, 151, 71, 233, 249];

/// Exact discriminator for `pm_amm::withdraw_liquidity` from `@pm-amm/sdk/src/idl/pm_amm.json`.
const WITHDRAW_LIQUIDITY_DISC: [u8; 8] = [149, 158, 33, 185, 47, 243, 253, 31];

/// Exact discriminator for `pm_amm::redeem_pair` from `@pm-amm/sdk/src/idl/pm_amm.json`.
const REDEEM_PAIR_DISC: [u8; 8] = [157, 102, 125, 192, 31, 48, 165, 114];

/// Exact discriminator for `pm_amm::claim_winnings` from `@pm-amm/sdk/src/idl/pm_amm.json`.
const CLAIM_WINNINGS_DISC: [u8; 8] = [161, 215, 24, 59, 14, 236, 242, 221];

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq)]
pub enum PmAmmSide {
    Yes,
    No,
}

#[derive(AnchorSerialize)]
struct InitializeMarketArgs {
    market_id: u64,
    end_ts: i64,
    name: String,
    initial_price_bps: u16,
}

#[derive(AnchorSerialize)]
struct ResolveMarketArgs {
    winning_side: PmAmmSide,
}

pub fn cpi_initialize_market<'info>(
    pm_amm_program: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    market: &AccountInfo<'info>,
    collateral_mint: &AccountInfo<'info>,
    yes_mint: &AccountInfo<'info>,
    no_mint: &AccountInfo<'info>,
    vault: &AccountInfo<'info>,
    yes_metadata: &AccountInfo<'info>,
    no_metadata: &AccountInfo<'info>,
    token_metadata_program: &AccountInfo<'info>,
    system_program: &AccountInfo<'info>,
    token_program: &AccountInfo<'info>,
    rent: &AccountInfo<'info>,
    market_id: u64,
    end_ts: i64,
    name: String,
    initial_price_bps: u16,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    require_keys_eq!(pm_amm_program.key(), PM_AMM_PROGRAM_ID);

    let mut data = Vec::with_capacity(8 + 8 + 8 + 4 + name.len() + 2);
    data.extend_from_slice(&INITIALIZE_MARKET_DISC);
    InitializeMarketArgs {
        market_id,
        end_ts,
        name,
        initial_price_bps,
    }
    .serialize(&mut data)?;

    let accounts = vec![
        AccountMeta::new(authority.key(), true),
        AccountMeta::new(market.key(), false),
        AccountMeta::new_readonly(collateral_mint.key(), false),
        AccountMeta::new(yes_mint.key(), false),
        AccountMeta::new(no_mint.key(), false),
        AccountMeta::new(vault.key(), false),
        AccountMeta::new(yes_metadata.key(), false),
        AccountMeta::new(no_metadata.key(), false),
        AccountMeta::new_readonly(token_metadata_program.key(), false),
        AccountMeta::new_readonly(system_program.key(), false),
        AccountMeta::new_readonly(token_program.key(), false),
        AccountMeta::new_readonly(rent.key(), false),
    ];

    let ix = Instruction {
        program_id: PM_AMM_PROGRAM_ID,
        accounts,
        data,
    };

    invoke_signed(
        &ix,
        &[
            authority.clone(),
            market.clone(),
            collateral_mint.clone(),
            yes_mint.clone(),
            no_mint.clone(),
            vault.clone(),
            yes_metadata.clone(),
            no_metadata.clone(),
            token_metadata_program.clone(),
            system_program.clone(),
            token_program.clone(),
            rent.clone(),
        ],
        signer_seeds,
    )?;

    Ok(())
}

pub fn cpi_resolve_market<'info>(
    pm_amm_program: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    market: &AccountInfo<'info>,
    winning_side: PmAmmSide,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    require_keys_eq!(pm_amm_program.key(), PM_AMM_PROGRAM_ID);

    let mut data = Vec::with_capacity(9);
    data.extend_from_slice(&RESOLVE_MARKET_DISC);
    ResolveMarketArgs { winning_side }.serialize(&mut data)?;

    let accounts = vec![
        AccountMeta::new_readonly(authority.key(), true),
        AccountMeta::new(market.key(), false),
    ];

    let ix = Instruction {
        program_id: PM_AMM_PROGRAM_ID,
        accounts,
        data,
    };

    invoke_signed(&ix, &[authority.clone(), market.clone()], signer_seeds)?;

    Ok(())
}

/// Funds the zero-data `resolver_authority` PDA, invokes `pm_amm::initialize_market`
/// so `resolver_authority` is locked as the market authority, and refunds leftover lamports.
#[allow(clippy::too_many_arguments)]
pub fn initialize_market_with_pda_authority<'info>(
    payer: &AccountInfo<'info>,
    resolver_authority: &AccountInfo<'info>,
    pm_amm_program: &AccountInfo<'info>,
    market: &AccountInfo<'info>,
    collateral_mint: &AccountInfo<'info>,
    yes_mint: &AccountInfo<'info>,
    no_mint: &AccountInfo<'info>,
    vault: &AccountInfo<'info>,
    yes_metadata: &AccountInfo<'info>,
    no_metadata: &AccountInfo<'info>,
    token_metadata_program: &AccountInfo<'info>,
    system_program: &AccountInfo<'info>,
    token_program: &AccountInfo<'info>,
    rent: &AccountInfo<'info>,
    market_id: u64,
    end_ts: i64,
    name: String,
    initial_price_bps: u16,
    authority_funding_lamports: u64,
    authority_bump: u8,
) -> Result<()> {
    use anchor_lang::system_program;

    if authority_funding_lamports > 0 {
        system_program::transfer(
            CpiContext::new(
                system_program.clone(),
                system_program::Transfer {
                    from: payer.clone(),
                    to: resolver_authority.clone(),
                },
            ),
            authority_funding_lamports,
        )?;
    }

    let market_key = market.key();
    let authority_seeds: &[&[u8]] = &[
        crate::constants::AUTHORITY_SEED,
        market_key.as_ref(),
        &[authority_bump],
    ];

    cpi_initialize_market(
        pm_amm_program,
        resolver_authority,
        market,
        collateral_mint,
        yes_mint,
        no_mint,
        vault,
        yes_metadata,
        no_metadata,
        token_metadata_program,
        system_program,
        token_program,
        rent,
        market_id,
        end_ts,
        name,
        initial_price_bps,
        &[authority_seeds],
    )?;

    let leftover = resolver_authority.lamports();
    if leftover > 0 {
        system_program::transfer(
            CpiContext::new_with_signer(
                system_program.clone(),
                system_program::Transfer {
                    from: resolver_authority.clone(),
                    to: payer.clone(),
                },
                &[authority_seeds],
            ),
            leftover,
        )?;
    }

    Ok(())
}

pub fn read_token_account(account: &AccountInfo, expected_mint: &Pubkey, expected_owner: &Pubkey) -> Result<u64> {
    require_keys_eq!(*account.owner, SPL_TOKEN_PROGRAM_ID, ResolverError::InvalidTokenAccount);
    let data = account.try_borrow_data()?;
    require!(data.len() >= 72, ResolverError::InvalidTokenAccount);
    let mint = Pubkey::try_from(&data[0..32]).map_err(|_| ResolverError::InvalidTokenAccount)?;
    let owner = Pubkey::try_from(&data[32..64]).map_err(|_| ResolverError::InvalidTokenAccount)?;
    require_keys_eq!(mint, *expected_mint, ResolverError::InvalidTokenAccount);
    require_keys_eq!(owner, *expected_owner, ResolverError::InvalidTokenAccount);
    let amount = u64::from_le_bytes(data[64..72].try_into().map_err(|_| ResolverError::InvalidTokenAccount)?);
    Ok(amount)
}

pub fn spl_token_transfer<'info>(
    token_program: &AccountInfo<'info>,
    source: &AccountInfo<'info>,
    destination: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    amount: u64,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    require_keys_eq!(token_program.key(), SPL_TOKEN_PROGRAM_ID, ResolverError::InvalidTokenAccount);
    let mut data = Vec::with_capacity(9);
    data.push(3u8);
    data.extend_from_slice(&amount.to_le_bytes());

    let ix = Instruction {
        program_id: SPL_TOKEN_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(source.key(), false),
            AccountMeta::new(destination.key(), false),
            AccountMeta::new_readonly(authority.key(), true),
        ],
        data,
    };

    let infos = [source.clone(), destination.clone(), authority.clone()];
    if signer_seeds.is_empty() {
        anchor_lang::solana_program::program::invoke(&ix, &infos)?;
    } else {
        invoke_signed(&ix, &infos, signer_seeds)?;
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn cpi_deposit_liquidity<'info>(
    pm_amm_program: &AccountInfo<'info>,
    signer: &AccountInfo<'info>,
    market: &AccountInfo<'info>,
    collateral_mint: &AccountInfo<'info>,
    market_vault: &AccountInfo<'info>,
    user_collateral: &AccountInfo<'info>,
    lp_position: &AccountInfo<'info>,
    system_program: &AccountInfo<'info>,
    token_program: &AccountInfo<'info>,
    amount: u64,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    require_keys_eq!(pm_amm_program.key(), PM_AMM_PROGRAM_ID);
    let mut data = Vec::with_capacity(16);
    data.extend_from_slice(&DEPOSIT_LIQUIDITY_DISC);
    data.extend_from_slice(&amount.to_le_bytes());

    let ix = Instruction {
        program_id: PM_AMM_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(signer.key(), true),
            AccountMeta::new(market.key(), false),
            AccountMeta::new_readonly(collateral_mint.key(), false),
            AccountMeta::new(market_vault.key(), false),
            AccountMeta::new(user_collateral.key(), false),
            AccountMeta::new(lp_position.key(), false),
            AccountMeta::new_readonly(system_program.key(), false),
            AccountMeta::new_readonly(token_program.key(), false),
        ],
        data,
    };

    invoke_signed(
        &ix,
        &[
            signer.clone(),
            market.clone(),
            collateral_mint.clone(),
            market_vault.clone(),
            user_collateral.clone(),
            lp_position.clone(),
            system_program.clone(),
            token_program.clone(),
        ],
        signer_seeds,
    )?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn cpi_withdraw_liquidity<'info>(
    pm_amm_program: &AccountInfo<'info>,
    signer: &AccountInfo<'info>,
    market: &AccountInfo<'info>,
    collateral_mint: &AccountInfo<'info>,
    yes_mint: &AccountInfo<'info>,
    no_mint: &AccountInfo<'info>,
    lp_position: &AccountInfo<'info>,
    user_yes: &AccountInfo<'info>,
    user_no: &AccountInfo<'info>,
    token_program: &AccountInfo<'info>,
    shares_to_burn: u128,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    require_keys_eq!(pm_amm_program.key(), PM_AMM_PROGRAM_ID);
    let mut data = Vec::with_capacity(24);
    data.extend_from_slice(&WITHDRAW_LIQUIDITY_DISC);
    data.extend_from_slice(&shares_to_burn.to_le_bytes());

    let ix = Instruction {
        program_id: PM_AMM_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(signer.key(), true),
            AccountMeta::new(market.key(), false),
            AccountMeta::new_readonly(collateral_mint.key(), false),
            AccountMeta::new(yes_mint.key(), false),
            AccountMeta::new(no_mint.key(), false),
            AccountMeta::new(lp_position.key(), false),
            AccountMeta::new(user_yes.key(), false),
            AccountMeta::new(user_no.key(), false),
            AccountMeta::new_readonly(token_program.key(), false),
        ],
        data,
    };

    invoke_signed(
        &ix,
        &[
            signer.clone(),
            market.clone(),
            collateral_mint.clone(),
            yes_mint.clone(),
            no_mint.clone(),
            lp_position.clone(),
            user_yes.clone(),
            user_no.clone(),
            token_program.clone(),
        ],
        signer_seeds,
    )?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn cpi_redeem_or_claim<'info>(
    pm_amm_program: &AccountInfo<'info>,
    signer: &AccountInfo<'info>,
    market: &AccountInfo<'info>,
    collateral_mint: &AccountInfo<'info>,
    yes_mint: &AccountInfo<'info>,
    no_mint: &AccountInfo<'info>,
    market_vault: &AccountInfo<'info>,
    user_yes: &AccountInfo<'info>,
    user_no: &AccountInfo<'info>,
    user_collateral: &AccountInfo<'info>,
    token_program: &AccountInfo<'info>,
    amount: u64,
    is_claim_winnings: bool,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    require_keys_eq!(pm_amm_program.key(), PM_AMM_PROGRAM_ID);
    let disc = if is_claim_winnings { CLAIM_WINNINGS_DISC } else { REDEEM_PAIR_DISC };
    let mut data = Vec::with_capacity(16);
    data.extend_from_slice(&disc);
    data.extend_from_slice(&amount.to_le_bytes());

    let ix = Instruction {
        program_id: PM_AMM_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(signer.key(), true),
            AccountMeta::new_readonly(market.key(), false),
            AccountMeta::new_readonly(collateral_mint.key(), false),
            AccountMeta::new(yes_mint.key(), false),
            AccountMeta::new(no_mint.key(), false),
            AccountMeta::new(market_vault.key(), false),
            AccountMeta::new(user_yes.key(), false),
            AccountMeta::new(user_no.key(), false),
            AccountMeta::new(user_collateral.key(), false),
            AccountMeta::new_readonly(token_program.key(), false),
        ],
        data,
    };

    invoke_signed(
        &ix,
        &[
            signer.clone(),
            market.clone(),
            collateral_mint.clone(),
            yes_mint.clone(),
            no_mint.clone(),
            market_vault.clone(),
            user_yes.clone(),
            user_no.clone(),
            user_collateral.clone(),
            token_program.clone(),
        ],
        signer_seeds,
    )?;
    Ok(())
}
