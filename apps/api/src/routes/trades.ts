import type { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma.js";

interface TradesQuery {
  limit?: string;
  offset?: string;
}

function serializeTrade(t: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(t).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])
  );
}

export async function tradeRoutes(app: FastifyInstance) {
  app.get<{ Params: { mint: string }; Querystring: TradesQuery }>(
    "/tokens/:mint/trades",
    async (req, reply) => {
      const { mint } = req.params;
      const take = Math.min(200, parseInt(req.query.limit ?? "50", 10));
      const skip = parseInt(req.query.offset ?? "0", 10);

      const trades = await prisma.trade.findMany({
        where: { mint },
        orderBy: { blockTime: "desc" },
        take,
        skip,
        select: {
          id: true,
          txSig: true,
          slot: true,
          blockTime: true,
          isBuy: true,
          userWallet: true,
          solAmount: true,
          tokenAmount: true,
          protocolFee: true,
          creatorFee: true,
          createdAt: true,
        },
      });

      return reply.send(trades.map(serializeTrade));
    }
  );
}
