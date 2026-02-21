import { Suspense } from "react";
import Link from "next/link";
import { getTokens, type TokenSort } from "@/lib/api";
import { TokenCard } from "@/components/token/TokenCard";

const TABS: { label: string; value: TokenSort }[] = [
  { label: "Trending", value: "trending" },
  { label: "New", value: "new" },
  { label: "Graduating", value: "graduating" },
  { label: "Graduated", value: "graduated" },
];

interface HomeProps {
  searchParams: Promise<{ sort?: string; search?: string }>;
}

async function TokenList({
  sort,
  search,
}: {
  sort: TokenSort;
  search?: string;
}) {
  let tokens = [];
  try {
    tokens = await getTokens({ sort, limit: 24, search });
  } catch {
    tokens = [];
  }

  if (tokens.length === 0) {
    return (
      <div className="col-span-full text-center py-16 text-jam-muted">
        <p className="text-4xl mb-4">🎵</p>
        <p>No tokens yet.</p>
        <Link href="/create" className="btn-primary inline-block mt-4">
          Create the first one
        </Link>
      </div>
    );
  }

  return (
    <>
      {tokens.map((token) => (
        <TokenCard key={token.mint} token={token} />
      ))}
    </>
  );
}

export default async function HomePage({ searchParams }: HomeProps) {
  const params = await searchParams;
  const sort = (params.sort as TokenSort) || "new";
  const search = params.search;

  return (
    <div className="space-y-6">
      {/* Hero */}
      <div className="text-center py-8">
        <h1 className="text-4xl font-bold mb-2">
          <span className="text-jam-primary">jam</span>.fun
        </h1>
        <p className="text-jam-muted">
          Launch and trade Solana tokens on a bonding curve. Fair. Transparent.
          Anti-rug.
        </p>
        <div className="mt-4 flex justify-center gap-3">
          <Link href="/create" className="btn-primary">
            + Create Token
          </Link>
          <a
            href="https://github.com/JamCatAI/jam-fun-launchpad"
            target="_blank"
            rel="noreferrer"
            className="btn-secondary"
          >
            GitHub
          </a>
        </div>
      </div>

      {/* Search */}
      <form className="max-w-md mx-auto">
        <input
          type="search"
          name="search"
          defaultValue={search}
          placeholder="Search tokens by name or symbol…"
          className="w-full bg-jam-surface border border-jam-border rounded-lg px-4 py-2 text-sm focus:outline-none focus:border-jam-primary"
        />
      </form>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-jam-border">
        {TABS.map((tab) => (
          <Link
            key={tab.value}
            href={`/?sort=${tab.value}${search ? `&search=${search}` : ""}`}
            className={`px-4 py-2 text-sm transition-colors ${
              sort === tab.value
                ? "text-jam-primary border-b-2 border-jam-primary"
                : "text-jam-muted hover:text-jam-text"
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      {/* Token Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        <Suspense
          fallback={
            <>
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="card animate-pulse h-40 bg-jam-surface"
                />
              ))}
            </>
          }
        >
          <TokenList sort={sort} search={search} />
        </Suspense>
      </div>
    </div>
  );
}
