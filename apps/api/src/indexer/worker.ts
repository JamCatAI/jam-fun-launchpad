/**
 * Solana program event indexer.
 *
 * Subscribes to program logs via WebSocket and parses Anchor events
 * (base64-encoded in "Program data:" log lines).
 *
 * Events parsed:
 *   - TokenCreatedEvent  → creates Token record
 *   - TradeEvent         → creates Trade + updates Token stats + candles
 *   - GraduationEvent    → marks Token as graduated
 *
 * Reconnect: exponential backoff up to 60s.
 */

import {
  Connection,
  PublicKey,
  type LogsFilter,
} from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
import { prisma } from "../lib/prisma.js";
import { publish } from "../lib/redis.js";
import { updateCandles } from "./candles.js";
import { broadcastTrade, broadcastGraduation } from "../ws/server.js";

const RPC_URL = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
const WS_URL = process.env.SOLANA_WS_URL || "wss://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey(
  process.env.LAUNCHPAD_PROGRAM_ID || "JamLP11111111111111111111111111111111111111"
);

// Anchor event discriminators are the first 8 bytes of sha256("event:<EventName>")
// These are computed at IDL load time; for now we use string matching on log content

const TOKEN_CREATED_DISC = anchor.utils.sha256.hash("event:TokenCreatedEvent").slice(0, 8);
const TRADE_DISC = anchor.utils.sha256.hash("event:TradeEvent").slice(0, 8);
const GRADUATION_DISC = anchor.utils.sha256.hash("event:GraduationEvent").slice(0, 8);

function decodeEvent(base64Data: string): { name: string; data: Record<string, unknown> } | null {
  try {
    const buf = Buffer.from(base64Data, "base64");
    if (buf.length < 8) return null;

    const disc = buf.slice(0, 8).toString("hex");

    // Simple layout decode — in production you'd use the generated IDL coder
    // Here we parse the fields manually for robustness

    if (disc === Buffer.from(TOKEN_CREATED_DISC).toString("hex")) {
      return { name: "TokenCreatedEvent", data: parseTokenCreatedEvent(buf.slice(8)) };
    }
    if (disc === Buffer.from(TRADE_DISC).toString("hex")) {
      return { name: "TradeEvent", data: parseTradeEvent(buf.slice(8)) };
    }
    if (disc === Buffer.from(GRADUATION_DISC).toString("hex")) {
      return { name: "GraduationEvent", data: parseGraduationEvent(buf.slice(8)) };
    }
    return null;
  } catch {
    return null;
  }
}

function readPubkey(buf: Buffer, offset: number): [string, number] {
  return [new PublicKey(buf.slice(offset, offset + 32)).toBase58(), offset + 32];
}

function readU64(buf: Buffer, offset: number): [bigint, number] {
  return [buf.readBigUInt64LE(offset), offset + 8];
}

function readBool(buf: Buffer, offset: number): [boolean, number] {
  return [buf[offset] === 1, offset + 1];
}

function readString(buf: Buffer, offset: number): [string, number] {
  const len = buf.readUInt32LE(offset);
  offset += 4;
  return [buf.slice(offset, offset + len).toString("utf8"), offset + len];
}

function parseTokenCreatedEvent(buf: Buffer): Record<string, unknown> {
  try {
    let offset = 0;
    let mint: string, creator: string, metadataUri: string;
    let virtualSolReserves: bigint, virtualTokenReserves: bigint, slot: bigint;

    [mint, offset] = readPubkey(buf, offset);
    [creator, offset] = readPubkey(buf, offset);
    [metadataUri, offset] = readString(buf, offset);
    [virtualSolReserves, offset] = readU64(buf, offset);
    [virtualTokenReserves, offset] = readU64(buf, offset);
    [slot, offset] = readU64(buf, offset);

    return { mint, creator, metadataUri, virtualSolReserves: virtualSolReserves.toString(), virtualTokenReserves: virtualTokenReserves.toString(), slot: slot.toString() };
  } catch {
    return {};
  }
}

