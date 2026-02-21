/** Format lamports as SOL with 4 decimal places. */
export function lamportsToSol(lamports: bigint | string | number): string {
  const n = BigInt(lamports.toString());
  const sol = Number(n) / 1e9;
  if (sol >= 1000) return `${(sol / 1000).toFixed(2)}k`;
  if (sol >= 1) return sol.toFixed(4);
  if (sol >= 0.001) return sol.toFixed(6);
  return sol.toExponential(3);
}

/** Format token amount with decimals. */
export function formatTokens(
  raw: bigint | string | number,
  decimals = 6
): string {
  const n = BigInt(raw.toString());
  const divisor = BigInt(10 ** decimals);
  const whole = n / divisor;
  const frac = n % divisor;
  if (whole >= 1_000_000n) return `${(Number(whole) / 1_000_000).toFixed(2)}M`;
  if (whole >= 1_000n) return `${(Number(whole) / 1_000).toFixed(2)}K`;
  return `${whole}.${frac.toString().padStart(decimals, "0").slice(0, 2)}`;
}

/** Format a price (lamports per token, scaled by 1e9) as SOL/token. */
export function formatPriceScaled(priceScaled: bigint | string): string {
  const n = BigInt(priceScaled.toString());
  // price = n / 1e9 lamports per token = n / 1e18 SOL per token
  const sol = Number(n) / 1e18;
  if (sol < 1e-9) return sol.toExponential(2);
  return sol.toFixed(9).replace(/\.?0+$/, "");
}

/** Shorten a pubkey for display. */
export function shortAddress(addr: string, chars = 4): string {
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}

/** Format a Unix timestamp as a relative time string. */
export function relativeTime(ts: string | number | Date): string {
  const now = Date.now();
  const t = new Date(ts).getTime();
  const diff = (now - t) / 1000;
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

/** Format a percentage. */
export function formatPct(pct: number): string {
  return `${pct.toFixed(1)}%`;
}

/** Market cap estimate in SOL. */
export function estimateMarketCapSol(
  realSolRaised: bigint | string,
  virtualSolReserves = 30_000_000_000n,
  virtualTokenReserves = 1_073_000_000_000_000_000n,
  realTokensSold: bigint | string = 0n,
  totalSupplyRaw = 1_000_000_000_000_000_000n // 1B with 9 dec
): string {
  const rsr = BigInt(realSolRaised.toString());
  const rts = BigInt(realTokensSold.toString());
  const effSol = virtualSolReserves + rsr;
  const effToken = virtualTokenReserves - rts;
  if (effToken === 0n) return "∞";
  // price per token (lamports) = effSol / effToken
  // marketcap (lamports) = price * totalSupply = effSol * totalSupply / effToken
  const mcLamports = (effSol * totalSupplyRaw) / effToken;
  return lamportsToSol(mcLamports) + " SOL";
}
