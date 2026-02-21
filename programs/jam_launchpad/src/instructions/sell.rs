//! Instruction: sell
//!
//! User sends tokens, receives SOL from the vault.
//! Fee is taken from the token input before the swap formula.

use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::token_2022;
use anchor_spl::token_interface::{Mint, TokenInterface, TokenAccount};

use crate::curve::{deduct_fee_from_input, quote_sell, split_fees};
use crate::error::LaunchpadError;
use crate::state::{CurveStatus, GlobalConfig, TokenState, TradeEvent};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct SellParams {
    /// Token amount to sell (raw units).
    pub tokens_in: u64,
    /// Minimum SOL expected (slippage guard).
    pub min_sol_out: u64,
}

#[derive(Accounts)]
pub struct Sell<'info> {
    #[account(mut)]
    pub seller: Signer<'info>,

    #[account(
        seeds = [GlobalConfig::SEED],
        bump = global_config.bump,
    )]
    pub global_config: Account<'info, GlobalConfig>,

    #[account(
        mut,
        seeds = [TokenState::SEED, mint.key().as_ref()],
        bump = token_state.bump,
        has_one = mint,
    )]
    pub token_state: Account<'info, TokenState>,

    #[account(
        mut,
        mint::token_program = token_program,
    )]
    pub mint: InterfaceAccount<'info, Mint>,

    /// SOL vault PDA for this token.
    #[account(
        mut,
        seeds = [TokenState::SOL_VAULT_SEED, mint.key().as_ref()],
        bump = token_state.sol_vault_bump,
    )]
    pub sol_vault: SystemAccount<'info>,

    /// Seller's ATA from which tokens will be burned.
    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = seller,
        associated_token::token_program = token_program,
    )]
    pub seller_token_account: InterfaceAccount<'info, TokenAccount>,

    /// Treasury for protocol fees.
    /// CHECK: validated via constraint
    #[account(
        mut,
        constraint = treasury.key() == global_config.treasury,
    )]
    pub treasury: SystemAccount<'info>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<Sell>, params: SellParams) -> Result<()> {
    let token_state = &ctx.accounts.token_state;
    let cfg = &ctx.accounts.global_config;

    // Guard: curve must be active
    require!(
        token_state.status == CurveStatus::Curve,
        LaunchpadError::CurveFrozen
    );
    require!(params.tokens_in > 0, LaunchpadError::ZeroAmount);

    // ── Compute amounts ──────────────────────────────────────────────────
    let total_fee_bps =
        (cfg.protocol_fee_bps as u64) + (token_state.creator_fee_bps as u64);

    let (tokens_after_fee, _token_fee) =
        deduct_fee_from_input(params.tokens_in, total_fee_bps)?;

    let cp = &token_state.curve_params;
    let sol_out = quote_sell(
        tokens_after_fee,
        cp.virtual_sol_reserves,
        cp.virtual_token_reserves,
        token_state.real_sol_raised,
        token_state.real_tokens_sold,
    )?;

    // Slippage check
    require!(sol_out >= params.min_sol_out, LaunchpadError::SlippageExceeded);

    // Vault has enough SOL?
    require!(
        token_state.real_sol_raised >= sol_out,
        LaunchpadError::InsufficientVaultBalance
    );

    // Compute SOL fee that goes to protocol/creator
    // We compute fee on the output SOL amount for simplicity on sells
    let (protocol_fee, creator_fee_amount) = {
        let sol_fee_total = (sol_out as u128)
            .checked_mul(total_fee_bps)
            .and_then(|v| v.checked_div(10_000 - total_fee_bps))
            .ok_or(LaunchpadError::MathOverflow)?;
        let sol_fee_u64 = u64::try_from(sol_fee_total).map_err(|_| LaunchpadError::MathOverflow)?;
        split_fees(sol_fee_u64, cfg.protocol_fee_bps, token_state.creator_fee_bps)?
    };

    // ── Burn tokens from seller ──────────────────────────────────────────
    token_2022::burn(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            token_2022::Burn {
                mint: ctx.accounts.mint.to_account_info(),
                from: ctx.accounts.seller_token_account.to_account_info(),
                authority: ctx.accounts.seller.to_account_info(),
            },
        ),
        params.tokens_in,
    )?;

    // ── Transfer SOL out of vault to seller ──────────────────────────────
    let mint_key = ctx.accounts.mint.key();
    let vault_signer_seeds: &[&[&[u8]]] = &[&[
        TokenState::SOL_VAULT_SEED,
        mint_key.as_ref(),
        &[ctx.accounts.token_state.sol_vault_bump],
    ]];

    // Transfer SOL from vault to seller
    **ctx.accounts.sol_vault.to_account_info().try_borrow_mut_lamports()? -= sol_out;
    **ctx.accounts.seller.to_account_info().try_borrow_mut_lamports()? += sol_out;

    // ── Send protocol fee ─────────────────────────────────────────────────
    if protocol_fee > 0 {
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer {
                    from: ctx.accounts.seller.to_account_info(),
                    to: ctx.accounts.treasury.to_account_info(),
                },
            ),
            protocol_fee,
        )?;
    }

    // ── Update state ─────────────────────────────────────────────────────
    let ts = &mut ctx.accounts.token_state;
    ts.real_sol_raised = ts
        .real_sol_raised
        .checked_sub(sol_out)
        .ok_or(LaunchpadError::MathOverflow)?;
    ts.real_tokens_sold = ts
        .real_tokens_sold
        .checked_sub(params.tokens_in)
        .ok_or(LaunchpadError::MathOverflow)?;

    let final_sol_raised = ts.real_sol_raised;
    let final_tokens_sold = ts.real_tokens_sold;

    emit!(TradeEvent {
        mint: ctx.accounts.mint.key(),
        user: ctx.accounts.seller.key(),
        is_buy: false,
        sol_amount: sol_out,
        token_amount: params.tokens_in,
        protocol_fee,
        creator_fee: creator_fee_amount,
        real_sol_raised: final_sol_raised,
        real_tokens_sold: final_tokens_sold,
        slot: Clock::get()?.slot,
        virtual_sol_reserves: cp.virtual_sol_reserves,
        virtual_token_reserves: cp.virtual_token_reserves,
    });

    msg!(
        "Sell: {} tokens -> {} lamports | total_raised={}",
        params.tokens_in,
        sol_out,
        final_sol_raised,
    );

    let _ = vault_signer_seeds; // suppress unused warning
    Ok(())
}
