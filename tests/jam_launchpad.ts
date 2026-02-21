import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getAccount,
} from "@solana/spl-token";
import { assert } from "chai";
import { JamLaunchpad } from "../target/types/jam_launchpad";

describe("jam_launchpad", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.JamLaunchpad as Program<JamLaunchpad>;

  const admin = provider.wallet as anchor.Wallet;
  const buyer = Keypair.generate();
  const treasury = Keypair.generate();
  let mint: Keypair;
  let globalConfig: PublicKey;
  let tokenState: PublicKey;
  let solVault: PublicKey;

  before(async () => {
    // Fund buyer
    await provider.connection.requestAirdrop(
      buyer.publicKey,
      10 * LAMPORTS_PER_SOL
    );
    await new Promise((r) => setTimeout(r, 1000));

    // Derive PDAs
    [globalConfig] = PublicKey.findProgramAddressSync(
      [Buffer.from("global_config")],
      program.programId
    );
  });

  it("Initialize global config", async () => {
    await program.methods
      .initialize({
        protocolFeeBps: 100,       // 1%
        creatorFeeBpsDefault: 100, // 1%
        graduationThresholdLamports: new BN(85 * LAMPORTS_PER_SOL),
        treasury: treasury.publicKey,
        allowMetaplexFallback: true,
        creationDepositLamports: new BN(0),
      })
      .accounts({
        admin: admin.publicKey,
        globalConfig,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const cfg = await program.account.globalConfig.fetch(globalConfig);
    assert.equal(cfg.protocolFeeBps, 100);
    assert.equal(cfg.creatorFeeBpsDefault, 100);
    console.log("✓ GlobalConfig initialized");
  });

  it("Create token (Token-2022)", async () => {
    mint = Keypair.generate();

    [tokenState] = PublicKey.findProgramAddressSync(
      [Buffer.from("token"), mint.publicKey.toBuffer()],
      program.programId
    );
    [solVault] = PublicKey.findProgramAddressSync(
      [Buffer.from("sol_vault"), mint.publicKey.toBuffer()],
      program.programId
    );

    const creatorAta = getAssociatedTokenAddressSync(
      mint.publicKey,
      admin.publicKey,
      false,
      TOKEN_2022_PROGRAM_ID
    );

    await program.methods
      .createToken({
        name: "Test Token",
        symbol: "TST",
        metadataUri: "ipfs://QmTestMetadataHash",
        decimals: 6,
        creatorFeeBps: null,
        feeRecipients: [],
        devBuyLamports: new BN(0),
        devBuyMinTokensOut: new BN(0),
      })
      .accounts({
        creator: admin.publicKey,
        globalConfig,
        mint: mint.publicKey,
        tokenState,
        solVault,
        creatorTokenAccount: creatorAta,
        treasury: treasury.publicKey,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        // rest resolved automatically
      })
      .signers([mint])
      .rpc();

    const ts = await program.account.tokenState.fetch(tokenState);
    assert.equal(ts.mint.toBase58(), mint.publicKey.toBase58());
    assert.equal(ts.status.hasOwnProperty("curve"), true);
    assert.equal(ts.realSolRaised.toNumber(), 0);
    console.log("✓ Token created:", mint.publicKey.toBase58());
  });

  it("Buy tokens from bonding curve", async () => {
    const buyerAta = getAssociatedTokenAddressSync(
      mint.publicKey,
      buyer.publicKey,
      false,
      TOKEN_2022_PROGRAM_ID
    );

    const lamportsIn = new BN(1 * LAMPORTS_PER_SOL);
    const minOut = new BN(1); // Accept any amount for test

    const tsBefore = await program.account.tokenState.fetch(tokenState);
    const solBefore = tsBefore.realSolRaised.toNumber();

    await program.methods
      .buy({ lamportsIn, minTokensOut: minOut })
      .accounts({
        buyer: buyer.publicKey,
        globalConfig,
        tokenState,
        mint: mint.publicKey,
        solVault,
        buyerTokenAccount: buyerAta,
        treasury: treasury.publicKey,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .signers([buyer])
      .rpc();

    const tsAfter = await program.account.tokenState.fetch(tokenState);
    assert.isAbove(tsAfter.realSolRaised.toNumber(), solBefore);
    assert.isAbove(tsAfter.realTokensSold.toNumber(), 0);

    const buyerAccount = await getAccount(
      provider.connection,
      buyerAta,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    assert.isAbove(Number(buyerAccount.amount), 0);
    console.log(
      `✓ Bought ${tsAfter.realTokensSold.toString()} tokens for 1 SOL`
    );
  });

  it("Sell tokens back to bonding curve", async () => {
    const buyerAta = getAssociatedTokenAddressSync(
      mint.publicKey,
      buyer.publicKey,
      false,
      TOKEN_2022_PROGRAM_ID
    );

    const buyerAccount = await getAccount(
      provider.connection,
      buyerAta,
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    const tokensToSell = new BN(buyerAccount.amount.toString()).divn(2);

    const tsBefore = await program.account.tokenState.fetch(tokenState);

    await program.methods
      .sell({ tokensIn: tokensToSell, minSolOut: new BN(1) })
      .accounts({
        seller: buyer.publicKey,
        globalConfig,
        tokenState,
        mint: mint.publicKey,
        solVault,
        sellerTokenAccount: buyerAta,
        treasury: treasury.publicKey,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .signers([buyer])
      .rpc();

    const tsAfter = await program.account.tokenState.fetch(tokenState);
    assert.isBelow(
      tsAfter.realTokensSold.toNumber(),
      tsBefore.realTokensSold.toNumber()
    );
    console.log("✓ Sold tokens, SOL returned");
  });

  it("Slippage reverts on buy", async () => {
    const buyerAta = getAssociatedTokenAddressSync(
      mint.publicKey,
      buyer.publicKey,
      false,
      TOKEN_2022_PROGRAM_ID
    );

    try {
      await program.methods
        .buy({
          lamportsIn: new BN(0.01 * LAMPORTS_PER_SOL),
          minTokensOut: new BN(Number.MAX_SAFE_INTEGER), // impossibly high
        })
        .accounts({
          buyer: buyer.publicKey,
          globalConfig,
          tokenState,
          mint: mint.publicKey,
          solVault,
          buyerTokenAccount: buyerAta,
          treasury: treasury.publicKey,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([buyer])
        .rpc();
      assert.fail("Should have thrown slippage error");
    } catch (err: any) {
      assert.include(err.toString(), "SlippageExceeded");
      console.log("✓ Slippage correctly reverted");
    }
  });

  it("Graduation triggers when threshold met (simulated via config override)", async () => {
    // Reduce graduation threshold to current raised amount for test
    const ts = await program.account.tokenState.fetch(tokenState);
    const currentRaised = ts.realSolRaised;

    await program.methods
      .updateConfig({
        protocolFeeBps: null,
        creatorFeeBpsDefault: null,
        graduationThresholdLamports: currentRaised,
        treasury: null,
        creationDepositLamports: null,
        newAdmin: null,
      })
      .accounts({
        admin: admin.publicKey,
        globalConfig,
      })
      .rpc();

    // Now graduate
    const [ammPool] = PublicKey.findProgramAddressSync(
      [Buffer.from("pool"), mint.publicKey.toBuffer()],
      // Use a dummy program ID for this test; real wiring in integration
      anchor.workspace.JamAmm?.programId ?? program.programId
    );

    await program.methods
      .graduate()
      .accounts({
        caller: admin.publicKey,
        globalConfig,
        tokenState,
        mint: mint.publicKey,
        solVault,
        creator: admin.publicKey,
        ammPool,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const tsAfter = await program.account.tokenState.fetch(tokenState);
    assert.equal(tsAfter.status.hasOwnProperty("graduated"), true);
    console.log("✓ Token graduated to AMM");
  });

  it("Curve is frozen after graduation", async () => {
    const buyerAta = getAssociatedTokenAddressSync(
      mint.publicKey,
      buyer.publicKey,
      false,
      TOKEN_2022_PROGRAM_ID
    );

    try {
      await program.methods
        .buy({
          lamportsIn: new BN(0.1 * LAMPORTS_PER_SOL),
          minTokensOut: new BN(1),
        })
        .accounts({
          buyer: buyer.publicKey,
          globalConfig,
          tokenState,
          mint: mint.publicKey,
          solVault,
          buyerTokenAccount: buyerAta,
          treasury: treasury.publicKey,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([buyer])
        .rpc();
      assert.fail("Should have thrown CurveFrozen error");
    } catch (err: any) {
      assert.include(err.toString(), "CurveFrozen");
      console.log("✓ Curve correctly frozen after graduation");
    }
  });
});
