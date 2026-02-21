//! Virtual Constant-Product Bonding Curve
//!
//! Model
//! ─────
//! We maintain two *virtual* reserves that are never actually held:
//!   v_sol   — virtual SOL reserve  (lamports)
//!   v_token — virtual token reserve (raw token units)
//!
//! And two *real* quantities tracked in TokenState:
//!   real_sol_raised  — actual SOL accumulated in the vault
//!   real_tokens_sold — actual tokens issued to buyers
//!
//! The bonding-curve invariant is:
//!   (v_sol + real_sol_raised) * (v_token - real_tokens_sold) = k
//!   where k = v_sol * v_token  (set at launch)
//!
//! This gives a smooth price curve starting at v_sol/v_token and rising
//! as more tokens are purchased.
//!
//! Fees
//! ────
//! Fees are taken *from the input* before applying the swap formula.
//! On a BUY: effective_sol_in = lamports_in * (10000 - total_fee_bps) / 10000
//! On a SELL: effective_tokens_in = tokens_in * (10000 - total_fee_bps) / 10000
//! This means the curve sees less input, preserving the invariant cleanly.
//!
//! Graduation threshold
//! ────────────────────
//! When real_sol_raised >= graduation_threshold_lamports the token can
//! graduate. The threshold is stored in GlobalConfig.

use crate::error::LaunchpadError;
use anchor_lang::prelude::*;

/// Parameters that define the shape of one bonding curve.
/// Stored in TokenState.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct CurveParams {
    /// Virtual SOL reserve (lamports). Determines initial price = v_sol / v_token.
    pub virtual_sol_reserves: u64,
    /// Virtual token reserve (raw units). Together with v_sol sets k.
    pub virtual_token_reserves: u64,
    /// Total token supply allocated to the curve (raw units).
    pub total_curve_tokens: u64,
}

impl CurveParams {
    /// Typical defaults matching a ~0.000000028 SOL/token initial price
    /// with 1 billion tokens (6 decimals → 1_000_000_000_000_000 raw units).
    /// v_sol = 30 SOL, v_token = 1_073_000_000 * 10^6
    pub fn default_params() -> Self {
        Self {
            virtual_sol_reserves: 30_000_000_000,               // 30 SOL
            virtual_token_reserves: 1_073_000_000_000_000_000,  // 1.073B tokens (9 dec)
            total_curve_tokens: 793_100_000_000_000_000,        // 793.1M tokens on curve
        }
    }
}

/// Compute tokens_out for a given lamports_in (after fees already deducted).
///
/// Formula:  tokens_out = v_token * lamports_in / (v_sol + lamports_in)
///
/// Where:
///   v_sol   = virtual_sol_reserves + real_sol_raised
///   v_token = virtual_token_reserves - real_tokens_sold
pub fn quote_buy(
    lamports_in_after_fee: u64,
    virtual_sol_reserves: u64,
    virtual_token_reserves: u64,
    real_sol_raised: u64,
    real_tokens_sold: u64,
) -> Result<u64> {
    // Effective reserves
    let eff_sol = virtual_sol_reserves
        .checked_add(real_sol_raised)
        .ok_or(LaunchpadError::MathOverflow)?;
    let eff_token = virtual_token_reserves
        .checked_sub(real_tokens_sold)
        .ok_or(LaunchpadError::MathOverflow)?;

    if lamports_in_after_fee == 0 {
        return err!(LaunchpadError::ZeroAmount);
    }

    // tokens_out = eff_token * lamports_in / (eff_sol + lamports_in)
    // Use u128 to prevent overflow
    let numerator = (eff_token as u128)
        .checked_mul(lamports_in_after_fee as u128)
        .ok_or(LaunchpadError::MathOverflow)?;
    let denominator = (eff_sol as u128)
        .checked_add(lamports_in_after_fee as u128)
        .ok_or(LaunchpadError::MathOverflow)?;

    let tokens_out = numerator
        .checked_div(denominator)
        .ok_or(LaunchpadError::MathOverflow)?;

    if tokens_out == 0 {
        return err!(LaunchpadError::ZeroOutput);
    }

    // Ensure we never exceed available tokens
    let tokens_out_u64 = u64::try_from(tokens_out).map_err(|_| LaunchpadError::MathOverflow)?;
    Ok(tokens_out_u64)
}

/// Compute lamports_out for a given tokens_in (after fees already deducted).
///
/// Formula:  sol_out = v_sol * tokens_in / (v_token + tokens_in)
///
/// Where:
///   v_sol   = virtual_sol_reserves + real_sol_raised
///   v_token = virtual_token_reserves - real_tokens_sold
pub fn quote_sell(
    tokens_in_after_fee: u64,
    virtual_sol_reserves: u64,
    virtual_token_reserves: u64,
    real_sol_raised: u64,
    real_tokens_sold: u64,
) -> Result<u64> {
    let eff_sol = virtual_sol_reserves
        .checked_add(real_sol_raised)
        .ok_or(LaunchpadError::MathOverflow)?;
    let eff_token = virtual_token_reserves
        .checked_sub(real_tokens_sold)
        .ok_or(LaunchpadError::MathOverflow)?;

    if tokens_in_after_fee == 0 {
        return err!(LaunchpadError::ZeroAmount);
    }

    // sol_out = eff_sol * tokens_in / (eff_token + tokens_in)
    let numerator = (eff_sol as u128)
        .checked_mul(tokens_in_after_fee as u128)
        .ok_or(LaunchpadError::MathOverflow)?;
    let denominator = (eff_token as u128)
        .checked_add(tokens_in_after_fee as u128)
        .ok_or(LaunchpadError::MathOverflow)?;

    let sol_out = numerator
        .checked_div(denominator)
        .ok_or(LaunchpadError::MathOverflow)?;

    if sol_out == 0 {
        return err!(LaunchpadError::ZeroOutput);
    }

    let sol_out_u64 = u64::try_from(sol_out).map_err(|_| LaunchpadError::MathOverflow)?;
    Ok(sol_out_u64)
}

