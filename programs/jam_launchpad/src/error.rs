use anchor_lang::prelude::*;

#[error_code]
pub enum LaunchpadError {
    #[msg("Math overflow")]
    MathOverflow,

    #[msg("Slippage tolerance exceeded")]
    SlippageExceeded,

    #[msg("Token has already graduated to AMM")]
    AlreadyGraduated,

    #[msg("Token is not yet ready to graduate")]
    NotReadyToGraduate,

    #[msg("Insufficient SOL in vault for this sell")]
    InsufficientVaultBalance,

    #[msg("Zero amount not allowed")]
    ZeroAmount,

    #[msg("Curve is frozen — token has graduated")]
    CurveFrozen,

    #[msg("Invalid fee configuration (total fees must be < 10000 bps)")]
    InvalidFeeConfig,

    #[msg("Creator fee wallet count exceeds maximum")]
    TooManyCreatorFeeWallets,

    #[msg("Invalid mint authority — must be program PDA")]
    InvalidMintAuthority,

    #[msg("Unauthorized: caller is not the admin")]
    Unauthorized,

    #[msg("Token creation deposit required")]
    DepositRequired,

    #[msg("Invalid token program — only SPL Token or Token-2022 allowed")]
    InvalidTokenProgram,

    #[msg("Virtual reserve invariant violated")]
    InvariantViolated,

    #[msg("Output amount would be zero")]
    ZeroOutput,
}
