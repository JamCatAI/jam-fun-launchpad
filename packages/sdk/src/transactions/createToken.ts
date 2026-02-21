import {
  Keypair,
  PublicKey,
  Transaction,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { BN } from "@coral-xyz/anchor";
import { findGlobalConfig, findSolVault, findTokenState } from "../pda.js";

// Use a loose type to avoid infinite type instantiation from Program<any>
type AnchorProgram = { methods: Record<string, (...args: unknown[]) => { accounts: (a: unknown) => { instruction: () => Promise<unknown> } }> };

export interface CreateTokenOptions {
  /** Creator wallet (must sign). */
  creator: PublicKey;
  /** Token name. */
  name: string;
  /** Token symbol (max 10 chars). */
  symbol: string;
  /** Metadata JSON URI (ipfs:// or https://). */
  metadataUri: string;
  /** Decimals, default 6. */
  decimals?: number;
  /** Creator fee in bps (null = use global default). */
  creatorFeeBps?: number | null;
  /** Dev buy amount in lamports (0 = none). */
  devBuyLamports?: bigint;
  /** Slippage for dev buy — min tokens expected. */
  devBuyMinTokensOut?: bigint;
  /** Optional fee recipients (up to 3). */
  feeRecipients?: Array<{ wallet: PublicKey; shareBps: number }>;
  /** Treasury pubkey (must match GlobalConfig). */
  treasury: PublicKey;
}

/**
 * Build a transaction that creates a new token on jam.fun.
 * Caller must sign with both `creator` and `mint` keypairs.
 */
export async function buildCreateTokenTransaction(
  program: AnchorProgram,
  options: CreateTokenOptions,
  mint: Keypair
): Promise<Transaction> {
  const {
    creator,
    name,
    symbol,
    metadataUri,
    decimals = 6,
    creatorFeeBps = null,
    devBuyLamports = 0n,
    devBuyMinTokensOut = 0n,
    feeRecipients = [],
    treasury,
  } = options;

  const [globalConfig] = findGlobalConfig();
  const [tokenState] = findTokenState(mint.publicKey);
  const [solVault] = findSolVault(mint.publicKey);

  const creatorAta = getAssociatedTokenAddressSync(
    mint.publicKey,
    creator,
    false,
    TOKEN_2022_PROGRAM_ID
  );

  // Cast through unknown to avoid excessive type instantiation depth with Program<any>
  const p = program as unknown as {
    methods: {
      createToken: (args: unknown) => {
        accounts: (a: unknown) => { instruction: () => Promise<import("@solana/web3.js").TransactionInstruction> };
      };
    };
  };

  const ix = await p.methods
    .createToken({
      name,
      symbol,
      metadataUri,
      decimals,
      creatorFeeBps: creatorFeeBps !== null ? creatorFeeBps : null,
      feeRecipients: feeRecipients.map((r) => ({
        wallet: r.wallet,
        shareBps: r.shareBps,
      })),
      devBuyLamports: new BN(devBuyLamports.toString()),
      devBuyMinTokensOut: new BN(devBuyMinTokensOut.toString()),
    })
    .accounts({
      creator,
      globalConfig,
      mint: mint.publicKey,
      tokenState,
      solVault,
      creatorTokenAccount: creatorAta,
      treasury,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
    })
    .instruction();

  const tx = new Transaction().add(ix);
  return tx;
}
