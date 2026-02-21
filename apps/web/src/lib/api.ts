const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

export interface TokenListItem {
  id: string;
  mint: string;
  name: string;
  symbol: string;
  metadataUri: string;
  imageUri?: string;
  creator: string;
  status: "CURVE" | "GRADUATED";
  createdAt: string;
  graduatedAt?: string;
  realSolRaised: string; // BigInt serialized as string
  realTokensSold: string;
  currentPriceLamports: string;
  volume24hLamports?: string;
  tradeCount?: number;
  holderCount?: number;
}

export interface TradeRecord {
  id: string;
  txSig: string;
  slot: string;
  blockTime: string;
  isBuy: boolean;
  userWallet: string;
  solAmount: string;
  tokenAmount: string;
  protocolFee: string;
  creatorFee: string;
}

export interface CandleRecord {
  openTime: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
  count: number;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`API error ${res.status}: ${err}`);
  }
  return res.json() as Promise<T>;
}

export type TokenSort = "trending" | "new" | "graduating" | "graduated";

export interface GetTokensOptions {
  sort?: TokenSort;
  limit?: number;
  offset?: number;
  search?: string;
}

export function getTokens(opts: GetTokensOptions = {}): Promise<TokenListItem[]> {
  const params = new URLSearchParams();
  if (opts.sort) params.set("sort", opts.sort);
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.offset) params.set("offset", String(opts.offset));
  if (opts.search) params.set("search", opts.search);
  return apiFetch<TokenListItem[]>(`/tokens?${params}`);
}

export function getToken(mint: string): Promise<TokenListItem> {
  return apiFetch<TokenListItem>(`/tokens/${mint}`);
}

export function getTrades(
  mint: string,
  limit = 50,
  offset = 0
): Promise<TradeRecord[]> {
  return apiFetch<TradeRecord[]>(
    `/tokens/${mint}/trades?limit=${limit}&offset=${offset}`
  );
}

export function getCandles(
  mint: string,
  tf: "1m" | "5m" | "1h" = "5m",
  limit = 200
): Promise<CandleRecord[]> {
  return apiFetch<CandleRecord[]>(
    `/tokens/${mint}/candles?tf=${tf}&limit=${limit}`
  );
}
