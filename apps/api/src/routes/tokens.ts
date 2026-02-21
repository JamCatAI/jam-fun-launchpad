import type { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma.js";
import { cacheGet, cacheSet } from "../lib/redis.js";

interface TokensQuery {
  sort?: "trending" | "new" | "graduating" | "graduated";
  limit?: string;
  offset?: string;
  search?: string;
}

// Serialise BigInt fields to strings for JSON
function serializeToken(t: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(t).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])
  );
}

export async function tokenRoutes(app: FastifyInstance) {
  // GET /tokens
  app.get<{ Querystring: TokensQuery }>("/tokens", async (req, reply) => {
    const { sort = "new", limit = "24", offset = "0", search } = req.query;
    const take = Math.min(100, parseInt(limit, 10) || 24);
    const skip = parseInt(offset, 10) || 0;

    const cacheKey = `tokens:${sort}:${take}:${skip}:${search ?? ""}`;
    const cached = await cacheGet<unknown[]>(cacheKey);
    if (cached) return reply.send(cached);

    const where = search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" as const } },
            { symbol: { contains: search, mode: "insensitive" as const } },
            { mint: { contains: search } },
          ],
        }
      : undefined;

    const statusFilter =
      sort === "graduated" ? { status: "GRADUATED" as const } : { status: "CURVE" as const };

    const baseWhere = sort === "graduated"
      ? { ...where, ...statusFilter }
      : sort === "graduating"
      ? { ...where, status: "CURVE" as const }
      : sort === "new"
      ? { ...where, status: "CURVE" as const }
      : { ...where }; // trending: all

    let orderBy: Record<string, unknown>[];
    switch (sort) {
      case "trending":
        orderBy = [{ tradeCount: "desc" }, { createdAt: "desc" }];
        break;
      case "graduating":
        orderBy = [{ realSolRaised: "desc" }];
        break;
      case "graduated":
        orderBy = [{ graduatedAt: "desc" }];
        break;
      default: // new
        orderBy = [{ createdAt: "desc" }];
    }

    const tokens = await prisma.token.findMany({
      where: baseWhere,
      orderBy,
      take,
      skip,
      select: {
        id: true,
        mint: true,
        name: true,
        symbol: true,
        metadataUri: true,
        imageUri: true,
        creator: true,
        status: true,
        createdAt: true,
        graduatedAt: true,
        realSolRaised: true,
        realTokensSold: true,
        currentPriceLamports: true,
        volume24hLamports: true,
        tradeCount: true,
        holderCount: true,
      },
    });

    const result = tokens.map(serializeToken);
    await cacheSet(cacheKey, result, 10); // 10s cache
    return reply.send(result);
  });

  // GET /tokens/:mint
  app.get<{ Params: { mint: string } }>("/tokens/:mint", async (req, reply) => {
    const { mint } = req.params;
    const cacheKey = `token:${mint}`;

    const cached = await cacheGet(cacheKey);
    if (cached) return reply.send(cached);

    const token = await prisma.token.findUnique({
      where: { mint },
      include: { _count: { select: { trades: true } } },
    });

    if (!token) {
      return reply.status(404).send({ error: "Token not found" });
    }

    const result = serializeToken({ ...token, tradeCount: token._count.trades });
    await cacheSet(cacheKey, result, 5);
    return reply.send(result);
  });
}
