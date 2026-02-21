use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::token_2022;
use anchor_spl::token_interface::{Mint, TokenInterface, TokenAccount};
use anchor_spl::associated_token::AssociatedToken;

use crate::error::AmmError;
use crate::math::{check_invariant, get_amount_out};
use crate::state::{Pool, SwapEvent};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct SwapParams {
    /// Amount in (SOL lamports for SOL→token, raw token units for token→SOL).
    pub amount_in: u64,
    /// Minimum amount out (slippage protection).
    pub min_amount_out: u64,
}

#[derive(Accounts)]
pub struct Swap<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    pub mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        seeds = [Pool::SEED, mint.key().as_ref()],
        bump = pool.bump,
        has_one = mint,
    )]
    pub pool: Account<'info, Pool>,

    /// Pool SOL vault.
    #[account(
        mut,
        seeds = [Pool::SOL_VAULT_SEED, mint.key().as_ref()],
        bump = pool.sol_vault_bump,
    )]
    pub sol_vault: SystemAccount<'info>,

    /// Pool token vault.
    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = pool,
        associated_token::token_program = token_program,
    )]
    pub token_vault: InterfaceAccount<'info, TokenAccount>,

    /// User's token account.
    #[account(
        init_if_needed,
        payer = user,
        associated_token::mint = mint,
        associated_token::authority = user,
        associated_token::token_program = token_program,
    )]
    pub user_token_account: InterfaceAccount<'info, TokenAccount>,

    /// Treasury for protocol fees.
    /// CHECK: validated against pool.treasury
    #[account(
        mut,
        constraint = treasury.key() == pool.treasury,
    )]
    pub treasury: SystemAccount<'info>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// SOL → Token swap
pub fn handler_sol_for_token(ctx: Context<Swap>, params: SwapParams) -> Result<()> {
    let pool = &ctx.accounts.pool;
    require!(pool.is_seeded, AmmError::NotSeeded);
    require!(params.amount_in > 0, AmmError::ZeroAmount);

    let tokens_out = get_amount_out(
        params.amount_in,
        pool.sol_reserve,
        pool.token_reserve,
        pool.fee_bps,
    )?;

    require!(tokens_out >= params.min_amount_out, AmmError::SlippageExceeded);

    // Protocol fee from input
    let protocol_fee = compute_protocol_fee(params.amount_in, pool.fee_bps, pool.protocol_fee_share_bps)?;

    // Transfer SOL from user to vault
    system_program::transfer(
        CpiContext::new(
            ctx.accounts.system_program.to_account_info(),
            system_program::Transfer {
                from: ctx.accounts.user.to_account_info(),
                to: ctx.accounts.sol_vault.to_account_info(),
            },
        ),
        params.amount_in,
    )?;

    // Send protocol fee from vault to treasury
    if protocol_fee > 0 {
        **ctx.accounts.sol_vault.to_account_info().try_borrow_mut_lamports()? -= protocol_fee;
        **ctx.accounts.treasury.to_account_info().try_borrow_mut_lamports()? += protocol_fee;
    }

    // Transfer tokens from vault to user using pool PDA as authority
    let mint_key = ctx.accounts.mint.key();
    let signer_seeds: &[&[&[u8]]] = &[&[Pool::SEED, mint_key.as_ref(), &[pool.bump]]];

    token_2022::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            token_2022::TransferChecked {
                from: ctx.accounts.token_vault.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.user_token_account.to_account_info(),
                authority: ctx.accounts.pool.to_account_info(),
            },
            signer_seeds,
        ),
        tokens_out,
        ctx.accounts.mint.decimals,
    )?;

    // Update reserves
    let old_sol = pool.sol_reserve;
    let old_token = pool.token_reserve;
    let p = &mut ctx.accounts.pool;
    p.sol_reserve = p.sol_reserve
        .checked_add(params.amount_in)
        .and_then(|v| v.checked_sub(protocol_fee))
        .ok_or(AmmError::MathOverflow)?;
    p.token_reserve = p.token_reserve
        .checked_sub(tokens_out)
        .ok_or(AmmError::MathOverflow)?;
    p.total_volume_sol = p.total_volume_sol
        .saturating_add(params.amount_in);

    check_invariant(old_sol, old_token, p.sol_reserve, p.token_reserve)?;

    emit!(SwapEvent {
        pool: p.key(),
        mint: ctx.accounts.mint.key(),
        user: ctx.accounts.user.key(),
        sol_in: params.amount_in,
        token_in: 0,
        sol_out: 0,
        token_out: tokens_out,
        fee: protocol_fee,
        sol_reserve: p.sol_reserve,
        token_reserve: p.token_reserve,
        slot: Clock::get()?.slot,
    });

    msg!("Swap SOL→Token: {} lamports → {} tokens", params.amount_in, tokens_out);
    Ok(())
}

