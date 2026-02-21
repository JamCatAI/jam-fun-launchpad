use anchor_lang::prelude::*;

#[error_code]
pub enum AmmError {
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Slippage tolerance exceeded")]
    SlippageExceeded,
    #[msg("Pool already seeded")]
    AlreadySeeded,
    #[msg("Pool not seeded — cannot trade yet")]
    NotSeeded,
    #[msg("Zero amount not allowed")]
    ZeroAmount,
    #[msg("Zero output — insufficient liquidity")]
    ZeroOutput,
    #[msg("Invalid fee configuration")]
    InvalidFeeConfig,
    #[msg("Invariant k decreased after swap")]
    InvariantViolated,
}
