import Link from "next/link";
import Image from "next/image";
import type { TokenListItem } from "@/lib/api";
import {
  lamportsToSol,
  shortAddress,
  relativeTime,
  estimateMarketCapSol,
  graduationProgress,
} from "@/lib/format";
import { graduationProgress as calcProgress } from "@jam-fun/sdk";

const GRADUATION_THRESHOLD = 85_000_000_000n;

interface TokenCardProps {
  token: TokenListItem;
}

function resolveImage(uri?: string): string {
  if (!uri) return "/placeholder-token.svg";
  const gateway = process.env.NEXT_PUBLIC_IPFS_GATEWAY || "https://ipfs.io/ipfs/";
  if (uri.startsWith("ipfs://")) return uri.replace("ipfs://", gateway);
  return uri;
}

export function TokenCard({ token }: TokenCardProps) {
  const progress = calcProgress(
    {
      virtualSolReserves: 30_000_000_000n,
      virtualTokenReserves: 1_073_000_000_000_000_000n,
      totalCurveTokens: 793_100_000_000_000_000n,
      realSolRaised: BigInt(token.realSolRaised),
      realTokensSold: BigInt(token.realTokensSold),
    },
    GRADUATION_THRESHOLD
  );

  const mcSol = estimateMarketCapSol(
    token.realSolRaised,
    30_000_000_000n,
    1_073_000_000_000_000_000n,
    token.realTokensSold
  );

  return (
    <Link href={`/token/${token.mint}`}>
      <div className="card hover:border-jam-primary/50 transition-all cursor-pointer group">
        <div className="flex gap-3">
          <div className="w-12 h-12 rounded-lg overflow-hidden bg-jam-bg flex-shrink-0">
            <img
              src={resolveImage(token.imageUri)}
              alt={token.name}
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.target as HTMLImageElement).src = "/placeholder-token.svg";
              }}
            />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold group-hover:text-jam-primary transition-colors truncate">
                {token.name}
              </span>
              <span className="text-xs text-jam-muted">{token.symbol}</span>
              {token.status === "GRADUATED" ? (
                <span className="badge-graduated">GRADUATED</span>
              ) : progress >= 80 ? (
                <span className="badge-graduating">GRADUATING</span>
              ) : (
                <span className="badge-curve">CURVE</span>
              )}
            </div>
            <div className="text-xs text-jam-muted mt-0.5 truncate">
              by {shortAddress(token.creator)} · {relativeTime(token.createdAt)}
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
          <div>
            <div className="text-jam-muted">Market Cap</div>
            <div className="font-medium">{mcSol}</div>
          </div>
          <div>
            <div className="text-jam-muted">SOL Raised</div>
            <div className="font-medium">{lamportsToSol(token.realSolRaised)} SOL</div>
          </div>
          <div>
            <div className="text-jam-muted">Trades</div>
            <div className="font-medium">{token.tradeCount ?? 0}</div>
          </div>
        </div>

        {token.status === "CURVE" && (
          <div className="mt-3">
            <div className="h-1.5 bg-jam-bg rounded-full overflow-hidden">
              <div
                className="h-full bg-jam-primary transition-all"
                style={{ width: `${Math.min(100, progress)}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </Link>
  );
}
