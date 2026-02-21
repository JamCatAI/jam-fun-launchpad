"use client";

import { useState, useRef, type ChangeEvent, type FormEvent } from "react";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import {
  quoteBuy,
  DEFAULT_CURVE_PARAMS,
  type CurveState,
  LocalStubAdapter,
  PinataAdapter,
} from "@jam-fun/sdk";
import { buildCreateTokenTransaction } from "@jam-fun/sdk";
import { useLaunchpadProgram } from "@/hooks/useProgram";
import { formatTokens, lamportsToSol } from "@/lib/format";

const PROTOCOL_FEE_BPS = 100n;
const CREATOR_FEE_BPS = 100n;

type Step = "details" | "advanced" | "confirm";

export default function CreatePage() {
  const { publicKey, signTransaction } = useWallet();
  const { connection } = useConnection();
  const program = useLaunchpadProgram();
  const router = useRouter();

  // Form state
  const [step, setStep] = useState<Step>("details");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [description, setDescription] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [devBuySol, setDevBuySol] = useState("0");
  const [creatorFeeBps, setCreatorFeeBps] = useState(100);
  const [loading, setLoading] = useState(false);
  const [mintKeypair] = useState(() => Keypair.generate());
  const fileRef = useRef<HTMLInputElement>(null);

  // Computed quote for dev buy
  const devBuyQuote = (() => {
    const sol = parseFloat(devBuySol);
    if (!sol || sol <= 0) return null;
    try {
      const cs: CurveState = {
        ...DEFAULT_CURVE_PARAMS,
        realSolRaised: 0n,
        realTokensSold: 0n,
      };
      const lamports = BigInt(Math.floor(sol * LAMPORTS_PER_SOL));
      return quoteBuy(cs, lamports, PROTOCOL_FEE_BPS, BigInt(creatorFeeBps));
    } catch {
      return null;
    }
  })();

  const handleImageChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!publicKey || !signTransaction || !program) {
      toast.error("Connect wallet first");
      return;
    }
    if (!name || !symbol) {
      toast.error("Name and symbol are required");
      return;
    }

    setLoading(true);
    try {
      // 1. Upload image + metadata
      const adapter = process.env.NEXT_PUBLIC_PINATA_JWT
        ? new PinataAdapter(process.env.NEXT_PUBLIC_PINATA_JWT)
        : new LocalStubAdapter();

      let imageUri = "ipfs://QmPlaceholder";
      if (imageFile) {
        const buf = Buffer.from(await imageFile.arrayBuffer());
        imageUri = await adapter.uploadImage(buf, imageFile.name);
      }

      const metadataUri = await adapter.uploadMetadata({
        name,
        symbol,
        description,
        image: imageUri,
      });

      // 2. Build transaction
      const treasury = publicKey; // TODO: fetch from GlobalConfig
      const devBuyLamports = BigInt(
        Math.floor(parseFloat(devBuySol || "0") * LAMPORTS_PER_SOL)
      );
      const minTokensOut =
        devBuyQuote
          ? (devBuyQuote.amountOut * 95n) / 100n // 5% slippage
          : 0n;

      const tx = await buildCreateTokenTransaction(
        program,
        {
          creator: publicKey,
          name,
          symbol,
          metadataUri,
          decimals: 6,
          devBuyLamports,
          devBuyMinTokensOut: minTokensOut,
          treasury,
        },
        mintKeypair
      );

      const { blockhash } = await connection.getLatestBlockhash();
      tx.recentBlockhash = blockhash;
      tx.feePayer = publicKey;
      tx.partialSign(mintKeypair);

      const signed = await signTransaction(tx);
      const sig = await connection.sendRawTransaction(signed.serialize(), {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });

      toast.success("Token created!", {
        description: `Mint: ${mintKeypair.publicKey.toBase58().slice(0, 16)}…`,
      });

      router.push(`/token/${mintKeypair.publicKey.toBase58()}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error("Failed to create token", { description: msg.slice(0, 150) });
    } finally {
      setLoading(false);
    }
  };

  if (!publicKey) {
    return (
      <div className="max-w-lg mx-auto text-center py-16 space-y-4">
        <h1 className="text-2xl font-bold">Create Token</h1>
        <p className="text-jam-muted">Connect your wallet to create a token.</p>
        <WalletMultiButton />
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold">Create Token</h1>

      {/* Step Indicator */}
      <div className="flex gap-2">
        {(["details", "advanced", "confirm"] as Step[]).map((s, i) => (
          <div key={s} className="flex items-center gap-2">
            <div
              className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                step === s
                  ? "bg-jam-primary text-black"
                  : "bg-jam-surface text-jam-muted border border-jam-border"
              }`}
            >
              {i + 1}
            </div>
            <span className="text-xs text-jam-muted capitalize hidden sm:block">{s}</span>
            {i < 2 && <div className="w-8 h-px bg-jam-border" />}
          </div>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* ── STEP 1: Details ── */}
        {step === "details" && (
          <div className="card space-y-4">
            {/* Image Upload */}
            <div
              className="w-full h-32 border-2 border-dashed border-jam-border rounded-xl flex items-center justify-center cursor-pointer hover:border-jam-primary transition-colors overflow-hidden"
              onClick={() => fileRef.current?.click()}
            >
              {imagePreview ? (
                <img
                  src={imagePreview}
                  alt="Preview"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center text-jam-muted text-sm">
                  <div className="text-3xl mb-1">🖼️</div>
                  Click to upload image
                </div>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImageChange}
            />

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-jam-muted block mb-1">
                  Name *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Jam Cat"
                  maxLength={32}
                  required
                  className="w-full bg-jam-bg border border-jam-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-jam-primary"
                />
              </div>
              <div>
                <label className="text-xs text-jam-muted block mb-1">
                  Symbol *
                </label>
                <input
                  type="text"
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                  placeholder="e.g. JCAT"
                  maxLength={10}
                  required
                  className="w-full bg-jam-bg border border-jam-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-jam-primary"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-jam-muted block mb-1">
                Description
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Tell the world about your token…"
                rows={3}
                maxLength={200}
                className="w-full bg-jam-bg border border-jam-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-jam-primary resize-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setStep("advanced")}
              disabled={!name || !symbol}
              className="btn-primary w-full"
            >
              Next →
            </button>
          </div>
        )}

        {/* ── STEP 2: Advanced ── */}
        {step === "advanced" && (
          <div className="card space-y-4">
            <div>
              <label className="text-xs text-jam-muted block mb-1">
                Initial Dev Buy (SOL)
              </label>
              <input
                type="number"
                min="0"
                max="10"
                step="0.1"
                value={devBuySol}
                onChange={(e) => setDevBuySol(e.target.value)}
                placeholder="0"
                className="w-full bg-jam-bg border border-jam-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-jam-primary"
              />
              {devBuyQuote && (
                <p className="text-xs text-jam-muted mt-1">
                  You'll receive ~{formatTokens(devBuyQuote.amountOut, 6)}{" "}
                  {symbol} (fee:{" "}
                  {lamportsToSol(devBuyQuote.feeAmount)} SOL)
                </p>
              )}
            </div>

            <div>
              <label className="text-xs text-jam-muted block mb-1">
                Creator Fee: {(creatorFeeBps / 100).toFixed(1)}%
              </label>
              <input
                type="range"
                min={0}
                max={500}
                step={10}
                value={creatorFeeBps}
                onChange={(e) => setCreatorFeeBps(Number(e.target.value))}
                className="w-full"
              />
              <p className="text-xs text-jam-muted">
                Earn this % on every trade of your token. Protocol fee is
                always 1%.
              </p>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStep("details")}
                className="btn-secondary flex-1"
              >
                ← Back
              </button>
              <button
                type="button"
                onClick={() => setStep("confirm")}
                className="btn-primary flex-1"
              >
                Next →
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 3: Confirm ── */}
        {step === "confirm" && (
          <div className="card space-y-4">
            <h2 className="font-bold">Confirm Token Creation</h2>

            <div className="bg-jam-bg rounded-lg p-3 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-jam-muted">Token</span>
                <span>{name} ({symbol})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-jam-muted">Mint address</span>
                <span className="font-mono text-xs text-jam-primary">
                  {mintKeypair.publicKey.toBase58().slice(0, 16)}…
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-jam-muted">Decimals</span>
                <span>6</span>
              </div>
              <div className="flex justify-between">
                <span className="text-jam-muted">Token program</span>
                <span className="text-jam-primary">Token-2022</span>
              </div>
              <div className="flex justify-between">
                <span className="text-jam-muted">Mint authority</span>
                <span>Program PDA (renounced after graduation)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-jam-muted">Dev buy</span>
                <span>
                  {parseFloat(devBuySol) > 0
                    ? `${devBuySol} SOL → ~${devBuyQuote ? formatTokens(devBuyQuote.amountOut, 6) : "?"} ${symbol}`
                    : "None"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-jam-muted">Creator fee</span>
                <span>{(creatorFeeBps / 100).toFixed(1)}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-jam-muted">Protocol fee</span>
                <span>1%</span>
              </div>
            </div>

            {/* Security notice */}
            <div className="bg-yellow-900/20 border border-yellow-700/50 rounded-lg p-3 text-xs text-yellow-400 space-y-1">
              <div className="font-bold">Security Notice</div>
              <p>
                After creation, the mint authority is held by the launchpad PDA.
                No additional tokens can be minted outside of the bonding curve.
              </p>
              <p>
                This token will trade on a bonding curve until 85 SOL is raised,
                then graduate to an AMM pool automatically.
              </p>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setStep("advanced")}
                className="btn-secondary flex-1"
              >
                ← Back
              </button>
              <button
                type="submit"
                disabled={loading}
                className="btn-primary flex-1"
              >
                {loading ? "Creating…" : "Create Token"}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