function parseTradeEvent(buf: Buffer): Record<string, unknown> {
  try {
    let offset = 0;
    let mint: string, user: string;
    let isBuy: boolean;
    let solAmount: bigint, tokenAmount: bigint, protocolFee: bigint, creatorFee: bigint;
    let realSolRaised: bigint, realTokensSold: bigint, slot: bigint;
    let virtualSolReserves: bigint, virtualTokenReserves: bigint;

    [mint, offset] = readPubkey(buf, offset);
    [user, offset] = readPubkey(buf, offset);
    [isBuy, offset] = readBool(buf, offset);
    [solAmount, offset] = readU64(buf, offset);
    [tokenAmount, offset] = readU64(buf, offset);
    [protocolFee, offset] = readU64(buf, offset);
    [creatorFee, offset] = readU64(buf, offset);
    [realSolRaised, offset] = readU64(buf, offset);
    [realTokensSold, offset] = readU64(buf, offset);
    [slot, offset] = readU64(buf, offset);
    [virtualSolReserves, offset] = readU64(buf, offset);
    [virtualTokenReserves, offset] = readU64(buf, offset);

    return {
      mint, user, isBuy,
      solAmount: solAmount.toString(),
      tokenAmount: tokenAmount.toString(),
      protocolFee: protocolFee.toString(),
      creatorFee: creatorFee.toString(),
      realSolRaised: realSolRaised.toString(),
      realTokensSold: realTokensSold.toString(),
      slot: slot.toString(),
      virtualSolReserves: virtualSolReserves.toString(),
      virtualTokenReserves: virtualTokenReserves.toString(),
    };
  } catch {
    return {};
  }
}

function parseGraduationEvent(buf: Buffer): Record<string, unknown> {
  try {
    let offset = 0;
    let mint: string, ammPool: string;
    let finalSolRaised: bigint, finalTokensSold: bigint, slot: bigint;

    [mint, offset] = readPubkey(buf, offset);
    [ammPool, offset] = readPubkey(buf, offset);
    [finalSolRaised, offset] = readU64(buf, offset);
    [finalTokensSold, offset] = readU64(buf, offset);
    [slot, offset] = readU64(buf, offset);

    return {
      mint, ammPool,
      finalSolRaised: finalSolRaised.toString(),
      finalTokensSold: finalTokensSold.toString(),
      slot: slot.toString(),
    };
  } catch {
    return {};
  }
}

async function handleTokenCreated(data: Record<string, unknown>, txSig: string) {
  const { mint, creator, metadataUri } = data;
  if (!mint || !creator) return;

  try {
    await prisma.token.upsert({
      where: { mint: mint as string },
      create: {
        mint: mint as string,
        creator: creator as string,
        name: "Unknown",        // will be filled when metadata is fetched
        symbol: "???",
        metadataUri: metadataUri as string ?? "",
        status: "CURVE",
        realSolRaised: 0n,
        realTokensSold: 0n,
        virtualSolReserves: BigInt((data.virtualSolReserves as string) ?? "30000000000"),
        virtualTokenReserves: BigInt((data.virtualTokenReserves as string) ?? "1073000000000000000"),
        createdAtSlot: BigInt((data.slot as string) ?? "0"),
      },
      update: {},
    });
    console.log(`[Indexer] Token created: ${mint as string}`);

    // TODO: fetch metadata JSON asynchronously and update name/symbol/imageUri
  } catch (err) {
    console.error("[Indexer] handleTokenCreated error:", err);
  }
}

