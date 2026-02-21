/**
 * WebSocket server for real-time trade streams.
 *
 * Protocol:
 *   Client → Server: { "action": "subscribe",   "mint": "<mint_or_global>" }
 *   Client → Server: { "action": "unsubscribe",  "mint": "<mint_or_global>" }
 *   Server → Client: { "type": "trade", "trade": TradePayload }
 *   Server → Client: { "type": "graduation", "mint": "..." }
 *   Server → Client: { "type": "error", "message": "..." }
 */

import type { FastifyInstance } from "fastify";
import type { WebSocket } from "@fastify/websocket";
import Redis from "ioredis";
import { prisma } from "../lib/prisma.js";

const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

// Pub/sub subscriber (separate connection from the main redis client)
const subscriber = new Redis(REDIS_URL, { lazyConnect: true });

subscriber.on("error", (err) => {
  console.error("[WS subscriber] Redis error:", err.message);
});

// Map: channel → Set of connected WebSocket clients
const subscriptions = new Map<string, Set<WebSocket>>();

function broadcast(channel: string, data: unknown) {
  const clients = subscriptions.get(channel);
  if (!clients) return;
  const msg = JSON.stringify(data);
  for (const ws of clients) {
    try {
      if (ws.readyState === ws.OPEN) {
        ws.send(msg);
      }
    } catch {
      // Client disconnected
    }
  }
}

async function startPubSub() {
  try {
    await subscriber.connect();
    await subscriber.psubscribe("trade:*", "graduation:*");

    subscriber.on("pmessage", (_pattern, channel, message) => {
      try {
        const data = JSON.parse(message);
        if (channel.startsWith("trade:")) {
          const mint = channel.slice(6);
          broadcast(`mint:${mint}`, { type: "trade", trade: data });
          broadcast("global", { type: "trade", trade: data });
        } else if (channel.startsWith("graduation:")) {
          const mint = channel.slice(11);
          broadcast(`mint:${mint}`, { type: "graduation", mint });
          broadcast("global", { type: "graduation", mint });
        }
      } catch {
        // Ignore parse errors
      }
    });
  } catch (err) {
    console.warn("[WS] Redis pub/sub unavailable:", err);
    // Fall back to direct broadcast from indexer in same process
  }
}

export function broadcastTrade(mint: string, trade: unknown) {
  broadcast(`mint:${mint}`, { type: "trade", trade });
  broadcast("global", { type: "trade", trade });
}

export function broadcastGraduation(mint: string) {
  broadcast(`mint:${mint}`, { type: "graduation", mint });
  broadcast("global", { type: "graduation", mint });
}

export async function registerWebSocket(app: FastifyInstance) {
  await startPubSub();

  app.get("/ws", { websocket: true }, (socket, _req) => {
    const clientSubs = new Set<string>();

    socket.on("message", async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          action?: string;
          mint?: string;
        };

        if (!msg.action) return;

        if (msg.action === "subscribe" && msg.mint) {
          const channel = msg.mint === "global" ? "global" : `mint:${msg.mint}`;
          clientSubs.add(channel);
          if (!subscriptions.has(channel)) {
            subscriptions.set(channel, new Set());
          }
          subscriptions.get(channel)!.add(socket);

          // Send recent trade history on subscribe
          if (msg.mint !== "global") {
            try {
              const recentTrades = await prisma.trade.findMany({
                where: { mint: msg.mint },
                orderBy: { blockTime: "desc" },
                take: 50,
              });
              socket.send(
                JSON.stringify({
                  type: "history",
                  trades: recentTrades.map((t) =>
                    Object.fromEntries(
                      Object.entries(t).map(([k, v]) => [
                        k,
                        typeof v === "bigint" ? v.toString() : v,
                      ])
                    )
                  ),
                })
              );
            } catch {
              // DB not available
            }
          }

          socket.send(JSON.stringify({ type: "subscribed", channel }));
        }

        if (msg.action === "unsubscribe" && msg.mint) {
          const channel = msg.mint === "global" ? "global" : `mint:${msg.mint}`;
          clientSubs.delete(channel);
          subscriptions.get(channel)?.delete(socket);
        }
      } catch {
        socket.send(JSON.stringify({ type: "error", message: "Invalid JSON" }));
      }
    });

    socket.on("close", () => {
      for (const channel of clientSubs) {
        subscriptions.get(channel)?.delete(socket);
      }
      clientSubs.clear();
    });

    socket.on("error", () => {
      for (const channel of clientSubs) {
        subscriptions.get(channel)?.delete(socket);
      }
    });
  });
}
