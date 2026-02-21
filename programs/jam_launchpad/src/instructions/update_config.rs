use anchor_lang::prelude::*;
use crate::state::GlobalConfig;
use crate::error::LaunchpadError;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct UpdateConfigParams {
    pub protocol_fee_bps: Option<u16>,
    pub creator_fee_bps_default: Option<u16>,
    pub graduation_threshold_lamports: Option<u64>,
    pub treasury: Option<Pubkey>,
    pub creation_deposit_lamports: Option<u64>,
    pub new_admin: Option<Pubkey>,
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [GlobalConfig::SEED],
        bump = global_config.bump,
        has_one = admin @ LaunchpadError::Unauthorized,
    )]
    pub global_config: Account<'info, GlobalConfig>,
}

pub fn handler(ctx: Context<UpdateConfig>, params: UpdateConfigParams) -> Result<()> {
    let cfg = &mut ctx.accounts.global_config;

    if let Some(v) = params.protocol_fee_bps { cfg.protocol_fee_bps = v; }
    if let Some(v) = params.creator_fee_bps_default { cfg.creator_fee_bps_default = v; }
    if let Some(v) = params.graduation_threshold_lamports { cfg.graduation_threshold_lamports = v; }
    if let Some(v) = params.treasury { cfg.treasury = v; }
    if let Some(v) = params.creation_deposit_lamports { cfg.creation_deposit_lamports = v; }
    if let Some(v) = params.new_admin { cfg.admin = v; }

    require!(
        (cfg.protocol_fee_bps as u32) + (cfg.creator_fee_bps_default as u32) < 10_000,
        LaunchpadError::InvalidFeeConfig
    );

    msg!("GlobalConfig updated");
    Ok(())
}
