/**
 * Constant-product AMM math — mirrors the Rust jam_amm math.rs
 */

export interface AmmPoolState {
  solReserve: bigint;
  tokenReserve: bigint;
  feeBps: bigint;
  protocolFeeShareBps: bigint;
}

export interface AmmQuoteResult {
  amountOut: bigint;
  fee: bigint;
  protocolFee: bigint;
  priceImpactBps: bigint;
}

export function quoteAmmSolForToken(
  pool: AmmPoolState,
  amountIn: bigint
): AmmQuoteResult {
  return ammGetAmountOut(amountIn, pool.solReserve, pool.tokenReserve, pool);
}

export function quoteAmmTokenForSol(
  pool: AmmPoolState,
  amountIn: bigint
): AmmQuoteResult {
  return ammGetAmountOut(amountIn, pool.tokenReserve, pool.solReserve, pool);
}

function ammGetAmountOut(
  amountIn: bigint,
  reserveIn: bigint,
  reserveOut: bigint,
  pool: AmmPoolState
): AmmQuoteResult {
  if (amountIn <= 0n) throw new Error("amountIn must be > 0");
  if (reserveIn <= 0n || reserveOut <= 0n) throw new Error("Pool not seeded");

  const amountInWithFee = amountIn * (10_000n - pool.feeBps);
  const numerator = reserveOut * amountInWithFee;
  const denominator = reserveIn * 10_000n + amountInWithFee;
  const amountOut = numerator / denominator;

  if (amountOut <= 0n) throw new Error("Zero output — insufficient liquidity");

  const fee = (amountIn * pool.feeBps) / 10_000n;
  const protocolFee = (fee * pool.protocolFeeShareBps) / 10_000n;

  // Price impact: spot price before vs after
  const spotBefore = (reserveOut * 10_000n) / reserveIn;
  const spotAfter = ((reserveOut - amountOut) * 10_000n) / (reserveIn + amountIn);
  const priceImpactBps = spotBefore > 0n
    ? ((spotBefore - spotAfter) * 10_000n) / spotBefore
    : 0n;

  return { amountOut, fee, protocolFee, priceImpactBps };
}
