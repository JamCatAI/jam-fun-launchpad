use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenInterface, TokenAccount};
use anchor_spl::associated_token::AssociatedToken;

use crate::error::AmmError;
use crate::state::Pool;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct CreatePoolParams {
    pub fee_bps: u16,
    pub protocol_fee_share_bps: u16,
    pub treasury: Pubkey,
}

#[derive(Accounts)]
pub struct CreatePool<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    pub mint: InterfaceAccount<'info, Mint>,

    #[account(
        init,
        payer = payer,
        space = Pool::LEN,
        seeds = [Pool::SEED, mint.key().as_ref()],
        bump,
    )]
    pub pool: Account<'info, Pool>,

    /// SOL vault for this pool.
    #[account(
        init,
        payer = payer,
        space = 0,
        seeds = [Pool::SOL_VAULT_SEED, mint.key().as_ref()],
        bump,
    )]
    pub sol_vault: SystemAccount<'info>,

    /// Token vault for this pool.
    #[account(
        init,
        payer = payer,
        associated_token::mint = mint,
        associated_token::authority = pool,
        associated_token::token_program = token_program,
    )]
    pub token_vault: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<CreatePool>, params: CreatePoolParams) -> Result<()> {
    require!(
        (params.fee_bps as u32) < 10_000,
        AmmError::InvalidFeeConfig
    );

    let pool = &mut ctx.accounts.pool;
    pool.mint = ctx.accounts.mint.key();
    pool.sol_reserve = 0;
    pool.token_reserve = 0;
    pool.fee_bps = params.fee_bps;
    pool.protocol_fee_share_bps = params.protocol_fee_share_bps;
    pool.treasury = params.treasury;
    pool.is_seeded = false;
    pool.total_volume_sol = 0;
    pool.bump = ctx.bumps.pool;
    pool.sol_vault_bump = ctx.bumps.sol_vault;

    msg!("AMM pool created for mint={}", ctx.accounts.mint.key());
    Ok(())
}
