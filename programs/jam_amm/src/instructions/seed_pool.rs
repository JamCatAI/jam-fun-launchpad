use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::token_2022;
use anchor_spl::token_interface::{Mint, TokenInterface, TokenAccount};

use crate::error::AmmError;
use crate::state::{Pool, PoolSeededEvent};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct SeedPoolParams {
    pub sol_amount: u64,
    pub token_amount: u64,
}

#[derive(Accounts)]
pub struct SeedPool<'info> {
    /// The authority seeding the pool — must be the launchpad program PDA or admin.
    #[account(mut)]
    pub authority: Signer<'info>,

    pub mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        seeds = [Pool::SEED, mint.key().as_ref()],
        bump = pool.bump,
        has_one = mint,
    )]
    pub pool: Account<'info, Pool>,

    /// SOL vault of the pool.
    #[account(
        mut,
        seeds = [Pool::SOL_VAULT_SEED, mint.key().as_ref()],
        bump = pool.sol_vault_bump,
    )]
    pub sol_vault: SystemAccount<'info>,

    /// Token vault of the pool.
    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = pool,
        associated_token::token_program = token_program,
    )]
    pub token_vault: InterfaceAccount<'info, TokenAccount>,

    /// Authority's token account to transfer from.
    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = authority,
        associated_token::token_program = token_program,
    )]
    pub authority_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<SeedPool>, params: SeedPoolParams) -> Result<()> {
    require!(!ctx.accounts.pool.is_seeded, AmmError::AlreadySeeded);
    require!(params.sol_amount > 0 && params.token_amount > 0, AmmError::ZeroAmount);

    // Transfer SOL from authority to sol_vault
    system_program::transfer(
        CpiContext::new(
            ctx.accounts.system_program.to_account_info(),
            system_program::Transfer {
                from: ctx.accounts.authority.to_account_info(),
                to: ctx.accounts.sol_vault.to_account_info(),
            },
        ),
        params.sol_amount,
    )?;

    // Transfer tokens from authority to token_vault
    token_2022::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            token_2022::TransferChecked {
                from: ctx.accounts.authority_token_account.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.token_vault.to_account_info(),
                authority: ctx.accounts.authority.to_account_info(),
            },
        ),
        params.token_amount,
        ctx.accounts.mint.decimals,
    )?;

    let pool = &mut ctx.accounts.pool;
    pool.sol_reserve = params.sol_amount;
    pool.token_reserve = params.token_amount;
    pool.is_seeded = true;

    emit!(PoolSeededEvent {
        pool: pool.key(),
        mint: ctx.accounts.mint.key(),
        sol_amount: params.sol_amount,
        token_amount: params.token_amount,
        slot: Clock::get()?.slot,
    });

    msg!(
        "Pool seeded: sol={} tokens={}",
        params.sol_amount,
        params.token_amount
    );
    Ok(())
}
