use anchor_lang::prelude::*;
use crate::state::GlobalConfig;
use crate::error::LaunchpadError;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct InitializeParams {
    pub protocol_fee_bps: u16,
    pub creator_fee_bps_default: u16,
    /// SOL raised threshold to trigger graduation (lamports). Default 85 SOL.
    pub graduation_threshold_lamports: u64,
    pub treasury: Pubkey,
    pub allow_metaplex_fallback: bool,
    /// Anti-spam creation deposit in lamports (0 = disabled).
    pub creation_deposit_lamports: u64,
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        init,
        payer = admin,
        space = GlobalConfig::LEN,
        seeds = [GlobalConfig::SEED],
        bump,
    )]
    pub global_config: Account<'info, GlobalConfig>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<Initialize>, params: InitializeParams) -> Result<()> {
    require!(
        (params.protocol_fee_bps as u32) + (params.creator_fee_bps_default as u32) < 10_000,
        LaunchpadError::InvalidFeeConfig
    );

    let cfg = &mut ctx.accounts.global_config;
    cfg.admin = ctx.accounts.admin.key();
    cfg.protocol_fee_bps = params.protocol_fee_bps;
    cfg.creator_fee_bps_default = params.creator_fee_bps_default;
    cfg.graduation_threshold_lamports = params.graduation_threshold_lamports;
    cfg.treasury = params.treasury;
    cfg.allow_metaplex_fallback = params.allow_metaplex_fallback;
    cfg.creation_deposit_lamports = params.creation_deposit_lamports;
    cfg.bump = ctx.bumps.global_config;

    msg!("jam.fun launchpad initialized. admin={}", cfg.admin);
    Ok(())
}
