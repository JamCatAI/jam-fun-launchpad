"use client";

import { useState, useCallback } from "react";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { toast } from "sonner";
import {
  quoteBuy,
  quoteSell,
  type CurveState,
  graduationProgress,
} from "@jam-fun/sdk";
import { useLaunchpadProgram } from "@/hooks/useProgram";
import { buildBuyTransaction, buildSellTransaction } from "@jam-fun/sdk";
import { lamportsToSol, formatTokens } from "@/lib/format";
import type { TokenListItem } from "@/lib/api";

interface TradingPanelProps {
  token: TokenListItem;
  onTradeSuccess?: () => void;
}

const PROTOCOL_FEE_BPS = 100n;
const CREATOR_FEE_BPS = 100n;
const GRADUATION_THRESHOLD = 85_000_000_000n; // 85 SOL

export function TradingPanel({ token, onTradeSuccess }: TradingPanelProps) {
  const { publicKey, signTransaction } = useWallet();
  const { connection } = useConnection();
  const program = useLaunchpadProgram();

  const [mode, setMode] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState(100); // 1%
  const [loading, setLoading] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [riskAcknowledged, setRiskAcknowledged] = useState(false);
  const [showRiskModal, setShowRiskModal] = useState(false);

  const isGraduated = token.status === "GRADUATED";

  const curveState: CurveState = {
    virtualSolReserves: 30_000_000_000n,
    virtualTokenReserves: 1_073_000_000_000_000_000n,
    totalCurveTokens: 793_100_000_000_000_000n,
    realSolRaised: BigInt(token.realSolRaised),
    realTokensSold: BigInt(token.realTokensSold),
  };

  const quote = useCallback(() => {
    if (!amount || parseFloat(amount) <= 0) return null;
    try {
      if (mode === "buy") {
        const lamports = BigInt(Math.floor(parseFloat(amount) * LAMPORTS_PER_SOL));
        return quoteBuy(curveState, lamports, PROTOCOL_FEE_BPS, CREATOR_FEE_BPS);
      } else {
        // Assume amount is token units (with 6 decimals)
        const rawTokens = BigInt(Math.floor(parseFloat(amount) * 1e6));
        return quoteSell(curveState, rawTokens, PROTOCOL_FEE_BPS, CREATOR_FEE_BPS);
      }
    } catch {
      return null;
    }
  }, [amount, mode, curveState]);

  const q = quote();
  const progress = graduationProgress(curveState, GRADUATION_THRESHOLD);

  const handleTrade = async () => {
    if (!publicKey || !program || !signTransaction) {
      toast.error("Connect your wallet first");
      return;
    }
    if (!riskAcknowledged) {
      setShowRiskModal(true);
      return;
    }
    if (!q || !amount) return;

    setLoading(true);
    try {
      const { blockhash } = await connection.getLatestBlockhash();
      const treasury = program.provider.publicKey!; // TODO: fetch from GlobalConfig

      let tx;
      if (mode === "buy") {
        const lamportsIn = BigInt(Math.floor(parseFloat(amount) * LAMPORTS_PER_SOL));
        const minOut = (q.amountOut * BigInt(10000 - slippageBps)) / 10000n;
        tx = await buildBuyTransaction(program, {
          buyer: publicKey,
          mint: new (await import("@solana/web3.js")).PublicKey(token.mint),
          lamportsIn,
          minTokensOut: minOut,
          treasury,
        });
      } else {
        const rawTokens = BigInt(Math.floor(parseFloat(amount) * 1e6));
        const minOut = (q.amountOut * BigInt(10000 - slippageBps)) / 10000n;
        tx = await buildSellTransaction(program, {
          seller: publicKey,
          mint: new (await import("@solana/web3.js")).PublicKey(token.mint),
          tokensIn: rawTokens,
          minSolOut: minOut,
          treasury,
        });
      }

      tx.recentBlockhash = blockhash;
      tx.feePayer = publicKey;

      const signed = await signTransaction(tx);
      const sig = await connection.sendRawTransaction(signed.serialize(), {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });

      toast.success(`Transaction confirmed`, {
        description: `${sig.slice(0, 8)}…${sig.slice(-8)}`,
        action: {
          label: "View",
          onClick: () =>
            window.open(
              `https://solscan.io/tx/${sig}?cluster=${process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "devnet"}`,
              "_blank"
            ),
        },
      });
      setAmount("");
      onTradeSuccess?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("SlippageExceeded")) {
        toast.error("Slippage exceeded — try increasing slippage tolerance");
      } else if (msg.includes("CurveFrozen")) {
        toast.error("This token has graduated — trade on the AMM");
      } else {
        toast.error("Transaction failed", { description: msg.slice(0, 100) });
      }
    } finally {
      setLoading(false);
    }
  };

  if (isGraduated) {
    return (
      <div className="card">
        <div className="badge-graduated mb-3">GRADUATED — AMM Active</div>
        <p className="text-sm text-jam-muted mb-4">
          This token has graduated to the AMM pool. You can trade it there.
        </p>
        <button className="btn-primary w-full" disabled>
          AMM Trading (coming soon)
        </button>
      </div>
    );
  }

  return (
    <>
      {/* Risk Modal */}
      {showRiskModal && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
          <div className="card max-w-md w-full space-y-4">
            <h2 className="font-bold text-lg text-yellow-400">⚠️ Risk Warning</h2>
            <ul className="text-sm text-jam-muted space-y-2 list-disc pl-4">
              <li>Token prices are extremely volatile and can go to zero.</li>
              <li>Bonding curve tokens are speculative. Only invest what you can afford to lose.</li>
              <li>This launchpad does not vet tokens. Any wallet can create a token.</li>
              <li>Fees are non-refundable. Slippage can cause unexpected outcomes.</li>
              <li>
                Creator wallets may hold significant supply. DYOR before trading.
              </li>
            </ul>
            <div className="flex gap-3">
              <button
                className="btn-secondary flex-1"
                onClick={() => setShowRiskModal(false)}
              >
                Cancel
              </button>
              <button
                className="btn-primary flex-1"
                onClick={() => {
                  setRiskAcknowledged(true);
                  setShowRiskModal(false);
                  handleTrade();
                }}
              >
                I understand, continue
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="card space-y-4">
        {/* Buy/Sell Toggle */}
        <div className="flex rounded-lg overflow-hidden border border-jam-border">
          <button
            className={`flex-1 py-2 text-sm font-bold transition-colors ${
              mode === "buy"
                ? "bg-jam-primary text-black"
                : "bg-jam-surface text-jam-muted hover:text-jam-text"
            }`}
            onClick={() => setMode("buy")}
          >
            BUY
          </button>
          <button
            className={`flex-1 py-2 text-sm font-bold transition-colors ${
              mode === "sell"
                ? "bg-red-600 text-white"
                : "bg-jam-surface text-jam-muted hover:text-jam-text"
            }`}
            onClick={() => setMode("sell")}
          >
            SELL
          </button>
        </div>

        {/* Amount Input */}
        <div>
          <label className="text-xs text-jam-muted mb-1 block">
            {mode === "buy" ? "SOL Amount" : `${token.symbol} Amount`}
          </label>
          <div className="flex gap-2">
            <input
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.0"
              className="flex-1 bg-jam-bg border border-jam-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-jam-primary"
            />
            <span className="flex items-center text-sm text-jam-muted px-2">
              {mode === "buy" ? "SOL" : token.symbol}
            </span>
          </div>
          {/* Quick amounts */}
          {mode === "buy" && (
            <div className="flex gap-2 mt-2">
              {[0.1, 0.5, 1, 5].map((v) => (
                <button
                  key={v}
                  onClick={() => setAmount(String(v))}
                  className="text-xs border border-jam-border rounded px-2 py-1 hover:border-jam-primary transition-colors"
                >
                  {v} SOL
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Quote Preview */}
        {q && amount && (
          <div className="bg-jam-bg rounded-lg p-3 space-y-1 text-sm">
            <div className="flex justify-between">
              <span className="text-jam-muted">You receive</span>
              <span className="font-bold text-jam-primary">
                {mode === "buy"
                  ? formatTokens(q.amountOut, 6) + " " + token.symbol
                  : lamportsToSol(q.amountOut) + " SOL"}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-jam-muted">Protocol fee</span>
              <span>{lamportsToSol(q.protocolFee)} SOL</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-jam-muted">Creator fee</span>
              <span>{lamportsToSol(q.creatorFee)} SOL</span>
            </div>
          </div>
        )}

        {/* Advanced Settings */}
        <div>
          <button
            onClick={() => setShowAdvanced(!showAdvanced)}
            className="text-xs text-jam-muted hover:text-jam-text transition-colors"
          >
            {showAdvanced ? "▲" : "▼"} Advanced
          </button>
          {showAdvanced && (
            <div className="mt-2 space-y-2">
              <div>
                <label className="text-xs text-jam-muted block mb-1">
                  Slippage: {(slippageBps / 100).toFixed(1)}%
                </label>
                <input
                  type="range"
                  min={10}
                  max={2000}
                  step={10}
                  value={slippageBps}
                  onChange={(e) => setSlippageBps(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            </div>
          )}
        </div>

        {/* Graduation Progress */}
        <div>
          <div className="flex justify-between text-xs text-jam-muted mb-1">
            <span>Graduation progress</span>
            <span>{progress.toFixed(1)}%</span>
          </div>
          <div className="h-2 bg-jam-bg rounded-full overflow-hidden">
            <div
              className="h-full bg-jam-primary transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-xs text-jam-muted mt-1">
            {lamportsToSol(token.realSolRaised)} / 85 SOL raised
          </p>
        </div>

        {/* Trade Button */}
        {publicKey ? (
          <button
            className={mode === "buy" ? "btn-primary w-full" : "btn-sell w-full"}
            onClick={handleTrade}
            disabled={loading || !amount || parseFloat(amount) <= 0}
          >
            {loading ? "Confirming…" : mode === "buy" ? `Buy ${token.symbol}` : `Sell ${token.symbol}`}
          </button>
        ) : (
          <WalletMultiButton
            style={{ width: "100%", justifyContent: "center" }}
          />
        )}
      </div>
    </>
  );
}
