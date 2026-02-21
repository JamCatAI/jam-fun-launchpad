use anchor_lang::prelude::*;

pub mod error;
pub mod instructions;
pub mod math;
pub mod state;

use instructions::*;

declare_id!("JamAMM1111111111111111111111111111111111111");

#[program]
pub mod jam_amm {
    use super::*;

    /// Create an AMM pool for a graduated token.
    /// In v1 only the launchpad program (via CPI) or admin can create pools.
    pub fn create_pool(ctx: Context<CreatePool>, params: CreatePoolParams) -> Result<()> {
        instructions::create_pool::handler(ctx, params)
    }

    /// Seed the pool with initial liquidity from the launchpad vaults.
    pub fn seed_pool(ctx: Context<SeedPool>, params: SeedPoolParams) -> Result<()> {
        instructions::seed_pool::handler(ctx, params)
    }

    /// Swap exact SOL in for tokens out.
    pub fn swap_sol_for_token(
        ctx: Context<Swap>,
        params: SwapParams,
    ) -> Result<()> {
        instructions::swap::handler_sol_for_token(ctx, params)
    }

    /// Swap exact tokens in for SOL out.
    pub fn swap_token_for_sol(
        ctx: Context<Swap>,
        params: SwapParams,
    ) -> Result<()> {
        instructions::swap::handler_token_for_sol(ctx, params)
    }
}
