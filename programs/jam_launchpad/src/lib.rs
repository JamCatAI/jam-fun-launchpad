use anchor_lang::prelude::*;

pub mod curve;
pub mod error;
pub mod instructions;
pub mod state;

use instructions::*;

declare_id!("JamLP11111111111111111111111111111111111111");

#[program]
pub mod jam_launchpad {
    use super::*;

    /// Initialize the global configuration (admin only, called once).
    pub fn initialize(ctx: Context<Initialize>, params: InitializeParams) -> Result<()> {
        instructions::initialize::handler(ctx, params)
    }

    /// Update global config parameters (admin only).
    pub fn update_config(ctx: Context<UpdateConfig>, params: UpdateConfigParams) -> Result<()> {
        instructions::update_config::handler(ctx, params)
    }

    /// Create a new token with bonding-curve market.
    pub fn create_token(ctx: Context<CreateToken>, params: CreateTokenParams) -> Result<()> {
        instructions::create_token::handler(ctx, params)
    }

    /// Buy tokens from the bonding curve.
    pub fn buy(ctx: Context<Buy>, params: BuyParams) -> Result<()> {
        instructions::buy::handler(ctx, params)
    }

    /// Sell tokens back to the bonding curve.
    pub fn sell(ctx: Context<Sell>, params: SellParams) -> Result<()> {
        instructions::sell::handler(ctx, params)
    }

    /// Trigger graduation: move reserves to AMM and freeze the curve.
    pub fn graduate(ctx: Context<Graduate>) -> Result<()> {
        instructions::graduate::handler(ctx)
    }
}
