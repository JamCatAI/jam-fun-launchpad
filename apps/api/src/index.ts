import "dotenv/config";
import Fastify from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";

import { tokenRoutes } from "./routes/tokens.js";
import { tradeRoutes } from "./routes/trades.js";
import { candleRoutes } from "./routes/candles.js";
import { registerWebSocket } from "./ws/server.js";
import { startIndexer } from "./indexer/worker.js";

const PORT = parseInt(process.env.PORT || "3001", 10);
const CORS_ORIGIN = process.env.CORS_ORIGIN || "http://localhost:3000";

async function main() {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL || "info",
      transport:
        process.env.NODE_ENV !== "production"
          ? { target: "pino-pretty", options: { colorize: true } }
          : undefined,
    },
  });

  // Plugins
  await app.register(cors, {
    origin: CORS_ORIGIN,
    methods: ["GET", "POST", "OPTIONS"],
  });
  await app.register(websocket);

  // Health
  app.get("/health", async () => ({
    status: "ok",
    ts: Date.now(),
    cluster: process.env.SOLANA_CLUSTER || "devnet",
  }));

  // Routes
  await app.register(tokenRoutes);
  await app.register(tradeRoutes);
  await app.register(candleRoutes);

  // WebSocket
  await registerWebSocket(app);

  // Start
  await app.listen({ port: PORT, host: "0.0.0.0" });
  console.log(`jam.fun API listening on :${PORT}`);

  // Start indexer (non-blocking)
  startIndexer().catch((err) => {
    console.error("[Indexer] Fatal startup error:", err);
  });
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
