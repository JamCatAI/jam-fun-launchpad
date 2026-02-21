/**
 * Virtual Constant-Product Bonding Curve — TypeScript mirror of the Rust math.
 * All arithmetic uses BigInt to match the on-chain integer behavior exactly.
 */

export interface CurveState {
  virtualSolReserves: bigint;
  virtualTokenReserves: bigint;
  realSolRaised: bigint;
  realTokensSold: bigint;
  totalCurveTokens: bigint;
}

export interface QuoteResult {
  /** Amount the user receives (tokens on buy, lamports on sell). */
  amountOut: bigint;
  /** Total fee charged from input. */
  feeAmount: bigint;
  /** Protocol portion of feeAmount. */
  protocolFee: bigint;
  /** Creator portion of feeAmount. */
  creatorFee: bigint;
  /** New price after this trade (lamports per token, scaled by 1e9). */
  priceAfterScaled: bigint;
}

export class InsufficientLiquidityError extends Error {
  constructor() {
    super("Insufficient liquidity or zero output");
  }
}
export class SlippageError extends Error {
  constructor(got: bigint, wanted: bigint) {
    super(`Slippage exceeded: got ${got}, wanted at least ${wanted}`);
  }
}

// ─── Internal helpers ────────────────────────────────────────────────────────

function effectiveReserves(cs: CurveState): { effSol: bigint; effToken: bigint } {
  const effSol = cs.virtualSolReserves + cs.realSolRaised;
  const effToken = cs.virtualTokenReserves - cs.realTokensSold;
  return { effSol, effToken };
}

function deductFeeFromInput(
  amount: bigint,
  feeBps: bigint
): { afterFee: bigint; fee: bigint } {
  const fee = (amount * feeBps) / 10_000n;
  return { afterFee: amount - fee, fee };
}

function splitFees(
  totalFee: bigint,
  protocolBps: bigint,
  creatorBps: bigint
): { protocolFee: bigint; creatorFee: bigint } {
  const total = protocolBps + creatorBps;
  if (total === 0n) return { protocolFee: totalFee, creatorFee: 0n };
  const creatorFee = (totalFee * creatorBps) / total;
  return { protocolFee: totalFee - creatorFee, creatorFee };
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Quote a buy: how many tokens out for lamportsIn (inclusive of fee).
 */
export function quoteBuy(
  cs: CurveState,
  lamportsIn: bigint,
  protocolFeeBps: bigint,
  creatorFeeBps: bigint
): QuoteResult {
  if (lamportsIn <= 0n) throw new Error("lamportsIn must be > 0");

  const totalFeeBps = protocolFeeBps + creatorFeeBps;
  const { afterFee, fee } = deductFeeFromInput(lamportsIn, totalFeeBps);
  const { effSol, effToken } = effectiveReserves(cs);

  // tokens_out = effToken * afterFee / (effSol + afterFee)
  const numerator = effToken * afterFee;
  const denominator = effSol + afterFee;
  const tokensOut = numerator / denominator;

  if (tokensOut <= 0n) throw new InsufficientLiquidityError();

  const { protocolFee, creatorFee } = splitFees(fee, protocolFeeBps, creatorFeeBps);

  // Price after = (effSol + afterFee) / (effToken - tokensOut) * 1e9
  const newEffSol = effSol + afterFee;
  const newEffToken = effToken - tokensOut;
  const priceAfterScaled =
    newEffToken > 0n ? (newEffSol * 1_000_000_000n) / newEffToken : 0n;

  return { amountOut: tokensOut, feeAmount: fee, protocolFee, creatorFee, priceAfterScaled };
}

/**
 * Quote a sell: how many lamports out for tokensIn (inclusive of fee).
 */
export function quoteSell(
  cs: CurveState,
  tokensIn: bigint,
  protocolFeeBps: bigint,
  creatorFeeBps: bigint
): QuoteResult {
  if (tokensIn <= 0n) throw new Error("tokensIn must be > 0");

  const totalFeeBps = protocolFeeBps + creatorFeeBps;
  const { afterFee, fee: tokenFee } = deductFeeFromInput(tokensIn, totalFeeBps);
  const { effSol, effToken } = effectiveReserves(cs);

  // sol_out = effSol * afterFee / (effToken + afterFee)
  const numerator = effSol * afterFee;
  const denominator = effToken + afterFee;
  const solOut = numerator / denominator;

  if (solOut <= 0n) throw new InsufficientLiquidityError();

  // SOL fee on output for split
  const solFeeBps = totalFeeBps;
  const solFeeTotal = (solOut * solFeeBps) / (10_000n - solFeeBps);
  const { protocolFee, creatorFee } = splitFees(solFeeTotal, protocolFeeBps, creatorFeeBps);

  const newEffToken = effToken + afterFee;
  const newEffSol = effSol - solOut;
  const priceAfterScaled =
    newEffToken > 0n ? (newEffSol * 1_000_000_000n) / newEffToken : 0n;

  return {
    amountOut: solOut,
    feeAmount: tokenFee,
    protocolFee,
    creatorFee,
    priceAfterScaled,
  };
}

/**
 * Current instantaneous price in lamports per token (scaled by 1e9).
 */
export function currentPriceScaled(cs: CurveState): bigint {
  const { effSol, effToken } = effectiveReserves(cs);
  if (effToken === 0n) return 0n;
  return (effSol * 1_000_000_000n) / effToken;
}

/**
 * Market cap estimate = current_price * total_supply (raw units).
 * Returns lamports.
 */
export function estimatedMarketCapLamports(
  cs: CurveState,
  totalSupplyRaw: bigint
): bigint {
  const priceScaled = currentPriceScaled(cs);
  return (priceScaled * totalSupplyRaw) / 1_000_000_000n;
}

/**
 * Graduation progress as a percentage (0–100).
 * thresholdLamports: graduation_threshold from GlobalConfig.
 */
export function graduationProgress(
  cs: CurveState,
  thresholdLamports: bigint
): number {
  if (thresholdLamports === 0n) return 100;
  const pct = (cs.realSolRaised * 100n) / thresholdLamports;
  return Math.min(100, Number(pct));
}

/** Default curve params matching the Rust program. */
export const DEFAULT_CURVE_PARAMS: Omit<CurveState, "realSolRaised" | "realTokensSold"> = {
  virtualSolReserves: 30_000_000_000n,              // 30 SOL
  virtualTokenReserves: 1_073_000_000_000_000_000n, // 1.073B tokens (9 dec)
  totalCurveTokens: 793_100_000_000_000_000n,       // 793.1M on curve
};
