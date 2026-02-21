"use client";

import { TradeRecord } from "@/lib/api";
import { lamportsToSol, formatTokens, shortAddress, relativeTime } from "@/lib/format";
import { clsx } from "clsx";

interface TradesTableProps {
  trades: TradeRecord[];
  symbol?: string;
}

export function TradesTable({ trades, symbol = "TOKEN" }: TradesTableProps) {
  if (trades.length === 0) {
    return (
      <div className="text-center text-jam-muted py-8 text-sm">
        No trades yet. Be the first!
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-jam-muted border-b border-jam-border">
            <th className="text-left pb-2">Side</th>
            <th className="text-right pb-2">SOL</th>
            <th className="text-right pb-2">{symbol}</th>
            <th className="text-right pb-2">Wallet</th>
            <th className="text-right pb-2">Time</th>
            <th className="text-right pb-2">Tx</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-jam-border/30">
          {trades.map((t) => (
            <tr
              key={t.txSig}
              className={clsx(
                "hover:bg-jam-surface/50 transition-colors",
                t.isBuy ? "text-jam-buy" : "text-jam-sell"
              )}
            >
              <td className="py-1.5 font-bold text-xs">
                {t.isBuy ? "BUY" : "SELL"}
              </td>
              <td className="text-right py-1.5">
                {lamportsToSol(t.solAmount)}
              </td>
              <td className="text-right py-1.5">
                {formatTokens(t.tokenAmount, 6)}
              </td>
              <td className="text-right py-1.5 text-jam-muted">
                <a
                  href={`https://solscan.io/account/${t.userWallet}`}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-jam-text transition-colors"
                >
                  {shortAddress(t.userWallet)}
                </a>
              </td>
              <td className="text-right py-1.5 text-jam-muted text-xs">
                {relativeTime(Number(t.blockTime) * 1000)}
              </td>
              <td className="text-right py-1.5">
                <a
                  href={`https://solscan.io/tx/${t.txSig}?cluster=${process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "devnet"}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-jam-muted hover:text-jam-primary transition-colors text-xs"
                >
                  ↗
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
