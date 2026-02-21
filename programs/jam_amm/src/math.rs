//! Constant-product AMM math: x * y = k
//!
//! Fees are taken from the input amount.
//! amount_in_with_fee = amount_in * (10000 - fee_bps)
//! amount_out = (reserve_out * amount_in_with_fee) / (reserve_in * 10000 + amount_in_with_fee)

use crate::error::AmmError;
use anchor_lang::prelude::*;

/// Compute output amount for a swap.
pub fn get_amount_out(
    amount_in: u64,
    reserve_in: u64,
    reserve_out: u64,
    fee_bps: u16,
) -> Result<u64> {
    require!(amount_in > 0, AmmError::ZeroAmount);
    require!(reserve_in > 0 && reserve_out > 0, AmmError::NotSeeded);

    let fee_bps = fee_bps as u128;
    let amount_in = amount_in as u128;
    let reserve_in = reserve_in as u128;
    let reserve_out = reserve_out as u128;

    let amount_in_with_fee = amount_in
        .checked_mul(10_000 - fee_bps)
        .ok_or(AmmError::MathOverflow)?;

    let numerator = reserve_out
        .checked_mul(amount_in_with_fee)
        .ok_or(AmmError::MathOverflow)?;

    let denominator = reserve_in
        .checked_mul(10_000)
        .ok_or(AmmError::MathOverflow)?
        .checked_add(amount_in_with_fee)
        .ok_or(AmmError::MathOverflow)?;

    let amount_out = numerator
        .checked_div(denominator)
        .ok_or(AmmError::MathOverflow)?;

    require!(amount_out > 0, AmmError::ZeroOutput);
    u64::try_from(amount_out).map_err(|_| error!(AmmError::MathOverflow))
}

/// Verify k did not decrease: new_in * new_out >= old_in * old_out
pub fn check_invariant(
    old_in: u64,
    old_out: u64,
    new_in: u64,
    new_out: u64,
) -> Result<()> {
    let old_k = (old_in as u128)
        .checked_mul(old_out as u128)
        .ok_or(AmmError::MathOverflow)?;
    let new_k = (new_in as u128)
        .checked_mul(new_out as u128)
        .ok_or(AmmError::MathOverflow)?;
    require!(new_k >= old_k, AmmError::InvariantViolated);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_get_amount_out() {
        // 100 SOL reserve, 1M token reserve, 1% fee, buy 1 SOL
        let out = get_amount_out(
            1_000_000_000,
            100_000_000_000,
            1_000_000_000_000,
            100,
        )
        .unwrap();
        assert!(out > 0);
        // Should be ~9900 tokens (approx 1%)
        println!("AMM out: {}", out);
    }

    #[test]
    fn test_invariant_holds() {
        let amount_in = 1_000_000_000u64;
        let reserve_in = 100_000_000_000u64;
        let reserve_out = 1_000_000_000_000u64;
        let fee_bps = 30u16;

        let amount_out = get_amount_out(amount_in, reserve_in, reserve_out, fee_bps).unwrap();
        let new_in = reserve_in + amount_in;
        let new_out = reserve_out - amount_out;

        check_invariant(reserve_in, reserve_out, new_in, new_out).unwrap();
    }
}
