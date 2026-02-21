use anchor_lang::prelude::*;
use crate::curve::CurveParams;

// ─────────────────────────────────────────────────────────────────────────────
// GlobalConfig  PDA seed: ["global_config"]
// ─────────────────────────────────────────────────────────────────────────────

#[account]
#[derive(Debug)]
pub struct GlobalConfig {
    /// Admin pubkey that can update config.
    pub admin: Pubkey,

    /// Protocol fee in basis points (e.g. 100 = 1%).
    pub protocol_fee_bps: u16,

    /// Default creator fee in basis points.
    pub creator_fee_bps_default: u16,

    /// SOL needed to graduate (lamports). Default: 85 SOL.
    pub graduation_threshold_lamports: u64,

    /// Treasury wallet that receives protocol fees.
    pub treasury: Pubkey,

    /// If true, allow Metaplex metadata as fallback for non-Token-2022 mints.
    pub allow_metaplex_fallback: bool,

    /// Optional anti-spam creation deposit (lamports). Refunded on graduation.
    pub creation_deposit_lamports: u64,

    /// Bump for this PDA.
    pub bump: u8,
}

impl GlobalConfig {
    pub const SEED: &'static [u8] = b"global_config";

    pub const LEN: usize = 8  // discriminator
        + 32  // admin
        + 2   // protocol_fee_bps
        + 2   // creator_fee_bps_default
        + 8   // graduation_threshold_lamports
        + 32  // treasury
        + 1   // allow_metaplex_fallback
        + 8   // creation_deposit_lamports
        + 1   // bump
        + 64; // padding
}

// ─────────────────────────────────────────────────────────────────────────────
// TokenState  PDA seed: ["token", mint]
// ─────────────────────────────────────────────────────────────────────────────

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum CurveStatus {
    /// Active bonding-curve market.
    Curve,
    /// Graduated — reserves moved to AMM.
    Graduated,
}

/// Creator fee recipient entry.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct FeeRecipient {
    pub wallet: Pubkey,
    /// Share of creator fee (in bps of creator_fee portion).
    pub share_bps: u16,
}

#[account]
#[derive(Debug)]
pub struct TokenState {
    /// The mint address for this token.
    pub mint: Pubkey,

    /// Creator wallet.
    pub creator: Pubkey,

    /// Bonding curve parameters.
    pub curve_params: CurveParams,

    /// Total SOL raised (lamports) into the curve vault.
    pub real_sol_raised: u64,

    /// Total tokens sold to buyers from the curve.
    pub real_tokens_sold: u64,

    /// Current market status.
    pub status: CurveStatus,

    /// Creator fee in bps (may differ from default if creator chose custom).
    pub creator_fee_bps: u16,

    /// Up to 3 creator fee recipient wallets.
    pub fee_recipients: [FeeRecipient; 3],
    pub fee_recipient_count: u8,

    /// Anti-spam deposit held by program. Returned when graduated.
    pub creation_deposit: u64,

    /// IPFS / Arweave metadata URI.
    pub metadata_uri: [u8; 200],
    pub metadata_uri_len: u16,

    /// Slot when token was created.
    pub created_at_slot: u64,

    /// Slot when token graduated (0 if not yet).
    pub graduated_at_slot: u64,

    /// AMM pool address (set at graduation).
    pub amm_pool: Pubkey,

    /// PDA bump.
    pub bump: u8,
    pub sol_vault_bump: u8,
}

impl TokenState {
    pub const SEED: &'static [u8] = b"token";
    pub const SOL_VAULT_SEED: &'static [u8] = b"sol_vault";

    pub const LEN: usize = 8    // discriminator
        + 32   // mint
        + 32   // creator
        + 32   // curve_params (3 * u64)
        + 8    // real_sol_raised
        + 8    // real_tokens_sold
        + 1    // status enum
        + 2    // creator_fee_bps
        + (3 * (32 + 2))  // fee_recipients array
        + 1    // fee_recipient_count
        + 8    // creation_deposit
        + 200  // metadata_uri bytes
        + 2    // metadata_uri_len
        + 8    // created_at_slot
        + 8    // graduated_at_slot
        + 32   // amm_pool
        + 1    // bump
        + 1    // sol_vault_bump
        + 128; // padding

    pub fn metadata_uri_str(&self) -> &str {
        let len = self.metadata_uri_len as usize;
        std::str::from_utf8(&self.metadata_uri[..len]).unwrap_or("")
    }

    pub fn set_metadata_uri(&mut self, uri: &str) {
        let bytes = uri.as_bytes();
        let len = bytes.len().min(200);
        self.metadata_uri[..len].copy_from_slice(&bytes[..len]);
        self.metadata_uri_len = len as u16;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Events
// ─────────────────────────────────────────────────────────────────────────────

#[event]
pub struct TokenCreatedEvent {
    pub mint: Pubkey,
    pub creator: Pubkey,
    pub metadata_uri: String,
    pub virtual_sol_reserves: u64,
    pub virtual_token_reserves: u64,
    pub slot: u64,
}

#[event]
pub struct TradeEvent {
    pub mint: Pubkey,
    pub user: Pubkey,
    pub is_buy: bool,
    pub sol_amount: u64,
    pub token_amount: u64,
    pub protocol_fee: u64,
    pub creator_fee: u64,
    pub real_sol_raised: u64,
    pub real_tokens_sold: u64,
    pub slot: u64,
    pub virtual_sol_reserves: u64,
    pub virtual_token_reserves: u64,
}

#[event]
pub struct GraduationEvent {
    pub mint: Pubkey,
    pub amm_pool: Pubkey,
    pub final_sol_raised: u64,
    pub final_tokens_sold: u64,
    pub slot: u64,
}
