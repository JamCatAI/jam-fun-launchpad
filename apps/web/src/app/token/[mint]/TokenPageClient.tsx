"use client";

import { useState } from "react";
import Link from "next/link";
import type { TokenListItem, TradeRecord, CandleRecord } from "@/lib/api";
import { TradingPanel } from "@/components/trading/TradingPanel";
import { TradesTable } from "@/components/trading/TradesTable";
import { PriceChart } from "@/components/trading/PriceChart";
import { useTokenTrades } from "@/hooks/useTokenTrades";
import {
  lamportsToSol,
  shortAddress,
  estimateMarketCapSol,
  formatTokens,
} from "@/lib/format";
import { graduationProgress } from "@jam-fun/sdk";

const GRADUATION_THRESHOLD = 85_000_000_000n;
const IPFS_GATEWAY =
  typeof window !== "undefined"
    ? (process.env.NEXT_PUBLIC_IPFS_GATEWAY ?? "https://ipfs.io/ipfs/")
    : "https://ipfs.io/ipfs/";

function resolveUri(uri?: string): string {
  if (!uri) return "/placeholder-token.svg";
  if (uri.startsWith("ipfs://")) return uri.replace("ipfs://", IPFS_GATEWAY);
  return uri;
}

interface Props {
  token: TokenListItem;
  initialTrades: TradeRecord[];
  initialCandles: CandleRecord[];
}

type ChartTf = "1m" | "5m" | "1h";

export function TokenPageClient({ token, initialTrades, initialCandles }: Props) {
  const liveTradesFromWs = useTokenTrades(token.mint);
  const trades = liveTradesFromWs.length > 0 ? liveTradesFromWs : initialTrades;

  const [tf, setTf] = useState<ChartTf>("5m");

  const curveState = {
    virtualSolReserves: 30_000_000_000n,
    virtualTokenReserves: 1_073_000_000_000_000_000n,
    totalCurveTokens: 793_100_000_000_000_000n,
    realSolRaised: BigInt(token.realSolRaised),
    realTokensSold: BigInt(token.realTokensSold),
  };
  const progress = graduationProgress(curveState, GRADUATION_THRESHOLD);
  const mcSol = estimateMarketCapSol(
    token.realSolRaised,
    30_000_000_000n,
    1_073_000_000_000_000_000n,
    token.realTokensSold
  );

  return (
    <div className="space-y-4">
      {/* Breadcrumb */}
      <div className="text-sm text-jam-muted">
        <Link href="/" className="hover:text-jam-text transition-colors">
          Explore
        </Link>{" "}
        / {token.name}
      </div>

      {/* Header */}
      <div className="flex items-start gap-4">
        <div className="w-16 h-16 rounded-xl overflow-hidden bg-jam-surface flex-shrink-0">
          <img
            src={resolveUri(token.imageUri)}
            alt={token.name}
            className="w-full h-full object-cover"
            onError={(e) => {
              (e.target as HTMLImageElement).src = "/placeholder-token.svg";
            }}
          />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-bold">{token.name}</h1>
            <span className="text-jam-muted">{token.symbol}</span>
            {token.status === "GRADUATED" ? (
              <span className="badge-graduated">GRADUATED</span>
            ) : progress >= 80 ? (
              <span className="badge-graduating">GRADUATING</span>
            ) : (
              <span className="badge-curve">CURVE</span>
            )}
          </div>
          <div className="flex flex-wrap gap-4 mt-2 text-sm text-jam-muted">
            <span>
              Mint:{" "}
              <a
                href={`https://solscan.io/token/${token.mint}?cluster=${process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "devnet"}`}
                target="_blank"
                rel="noreferrer"
                className="text-jam-primary hover:underline font-mono"
              >
                {shortAddress(token.mint, 6)}
              </a>
            </span>
            <span>
              Creator:{" "}
              <a
                href={`https://solscan.io/account/${token.creator}`}
                target="_blank"
                rel="noreferrer"
                className="hover:text-jam-text transition-colors"
              >
                {shortAddress(token.creator)}
              </a>
            </span>
          </div>
        </div>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Market Cap", value: mcSol },
          { label: "SOL Raised", value: lamportsToSol(token.realSolRaised) + " SOL" },
          { label: "Tokens Sold", value: formatTokens(token.realTokensSold, 6) },
          { label: "Progress", value: `${progress.toFixed(1)}%` },
        ].map((s) => (
          <div key={s.label} className="card text-center">
            <div className="text-xs text-jam-muted">{s.label}</div>
            <div className="font-bold text-jam-primary mt-1">{s.value}</div>
          </div>
        ))}
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Chart + Trades — 2/3 */}
        <div className="lg:col-span-2 space-y-4">
          {/* Chart */}
          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold text-sm">Price Chart</h2>
              <div className="flex gap-1">
                {(["1m", "5m", "1h"] as ChartTf[]).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTf(t)}
                    className={`text-xs px-2 py-1 rounded transition-colors ${
                      tf === t
                        ? "bg-jam-primary text-black"
                        : "text-jam-muted hover:text-jam-text"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <PriceChart candles={initialCandles} height={280} />
          </div>

          {/* Trades */}
          <div className="card">
            <h2 className="font-bold text-sm mb-3">Recent Trades</h2>
            <TradesTable trades={trades} symbol={token.symbol} />
          </div>
        </div>

        {/* Trading Panel — 1/3 */}
        <div>
          <TradingPanel token={token} />
        </div>
      </div>

      {/* Security Notes */}
      <div className="card text-xs text-jam-muted space-y-1">
        <div className="font-bold text-jam-text mb-1">Security Information</div>
        <p>
          <span className="text-jam-primary">Mint Authority:</span> Controlled
          by the launchpad program PDA. No further minting possible without
          program instruction.
        </p>
        <p>
          <span className="text-jam-primary">Fee breakdown:</span> Protocol 1%
          + Creator 1% = 2% total, deducted from input.
        </p>
        <p>
          <span className="text-jam-primary">Graduation:</span> At 85 SOL
          raised, reserves move to the AMM pool automatically.
        </p>
      </div>
    </div>
  );
}