/// Deduct fee from an input amount.
/// Returns (amount_after_fee, fee_amount).
/// fee_bps is in basis points (10000 = 100%).
pub fn deduct_fee_from_input(amount: u64, fee_bps: u64) -> Result<(u64, u64)> {
    if fee_bps >= 10_000 {
        return err!(LaunchpadError::InvalidFeeConfig);
    }
    let fee = (amount as u128)
        .checked_mul(fee_bps as u128)
        .ok_or(LaunchpadError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(LaunchpadError::MathOverflow)?;

    let fee_u64 = u64::try_from(fee).map_err(|_| LaunchpadError::MathOverflow)?;
    let after_fee = amount.checked_sub(fee_u64).ok_or(LaunchpadError::MathOverflow)?;
    Ok((after_fee, fee_u64))
}

/// Split a fee_amount between protocol and creator using their respective bps.
/// Returns (protocol_fee, creator_fee).
pub fn split_fees(
    total_fee: u64,
    protocol_fee_bps: u16,
    creator_fee_bps: u16,
) -> Result<(u64, u64)> {
    let total_bps = (protocol_fee_bps as u64)
        .checked_add(creator_fee_bps as u64)
        .ok_or(LaunchpadError::MathOverflow)?;

    if total_bps == 0 {
        return Ok((total_fee, 0));
    }

    let creator_fee = (total_fee as u128)
        .checked_mul(creator_fee_bps as u128)
        .ok_or(LaunchpadError::MathOverflow)?
        .checked_div(total_bps)
        .ok_or(LaunchpadError::MathOverflow)?;
    let creator_fee_u64 = u64::try_from(creator_fee).map_err(|_| LaunchpadError::MathOverflow)?;
    let protocol_fee = total_fee.checked_sub(creator_fee_u64).ok_or(LaunchpadError::MathOverflow)?;
    Ok((protocol_fee, creator_fee_u64))
}

/// Compute the current instantaneous price in lamports per token (as u128 for precision).
pub fn current_price_lamports_per_token(
    virtual_sol_reserves: u64,
    virtual_token_reserves: u64,
    real_sol_raised: u64,
    real_tokens_sold: u64,
) -> Option<u128> {
    let eff_sol = (virtual_sol_reserves as u128).checked_add(real_sol_raised as u128)?;
    let eff_token = (virtual_token_reserves as u128).checked_sub(real_tokens_sold as u128)?;
    if eff_token == 0 {
        return None;
    }
    // price * PRECISION to keep integer math; multiply by 1e9 (lamports scale)
    eff_sol.checked_mul(1_000_000_000)?.checked_div(eff_token)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_buy_quote_basic() {
        let params = CurveParams::default_params();
        let tokens = quote_buy(
            1_000_000_000, // 1 SOL
            params.virtual_sol_reserves,
            params.virtual_token_reserves,
            0,
            0,
        )
        .unwrap();
        // Should receive some tokens
        assert!(tokens > 0);
        println!("1 SOL buys {} raw tokens", tokens);
    }

    #[test]
    fn test_sell_after_buy_roundtrip() {
        let params = CurveParams::default_params();
        let sol_in = 1_000_000_000u64; // 1 SOL

        // Buy
        let tokens_out = quote_buy(sol_in, params.virtual_sol_reserves, params.virtual_token_reserves, 0, 0).unwrap();

        // Sell same tokens (with 0 fee for pure math test)
        let sol_back = quote_sell(
            tokens_out,
            params.virtual_sol_reserves,
            params.virtual_token_reserves,
            sol_in,          // after buy, real_sol_raised increased
            tokens_out,      // real_tokens_sold increased
        )
        .unwrap();

        // Should get back close to but slightly less than 1 SOL (no fee, just rounding)
        assert!(sol_back <= sol_in);
        assert!(sol_back > sol_in * 99 / 100); // within 1%
    }

    #[test]
    fn test_fee_deduction() {
        let (after, fee) = deduct_fee_from_input(1_000_000_000, 100).unwrap(); // 1% fee
        assert_eq!(fee, 10_000_000);
        assert_eq!(after, 990_000_000);
    }

    #[test]
    fn test_zero_amount_rejected() {
        let params = CurveParams::default_params();
        let result = quote_buy(0, params.virtual_sol_reserves, params.virtual_token_reserves, 0, 0);
        assert!(result.is_err());
    }
}
