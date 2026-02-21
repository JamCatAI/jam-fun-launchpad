import Redis from "ioredis";

const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

export const redis = new Redis(REDIS_URL, {
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  lazyConnect: true,
});

redis.on("error", (err) => {
  if (process.env.NODE_ENV !== "test") {
    console.error("[Redis] connection error:", err.message);
  }
});

/** Cache get with JSON deserialization. */
export async function cacheGet<T>(key: string): Promise<T | null> {
  try {
    const val = await redis.get(key);
    if (!val) return null;
    return JSON.parse(val) as T;
  } catch {
    return null;
  }
}

/** Cache set with TTL (seconds). */
export async function cacheSet(key: string, value: unknown, ttlSeconds = 30): Promise<void> {
  try {
    await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch (err) {
    console.warn("[Redis] cacheSet failed:", err);
  }
}

/** Publish a message to a channel. */
export async function publish(channel: string, data: unknown): Promise<void> {
  try {
    await redis.publish(channel, JSON.stringify(data));
  } catch (err) {
    console.warn("[Redis] publish failed:", err);
  }
}
