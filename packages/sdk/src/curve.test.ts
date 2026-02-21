import { describe, it, expect } from "vitest";
import {
  quoteBuy,
  quoteSell,
  currentPriceScaled,
  graduationProgress,
  DEFAULT_CURVE_PARAMS,
  type CurveState,
} from "./curve.js";

const freshCurve = (): CurveState => ({
  ...DEFAULT_CURVE_PARAMS,
  realSolRaised: 0n,
  realTokensSold: 0n,
});

describe("Bonding Curve Math", () => {
  it("buy quote returns tokens > 0 for valid SOL input", () => {
    const cs = freshCurve();
    const result = quoteBuy(cs, 1_000_000_000n, 100n, 100n); // 1 SOL, 1%+1% fee
    expect(result.amountOut).toBeGreaterThan(0n);
    expect(result.feeAmount).toBeGreaterThan(0n);
    expect(result.protocolFee + result.creatorFee).toBeLessThanOrEqual(result.feeAmount + 1n);
  });

  it("buy with no fee returns more tokens than with fee", () => {
    const cs = freshCurve();
    const noFee = quoteBuy(cs, 1_000_000_000n, 0n, 0n);
    const withFee = quoteBuy(cs, 1_000_000_000n, 100n, 100n);
    expect(noFee.amountOut).toBeGreaterThan(withFee.amountOut);
  });

  it("sell quote returns SOL > 0 after a buy", () => {
    const cs = freshCurve();
    const buyResult = quoteBuy(cs, 1_000_000_000n, 0n, 0n);
    const csAfterBuy: CurveState = {
      ...cs,
      realSolRaised: 1_000_000_000n,
      realTokensSold: buyResult.amountOut,
    };
    const sellResult = quoteSell(csAfterBuy, buyResult.amountOut, 0n, 0n);
    expect(sellResult.amountOut).toBeGreaterThan(0n);
    // Should get back close to 1 SOL (rounding only)
    expect(sellResult.amountOut).toBeLessThanOrEqual(1_000_000_000n);
    expect(sellResult.amountOut).toBeGreaterThan(990_000_000n);
  });

  it("price increases after buys", () => {
    const cs = freshCurve();
    const priceBefore = currentPriceScaled(cs);

    const buy1 = quoteBuy(cs, 10_000_000_000n, 0n, 0n); // 10 SOL
    const csAfter: CurveState = {
      ...cs,
      realSolRaised: 10_000_000_000n,
      realTokensSold: buy1.amountOut,
    };
    const priceAfter = currentPriceScaled(csAfter);
    expect(priceAfter).toBeGreaterThan(priceBefore);
  });

  it("graduation progress 0% at start, 100% at threshold", () => {
    const cs = freshCurve();
    const threshold = 85_000_000_000n; // 85 SOL
    expect(graduationProgress(cs, threshold)).toBe(0);

    const full: CurveState = { ...cs, realSolRaised: threshold };
    expect(graduationProgress(full, threshold)).toBe(100);
  });

  it("throws on zero input", () => {
    const cs = freshCurve();
    expect(() => quoteBuy(cs, 0n, 100n, 100n)).toThrow();
    expect(() => quoteSell(cs, 0n, 100n, 100n)).toThrow();
  });

  it("fee split adds up correctly", () => {
    const cs = freshCurve();
    const result = quoteBuy(cs, 1_000_000_000n, 100n, 100n); // equal protocol/creator
    // Each should be roughly half of feeAmount (±1 due to integer division)
    expect(Math.abs(Number(result.protocolFee - result.creatorFee))).toBeLessThanOrEqual(1);
  });
});
