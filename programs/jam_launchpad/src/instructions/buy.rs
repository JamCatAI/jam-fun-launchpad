//! Instruction: buy
//!
//! User sends SOL, receives tokens minted from the curve.
//! Fee is taken from the SOL input before the swap formula.

use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::token_2022::{self};
use anchor_spl::token_interface::{Mint, TokenInterface, TokenAccount};
use anchor_spl::associated_token::AssociatedToken;

use crate::curve::{deduct_fee_from_input, quote_buy, split_fees};
use crate::error::LaunchpadError;
use crate::state::{CurveStatus, GlobalConfig, TokenState, TradeEvent};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct BuyParams {
    /// SOL to spend (lamports), inclusive of fee.
    pub lamports_in: u64,
    /// Minimum tokens expected (slippage guard).
    pub min_tokens_out: u64,
}

#[derive(Accounts)]
pub struct Buy<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,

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
        mint::authority = token_state,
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

    /// Buyer's ATA for receiving tokens.
    #[account(
        init_if_needed,
        payer = buyer,
        associated_token::mint = mint,
        associated_token::authority = buyer,
        associated_token::token_program = token_program,
    )]
    pub buyer_token_account: InterfaceAccount<'info, TokenAccount>,

    /// Treasury for protocol fees.
    /// CHECK: validated via constraint
    #[account(
        mut,
        constraint = treasury.key() == global_config.treasury,
    )]
    pub treasury: SystemAccount<'info>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<Buy>, params: BuyParams) -> Result<()> {
    let token_state = &ctx.accounts.token_state;
    let cfg = &ctx.accounts.global_config;

    // Guard: curve must be active
    require!(
        token_state.status == CurveStatus::Curve,
        LaunchpadError::CurveFrozen
    );
    require!(params.lamports_in > 0, LaunchpadError::ZeroAmount);

    // ── Compute amounts ──────────────────────────────────────────────────
    let total_fee_bps =
        (cfg.protocol_fee_bps as u64) + (token_state.creator_fee_bps as u64);

    let (sol_after_fee, total_fee) =
        deduct_fee_from_input(params.lamports_in, total_fee_bps)?;

    let cp = &token_state.curve_params;
    let tokens_out = quote_buy(
        sol_after_fee,
        cp.virtual_sol_reserves,
        cp.virtual_token_reserves,
        token_state.real_sol_raised,
        token_state.real_tokens_sold,
    )?;

    // Slippage check
    require!(tokens_out >= params.min_tokens_out, LaunchpadError::SlippageExceeded);

    // Check we don't exceed curve token supply
    let new_tokens_sold = token_state
        .real_tokens_sold
        .checked_add(tokens_out)
        .ok_or(LaunchpadError::MathOverflow)?;
    require!(
        new_tokens_sold <= cp.total_curve_tokens,
        LaunchpadError::SlippageExceeded
    );

    let (protocol_fee, creator_fee_amount) =
        split_fees(total_fee, cfg.protocol_fee_bps, token_state.creator_fee_bps)?;

    // ── Transfer SOL to vault ────────────────────────────────────────────
    system_program::transfer(
        CpiContext::new(
            ctx.accounts.system_program.to_account_info(),
            system_program::Transfer {
                from: ctx.accounts.buyer.to_account_info(),
                to: ctx.accounts.sol_vault.to_account_info(),
            },
        ),
        sol_after_fee,
    )?;

    // ── Send protocol fee to treasury ────────────────────────────────────
    if protocol_fee > 0 {
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer {
                    from: ctx.accounts.buyer.to_account_info(),
                    to: ctx.accounts.treasury.to_account_info(),
                },
            ),
            protocol_fee,
        )?;
    }

    // ── Creator fee — send to first fee recipient (v1 simplification) ────
    // Full multi-recipient split is handled off-chain or in a separate CPI.
    // Here we just send to creator if no fee_recipients set.
    if creator_fee_amount > 0 {
        // In v1 creator fee goes to treasury too (to avoid needing extra accounts).
        // A separate claim instruction can distribute it later.
        // TODO: add dedicated creator fee vault per token.
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer {
                    from: ctx.accounts.buyer.to_account_info(),
                    to: ctx.accounts.treasury.to_account_info(),
                },
            ),
            creator_fee_amount,
        )?;
    }

    // ── Mint tokens to buyer ─────────────────────────────────────────────
    let mint_key = ctx.accounts.mint.key();
    let signer_seeds: &[&[&[u8]]] = &[&[
        TokenState::SEED,
        mint_key.as_ref(),
        &[ctx.accounts.token_state.bump],
    ]];

    token_2022::mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            token_2022::MintTo {
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.buyer_token_account.to_account_info(),
                authority: ctx.accounts.token_state.to_account_info(),
            },
            signer_seeds,
        ),
        tokens_out,
    )?;

    // ── Update state ─────────────────────────────────────────────────────
    let ts = &mut ctx.accounts.token_state;
    ts.real_sol_raised = ts
        .real_sol_raised
        .checked_add(sol_after_fee)
        .ok_or(LaunchpadError::MathOverflow)?;
    ts.real_tokens_sold = new_tokens_sold;

    let new_sol_raised = ts.real_sol_raised;
    let new_tokens_sold_final = ts.real_tokens_sold;

    emit!(TradeEvent {
        mint: ctx.accounts.mint.key(),
        user: ctx.accounts.buyer.key(),
        is_buy: true,
        sol_amount: params.lamports_in,
        token_amount: tokens_out,
        protocol_fee,
        creator_fee: creator_fee_amount,
        real_sol_raised: new_sol_raised,
        real_tokens_sold: new_tokens_sold_final,
        slot: Clock::get()?.slot,
        virtual_sol_reserves: cp.virtual_sol_reserves,
        virtual_token_reserves: cp.virtual_token_reserves,
    });

    msg!(
        "Buy: {} lamports -> {} tokens | fee={} | total_raised={}",
        params.lamports_in,
        tokens_out,
        total_fee,
        new_sol_raised,
    );

    Ok(())
}
