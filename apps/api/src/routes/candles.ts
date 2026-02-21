import type { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma.js";

interface CandlesQuery {
  tf?: "1m" | "5m" | "1h";
  limit?: string;
}

function serializeCandle(c: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(c).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])
  );
}

export async function candleRoutes(app: FastifyInstance) {
  app.get<{ Params: { mint: string }; Querystring: CandlesQuery }>(
    "/tokens/:mint/candles",
    async (req, reply) => {
      const { mint } = req.params;
      const tf = req.query.tf ?? "5m";
      const limit = Math.min(500, parseInt(req.query.limit ?? "200", 10));

      const candles = await prisma.candle.findMany({
        where: { mint, timeframe: tf },
        orderBy: { openTime: "asc" },
        take: limit,
        select: {
          openTime: true,
          open: true,
          high: true,
          low: true,
          close: true,
          volume: true,
          count: true,
        },
      });

      return reply.send(candles.map(serializeCandle));
    }
  );
}
