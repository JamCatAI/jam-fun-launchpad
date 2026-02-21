/**
 * Candle builder — upserts OHLCV candle data from trade events.
 *
 * Price = lamports per token (scaled by 1e9 to preserve precision).
 * Stored in Candle.open/high/low/close as BigInt.
 */

import { prisma } from "../lib/prisma.js";

const TIMEFRAMES = {
  "1m": 60,
  "5m": 300,
  "1h": 3600,
} as const;

type Timeframe = keyof typeof TIMEFRAMES;

/**
 * Compute price in lamports-per-token × 1e9 from a trade.
 * price = sol_amount / token_amount * 1e9 (as BigInt)
 */
function computePrice(solAmountLamports: bigint, tokenAmountRaw: bigint): bigint {
  if (tokenAmountRaw === 0n) return 0n;
  // scale: lamports * 1e9 / token_raw = (lamports / token) scaled by 1e9
  // This gives a BigInt price with 9 decimal places of precision
  return (solAmountLamports * 1_000_000_000n) / tokenAmountRaw;
}

/**
 * Update candles for all configured timeframes for a given trade.
 */
export async function updateCandles(trade: {
  mint: string;
  blockTime: bigint;
  solAmount: bigint;
  tokenAmount: bigint;
  isBuy: boolean;
}): Promise<void> {
  const price = computePrice(trade.solAmount, trade.tokenAmount);
  if (price === 0n) return;

  for (const [tf, intervalSecs] of Object.entries(TIMEFRAMES) as [Timeframe, number][]) {
    const openTime = (trade.blockTime / BigInt(intervalSecs)) * BigInt(intervalSecs);

    try {
      await prisma.$executeRaw`
        INSERT INTO "Candle" (id, mint, timeframe, "openTime", open, high, low, close, volume, count)
        VALUES (
          gen_random_uuid(),
          ${trade.mint},
          ${tf},
          ${openTime},
          ${price},
          ${price},
          ${price},
          ${price},
          ${trade.solAmount},
          1
        )
        ON CONFLICT (mint, timeframe, "openTime") DO UPDATE SET
          high    = GREATEST("Candle".high,   ${price}),
          low     = LEAST("Candle".low,        ${price}),
          close   = ${price},
          volume  = "Candle".volume + ${trade.solAmount},
          count   = "Candle".count + 1
      `;
    } catch (err) {
      console.error(`[Candles] Failed to update ${tf} candle for ${trade.mint}:`, err);
    }
  }
}