async function handleTrade(
  data: Record<string, unknown>,
  txSig: string,
  blockTime: number,
  slot: number
) {
  const {
    mint, user, isBuy, solAmount, tokenAmount, protocolFee, creatorFee,
    realSolRaised, realTokensSold, virtualSolReserves, virtualTokenReserves,
  } = data;

  if (!mint || !user) return;

  // Compute price
  const sol = BigInt(solAmount as string);
  const tok = BigInt(tokenAmount as string);
  const price = tok > 0n ? (sol * 1_000_000_000n) / tok : 0n;

  try {
    // Upsert trade
    await prisma.trade.upsert({
      where: { txSig },
      create: {
        mint: mint as string,
        txSig,
        slot: BigInt(slot),
        blockTime: BigInt(blockTime),
        isBuy: isBuy as boolean,
        userWallet: user as string,
        solAmount: sol,
        tokenAmount: tok,
        protocolFee: BigInt(protocolFee as string),
        creatorFee: BigInt(creatorFee as string),
      },
      update: {},
    });

    // Update token stats
    await prisma.token.update({
      where: { mint: mint as string },
      data: {
        realSolRaised: BigInt(realSolRaised as string),
        realTokensSold: BigInt(realTokensSold as string),
        currentPriceLamports: price,
        virtualSolReserves: BigInt(virtualSolReserves as string),
        virtualTokenReserves: BigInt(virtualTokenReserves as string),
        tradeCount: { increment: 1 },
        volume24hLamports: { increment: sol },
      },
    });

    // Update candles
    await updateCandles({
      mint: mint as string,
      blockTime: BigInt(blockTime),
      solAmount: sol,
      tokenAmount: tok,
      isBuy: isBuy as boolean,
    });

    const tradePayload = {
      mint, txSig, slot, blockTime,
      isBuy, userWallet: user,
      solAmount: sol.toString(), tokenAmount: tok.toString(),
      protocolFee: (protocolFee as string), creatorFee: (creatorFee as string),
      currentPrice: price.toString(),
    };

    // Broadcast via Redis pub/sub and direct WS
    await publish(`trade:${mint as string}`, tradePayload);
    broadcastTrade(mint as string, tradePayload);

    console.log(
      `[Indexer] Trade ${isBuy ? "BUY" : "SELL"}: ${mint as string} | sol=${(sol / 1_000_000_000n).toString()} | tx=${txSig.slice(0, 8)}`
    );
  } catch (err) {
    console.error("[Indexer] handleTrade error:", err);
  }
}

async function handleGraduation(data: Record<string, unknown>) {
  const { mint, ammPool, finalSolRaised, finalTokensSold, slot } = data;
  if (!mint) return;

  try {
    await prisma.token.update({
      where: { mint: mint as string },
      data: {
        status: "GRADUATED",
        graduatedAt: new Date(),
        graduatedAtSlot: BigInt(slot as string ?? "0"),
        ammPool: ammPool as string,
        realSolRaised: BigInt(finalSolRaised as string),
        realTokensSold: BigInt(finalTokensSold as string),
      },
    });

    await publish(`graduation:${mint as string}`, { mint });
    broadcastGraduation(mint as string);

    console.log(`[Indexer] Token graduated: ${mint as string} → AMM ${ammPool as string}`);
  } catch (err) {
    console.error("[Indexer] handleGraduation error:", err);
  }
}

let subscriptionId: number | null = null;
let retryDelay = 1000;
const MAX_RETRY_DELAY = 60_000;

export async function startIndexer(): Promise<void> {
  console.log(`[Indexer] Starting for program ${PROGRAM_ID.toBase58()}`);
  console.log(`[Indexer] RPC: ${RPC_URL}`);

  connect();
}

function connect() {
  const connection = new Connection(RPC_URL, {
    wsEndpoint: WS_URL,
    commitment: (process.env.SOLANA_COMMITMENT as anchor.web3.Commitment) || "confirmed",
  });

  const filter: LogsFilter = { mentions: [PROGRAM_ID.toBase58()] };

  connection.onLogs(
    filter,
    async (logs, ctx) => {
      if (logs.err) return; // Skip failed txs

      const { signature, slot } = ctx;

      // Get block time for this slot
      let blockTime = Math.floor(Date.now() / 1000);
      try {
        const bt = await connection.getBlockTime(slot);
        if (bt) blockTime = bt;
      } catch {
        // Use current time as fallback
      }

      // Parse "Program data: <base64>" lines
      for (const log of logs.logs) {
        if (!log.startsWith("Program data: ")) continue;
        const b64 = log.slice("Program data: ".length).trim();
        const event = decodeEvent(b64);
        if (!event) continue;

        switch (event.name) {
          case "TokenCreatedEvent":
            await handleTokenCreated(event.data, signature);
            break;
          case "TradeEvent":
            await handleTrade(event.data, signature, blockTime, slot);
            break;
          case "GraduationEvent":
            await handleGraduation(event.data);
            break;
        }
      }
    },
    "confirmed"
  ).then((id) => {
    subscriptionId = id;
    retryDelay = 1000; // Reset on success
    console.log(`[Indexer] Subscribed (id=${id})`);
  }).catch((err) => {
    console.error("[Indexer] Subscription failed:", err.message);
    scheduleReconnect();
  });
}

function scheduleReconnect() {
  console.log(`[Indexer] Reconnecting in ${retryDelay}ms...`);
  setTimeout(() => {
    retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY);
    connect();
  }, retryDelay);
}
