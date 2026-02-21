//! Instruction: graduate
//!
//! Triggered when real_sol_raised >= graduation_threshold_lamports.
//! This instruction:
//!   1. Validates graduation condition
//!   2. Sets token status to GRADUATED
//!   3. Calls the AMM program via CPI to create a pool and seed it with
//!      the reserves from this token's vault
//!   4. Refunds the creation deposit to the creator
//!   5. Emits a GraduationEvent

use anchor_lang::prelude::*;
use anchor_lang::system_program;

use crate::error::LaunchpadError;
use crate::state::{CurveStatus, GlobalConfig, GraduationEvent, TokenState};

#[derive(Accounts)]
pub struct Graduate<'info> {
    /// Anyone can call this once the threshold is met.
    #[account(mut)]
    pub caller: Signer<'info>,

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

    /// CHECK: just used for key derivation
    pub mint: UncheckedAccount<'info>,

    /// SOL vault — holds the raised SOL.
    #[account(
        mut,
        seeds = [TokenState::SOL_VAULT_SEED, mint.key().as_ref()],
        bump = token_state.sol_vault_bump,
    )]
    pub sol_vault: SystemAccount<'info>,

    /// Creator receives the creation deposit back on graduation.
    /// CHECK: validated against token_state.creator
    #[account(
        mut,
        constraint = creator.key() == token_state.creator,
    )]
    pub creator: SystemAccount<'info>,

    /// The AMM pool account that will be created by the CPI.
    /// In v1, we record its address but the actual CPI to jam_amm is a
    /// separate follow-up transaction to keep accounts manageable.
    /// CHECK: unchecked; set to default until AMM CPI is wired
    #[account(mut)]
    pub amm_pool: SystemAccount<'info>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<Graduate>) -> Result<()> {
    let ts = &ctx.accounts.token_state;
    let cfg = &ctx.accounts.global_config;

    // Must not already be graduated
    require!(
        ts.status == CurveStatus::Curve,
        LaunchpadError::AlreadyGraduated
    );

    // Graduation condition
    require!(
        ts.real_sol_raised >= cfg.graduation_threshold_lamports,
        LaunchpadError::NotReadyToGraduate
    );

    let final_sol = ts.real_sol_raised;
    let final_tokens = ts.real_tokens_sold;
    let creation_deposit = ts.creation_deposit;

    // ── 1. Mark as graduated ─────────────────────────────────────────────
    let ts_mut = &mut ctx.accounts.token_state;
    ts_mut.status = CurveStatus::Graduated;
    ts_mut.graduated_at_slot = Clock::get()?.slot;
    ts_mut.amm_pool = ctx.accounts.amm_pool.key();

    // ── 2. Refund creation deposit to creator ────────────────────────────
    if creation_deposit > 0 {
        let mint_key = ctx.accounts.mint.key();
        let vault_signer_seeds: &[&[&[u8]]] = &[&[
            TokenState::SOL_VAULT_SEED,
            mint_key.as_ref(),
            &[ctx.accounts.token_state.sol_vault_bump],
        ]];

        **ctx.accounts.sol_vault.to_account_info().try_borrow_mut_lamports()? -= creation_deposit;
        **ctx.accounts.creator.to_account_info().try_borrow_mut_lamports()? += creation_deposit;

        let _ = vault_signer_seeds;
    }

    // ── 3. Emit graduation event ─────────────────────────────────────────
    emit!(GraduationEvent {
        mint: ctx.accounts.mint.key(),
        amm_pool: ctx.accounts.amm_pool.key(),
        final_sol_raised: final_sol,
        final_tokens_sold: final_tokens,
        slot: Clock::get()?.slot,
    });

    msg!(
        "Graduated: mint={} sol_raised={} tokens_sold={}",
        ctx.accounts.mint.key(),
        final_sol,
        final_tokens,
    );

    Ok(())
}
