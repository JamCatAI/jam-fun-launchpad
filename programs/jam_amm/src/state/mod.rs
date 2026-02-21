use anchor_lang::prelude::*;

#[account]
#[derive(Debug)]
pub struct Pool {
    /// The token mint for this pool.
    pub mint: Pubkey,

    /// Current SOL reserve (lamports).
    pub sol_reserve: u64,

    /// Current token reserve (raw units).
    pub token_reserve: u64,

    /// Fee in basis points for LP + protocol (e.g. 30 = 0.3%).
    pub fee_bps: u16,

    /// Protocol share of fee in bps (of fee_bps).
    pub protocol_fee_share_bps: u16,

    /// Treasury wallet for protocol fees.
    pub treasury: Pubkey,

    /// Whether the pool has been seeded with initial liquidity.
    pub is_seeded: bool,

    /// Total volume traded (SOL side, lamports).
    pub total_volume_sol: u64,

    /// PDA bump.
    pub bump: u8,

    /// SOL vault bump.
    pub sol_vault_bump: u8,

    /// Token vault bump.
    pub token_vault_bump: u8,
}

impl Pool {
    pub const SEED: &'static [u8] = b"pool";
    pub const SOL_VAULT_SEED: &'static [u8] = b"pool_sol_vault";
    pub const TOKEN_VAULT_SEED: &'static [u8] = b"pool_token_vault";

    pub const LEN: usize = 8   // discriminator
        + 32  // mint
        + 8   // sol_reserve
        + 8   // token_reserve
        + 2   // fee_bps
        + 2   // protocol_fee_share_bps
        + 32  // treasury
        + 1   // is_seeded
        + 8   // total_volume_sol
        + 1   // bump
        + 1   // sol_vault_bump
        + 1   // token_vault_bump
        + 64; // padding
}

#[event]
pub struct SwapEvent {
    pub pool: Pubkey,
    pub mint: Pubkey,
    pub user: Pubkey,
    pub sol_in: u64,
    pub token_in: u64,
    pub sol_out: u64,
    pub token_out: u64,
    pub fee: u64,
    pub sol_reserve: u64,
    pub token_reserve: u64,
    pub slot: u64,
}

#[event]
pub struct PoolSeededEvent {
    pub pool: Pubkey,
    pub mint: Pubkey,
    pub sol_amount: u64,
    pub token_amount: u64,
    pub slot: u64,
}
