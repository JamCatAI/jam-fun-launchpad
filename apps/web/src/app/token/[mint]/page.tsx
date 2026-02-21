import { notFound } from "next/navigation";
import { getToken, getTrades, getCandles } from "@/lib/api";
import { TokenPageClient } from "./TokenPageClient";
import type { Metadata } from "next";
import { shortAddress } from "@/lib/format";

interface Params {
  params: Promise<{ mint: string }>;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { mint } = await params;
  try {
    const token = await getToken(mint);
    return {
      title: `${token.name} (${token.symbol}) — jam.fun`,
      description: `Trade ${token.symbol} on jam.fun bonding curve`,
    };
  } catch {
    return { title: "Token — jam.fun" };
  }
}

export default async function TokenPage({ params }: Params) {
  const { mint } = await params;

  let token, trades, candles;
  try {
    [token, trades, candles] = await Promise.all([
      getToken(mint),
      getTrades(mint, 50),
      getCandles(mint, "5m", 200),
    ]);
  } catch {
    notFound();
  }

  return (
    <TokenPageClient
      token={token}
      initialTrades={trades}
      initialCandles={candles}
    />
  );
}