/// Token → SOL swap
pub fn handler_token_for_sol(ctx: Context<Swap>, params: SwapParams) -> Result<()> {
    let pool = &ctx.accounts.pool;
    require!(pool.is_seeded, AmmError::NotSeeded);
    require!(params.amount_in > 0, AmmError::ZeroAmount);

    let sol_out = get_amount_out(
        params.amount_in,
        pool.token_reserve,
        pool.sol_reserve,
        pool.fee_bps,
    )?;

    require!(sol_out >= params.min_amount_out, AmmError::SlippageExceeded);

    let protocol_fee = compute_protocol_fee(sol_out, pool.fee_bps, pool.protocol_fee_share_bps)?;
    let sol_to_user = sol_out.checked_sub(protocol_fee).ok_or(AmmError::MathOverflow)?;

    // Transfer tokens from user to vault
    token_2022::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            token_2022::TransferChecked {
                from: ctx.accounts.user_token_account.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.token_vault.to_account_info(),
                authority: ctx.accounts.user.to_account_info(),
            },
        ),
        params.amount_in,
        ctx.accounts.mint.decimals,
    )?;

    // Transfer SOL from vault to user
    **ctx.accounts.sol_vault.to_account_info().try_borrow_mut_lamports()? -= sol_out;
    **ctx.accounts.user.to_account_info().try_borrow_mut_lamports()? += sol_to_user;
    **ctx.accounts.treasury.to_account_info().try_borrow_mut_lamports()? += protocol_fee;

    // Update reserves
    let old_sol = pool.sol_reserve;
    let old_token = pool.token_reserve;
    let p = &mut ctx.accounts.pool;
    p.token_reserve = p.token_reserve
        .checked_add(params.amount_in)
        .ok_or(AmmError::MathOverflow)?;
    p.sol_reserve = p.sol_reserve
        .checked_sub(sol_out)
        .ok_or(AmmError::MathOverflow)?;
    p.total_volume_sol = p.total_volume_sol
        .saturating_add(sol_out);

    check_invariant(old_sol, old_token, p.sol_reserve, p.token_reserve)?;

    emit!(SwapEvent {
        pool: p.key(),
        mint: ctx.accounts.mint.key(),
        user: ctx.accounts.user.key(),
        sol_in: 0,
        token_in: params.amount_in,
        sol_out: sol_to_user,
        token_out: 0,
        fee: protocol_fee,
        sol_reserve: p.sol_reserve,
        token_reserve: p.token_reserve,
        slot: Clock::get()?.slot,
    });

    msg!("Swap Token→SOL: {} tokens → {} lamports", params.amount_in, sol_to_user);
    Ok(())
}

fn compute_protocol_fee(amount: u64, fee_bps: u16, protocol_share_bps: u16) -> Result<u64> {
    let total_fee = (amount as u128)
        .checked_mul(fee_bps as u128)
        .ok_or(AmmError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(AmmError::MathOverflow)?;
    let protocol_fee = total_fee
        .checked_mul(protocol_share_bps as u128)
        .ok_or(AmmError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(AmmError::MathOverflow)?;
    u64::try_from(protocol_fee).map_err(|_| error!(AmmError::MathOverflow))
}
