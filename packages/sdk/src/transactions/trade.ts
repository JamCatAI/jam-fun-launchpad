import { PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { BN } from "@coral-xyz/anchor";
import { findGlobalConfig, findSolVault, findTokenState } from "../pda.js";

type MethodBuilder = {
  accounts: (a: unknown) => { instruction: () => Promise<TransactionInstruction> };
};
type AnchorProgram = { methods: { buy: (a: unknown) => MethodBuilder; sell: (a: unknown) => MethodBuilder } };

// ─── BUY ─────────────────────────────────────────────────────────────────────

export interface BuyOptions {
  buyer: PublicKey;
  mint: PublicKey;
  lamportsIn: bigint;
  minTokensOut: bigint;
  treasury: PublicKey;
}

export async function buildBuyTransaction(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  program: AnchorProgram,
  options: BuyOptions
): Promise<Transaction> {
  const { buyer, mint, lamportsIn, minTokensOut, treasury } = options;

  const [globalConfig] = findGlobalConfig();
  const [tokenState] = findTokenState(mint);
  const [solVault] = findSolVault(mint);
  const buyerAta = getAssociatedTokenAddressSync(
    mint,
    buyer,
    false,
    TOKEN_2022_PROGRAM_ID
  );

  const ix = await (program as AnchorProgram).methods
    .buy({
      lamportsIn: new BN(lamportsIn.toString()),
      minTokensOut: new BN(minTokensOut.toString()),
    })
    .accounts({
      buyer,
      globalConfig,
      tokenState,
      mint,
      solVault,
      buyerTokenAccount: buyerAta,
      treasury,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
    })
    .instruction();

  return new Transaction().add(ix);
}

// ─── SELL ────────────────────────────────────────────────────────────────────

export interface SellOptions {
  seller: PublicKey;
  mint: PublicKey;
  tokensIn: bigint;
  minSolOut: bigint;
  treasury: PublicKey;
}

export async function buildSellTransaction(
  program: AnchorProgram,
  options: SellOptions
): Promise<Transaction> {
  const { seller, mint, tokensIn, minSolOut, treasury } = options;

  const [globalConfig] = findGlobalConfig();
  const [tokenState] = findTokenState(mint);
  const [solVault] = findSolVault(mint);
  const sellerAta = getAssociatedTokenAddressSync(
    mint,
    seller,
    false,
    TOKEN_2022_PROGRAM_ID
  );

  const ix = await (program as AnchorProgram).methods
    .sell({
      tokensIn: new BN(tokensIn.toString()),
      minSolOut: new BN(minSolOut.toString()),
    })
    .accounts({
      seller,
      globalConfig,
      tokenState,
      mint,
      solVault,
      sellerTokenAccount: sellerAta,
      treasury,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
    })
    .instruction();

  return new Transaction().add(ix);
}
