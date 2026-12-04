use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;

use crate::constants::PM_AMM_PROGRAM_ID;

/// Exact discriminator for `pm_amm::initialize_market` from `@pm-amm/sdk/src/idl/pm_amm.json`.
const INITIALIZE_MARKET_DISC: [u8; 8] = [35, 35, 189, 193, 155, 48, 170, 203];

/// Exact discriminator for `pm_amm::resolve_market` from `@pm-amm/sdk/src/idl/pm_amm.json`.
const RESOLVE_MARKET_DISC: [u8; 8] = [155, 23, 80, 173, 46, 74, 23, 239];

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
