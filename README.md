# jam.fun — Solana Token Launchpad

A production-ready, open-source Solana token launchpad with bonding-curve launch and graduation to AMM. Built from scratch with security and transparency as first-class concerns.

## Architecture

```
jam-fun-launchpad/
├── programs/
│   ├── jam_launchpad/          Anchor program: bonding curve + creation + fees + graduation
│   └── jam_amm/                Anchor program: constant-product AMM (x*y=k)
├── packages/
│   └── sdk/                    TypeScript SDK: quotes, tx builders, state decoders
├── apps/
│   ├── web/                    Next.js 15 frontend (App Router)
│   └── api/                    Node.js REST + WebSocket + indexer
├── tests/                      Anchor integration tests
├── Anchor.toml
├── Cargo.toml                  Rust workspace
├── docker-compose.yml          Postgres + Redis for local dev
└── pnpm-workspace.yaml
```

### On-Chain Architecture

```
 User Wallet
     │
     ▼
┌─────────────────────────────────────────────────────────┐
│                  jam_launchpad program                    │
│                                                           │
│  GlobalConfig PDA  ←──────────── Admin                   │
│  [protocol_fee_bps, graduation_threshold, treasury]       │
│                                                           │
│  TokenState PDA (per mint)                               │
│  [curve_params, real_sol_raised, real_tokens_sold, status]│
│                                                           │
│  SOL Vault PDA (per mint)  ← holds raised SOL            │
│  Mint (Token-2022)         ← authority = TokenState PDA  │
│                                                           │
│  Bonding Curve: virtual constant product                  │
│  k = (v_sol + real_sol) * (v_token - real_tokens_sold)   │
└──────────────────────────┬──────────────────────────────┘
                           │ graduation CPI
                           ▼
┌─────────────────────────────────────────────────────────┐
│                     jam_amm program                       │
│                                                           │
│  Pool PDA (per mint)                                     │
│  [sol_reserve, token_reserve, fee_bps]                   │
│                                                           │
│  SOL Vault PDA    Token Vault ATA                        │
│  x * y = k  (constant product swap)                      │
└─────────────────────────────────────────────────────────┘
```

### Bonding Curve Math

**Model**: Virtual Constant Product

```
k = (v_sol) * (v_token)          [fixed at launch]

Effective reserves at time t:
  eff_sol   = v_sol   + real_sol_raised
  eff_token = v_token - real_tokens_sold

Buy:  tokens_out = eff_token * sol_in  / (eff_sol   + sol_in)
Sell: sol_out    = eff_sol   * tok_in  / (eff_token + tok_in)

Default params:
  v_sol   = 30 SOL        → initial price ≈ 0.000000028 SOL/token
  v_token = 1.073B tokens
  curve_supply = 793.1M tokens on curve
```

**Fees** (taken from input before swap):
```
total_fee_bps = protocol_fee_bps + creator_fee_bps   (default: 1% + 1% = 2%)
fee = input * total_fee_bps / 10000
effective_input = input - fee
```

**Graduation**: when `real_sol_raised >= graduation_threshold` (default 85 SOL), anyone can call `graduate()` to freeze the curve and transfer reserves to the AMM pool.

---

## Prerequisites

| Tool | Version | Install |
|------|---------|---------|
| Node.js | ≥ 22 | [nvm](https://github.com/nvm-sh/nvm) |
| pnpm | ≥ 9 | `npm i -g pnpm` |
| Rust | stable | `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \| sh` |
| Anchor CLI | 0.30.1 | `cargo install --git https://github.com/coral-xyz/anchor anchor-cli --tag v0.30.1` |
| Solana CLI | ≥ 1.18 | [solana.com/cli](https://docs.solana.com/cli/install-solana-cli-tools) |
| Docker + Compose | latest | [docker.com](https://docs.docker.com/get-docker/) |

---

## Quick Start (Local)

### 1. Clone and install

```bash
git clone https://github.com/JamCatAI/jam-fun-launchpad.git
cd jam-fun-launchpad
pnpm install
```

### 2. Start local services

```bash
# Postgres + Redis
docker compose up -d

# Wait for postgres to be ready, then migrate
pnpm db:migrate
```

### 3. Build Anchor programs

```bash
# Generate a local keypair if you don't have one
solana-keygen new --no-passphrase -o ~/.config/solana/id.json

# Build programs (generates IDL in target/)
anchor build
```

### 4. Start local validator and deploy

```bash
# Start validator in background
solana-test-validator &

# Deploy programs
anchor deploy --provider.cluster localnet

# Note the deployed program IDs and update Anchor.toml + .env files
```

### 5. Configure environment

```bash
cp apps/web/.env.example apps/web/.env.local
cp apps/api/.env.example apps/api/.env
# Edit .env files with your deployed program IDs and RPC URLs
```

### 6. Run the stack

```bash
# All apps in parallel
pnpm dev

# Or individually:
pnpm --filter web dev       # http://localhost:3000
pnpm --filter api dev       # http://localhost:3001
```

### 7. Seed with example tokens

```bash
# Coming soon: seed script
# node scripts/seed.ts
```

---

## Running Tests

### Anchor (Rust) unit tests

```bash
# Math tests (no validator needed)
cargo test -p jam_launchpad
cargo test -p jam_amm
```

### Anchor integration tests

```bash
# Requires local validator running
pnpm anchor:test
# or: anchor test
```

The integration tests cover:
- ✅ Token creation (Token-2022)
- ✅ Buy + sell roundtrip with fees
- ✅ Slippage rejection
- ✅ Graduation boundary (triggers exactly once)
- ✅ Curve frozen after graduation

### SDK unit tests

```bash
pnpm --filter @jam-fun/sdk test
```

---

## Deploying to Devnet

```bash
# Switch cluster
solana config set --url devnet

# Airdrop SOL for deploy fees
solana airdrop 4

# Build + deploy
anchor build
anchor deploy --provider.cluster devnet

# Update program IDs in:
# - Anchor.toml  [programs.devnet]
# - apps/web/.env.local
# - apps/api/.env
# - packages/sdk/src/constants.ts
```

---

## API Reference

### REST

| Method | Path | Description |
|--------|------|-------------|
| GET | `/tokens` | List tokens. Query: `sort=trending\|new\|graduating\|graduated`, `limit`, `offset`, `search` |
| GET | `/tokens/:mint` | Single token detail |
| GET | `/tokens/:mint/trades` | Trade history. Query: `limit`, `offset` |
| GET | `/tokens/:mint/candles` | OHLCV candles. Query: `tf=1m\|5m\|1h`, `limit` |
| GET | `/health` | Health check |

### WebSocket

Connect to `ws://host/ws`

**Subscribe:**
```json
{ "action": "subscribe", "mint": "mint_address_or_global" }
```

**Trade event:**
```json
{
  "type": "trade",
  "trade": {
    "mint": "...",
    "isBuy": true,
    "solAmount": "1000000000",
    "tokenAmount": "35000000000",
    "userWallet": "..."
  }
}
```

---

## Security Notes

### Mint Authority
- After `create_token`, the mint's authority is set to the `TokenState` PDA (seed: `["token", mint]`).
- Only the launchpad program can mint new tokens (via `buy` instruction).
- Freeze authority is also set to the PDA; it is **not used** in v1 (no account freezing).
- After graduation, no further minting is possible (curve status = `GRADUATED`, `buy` instruction reverts with `CurveFrozen`).

### Program Safety
- All arithmetic uses `checked_*` or `u128` to prevent overflow/underflow.
- PDAs are strictly validated with `seeds` and `bump` constraints.
- Account ownership validated by Anchor framework.
- Only SPL Token or Token-2022 programs accepted (validated in constraints).
- No arbitrary signer or writable account injection possible.

### Fee Transparency
- All fees are computed and emitted in `TradeEvent` logs.
- Protocol fee goes to `GlobalConfig.treasury`.
- Creator fee is tracked separately.
- Fee bps are stored in `GlobalConfig` and `TokenState` — immutable after creation (creator fee is set once on `create_token`).

### Known Limitations (v1)
1. Creator fee distribution: in v1, creator fees are collected in treasury. A separate `claim_creator_fee` instruction should be added for multi-recipient splitting.
2. AMM liquidity is locked (no `add_liquidity` / `remove_liquidity` in v1). This is intentional — it makes the AMM deterministic.
3. Metaplex metadata integration is feature-flagged but not wired in v1 (Token-2022 metadata extensions are used by default).
4. The indexer uses websocket subscription which can miss events during disconnects. For production, add a polling fallback at finalized commitment.
5. No on-chain rate limiting. Backend rate limiting is applied in the API layer only.

---

## Project Structure Detail

```
programs/jam_launchpad/src/
├── lib.rs              Entry point, program macro
├── error.rs            Custom error codes
├── curve.rs            Bonding curve math (pure functions + tests)
├── state/mod.rs        Account types: GlobalConfig, TokenState, Events
└── instructions/
    ├── initialize.rs   One-time admin setup
    ├── update_config.rs Admin config updates
    ├── create_token.rs Token creation + optional dev buy
    ├── buy.rs          Buy from bonding curve
    ├── sell.rs         Sell to bonding curve
    └── graduate.rs     Trigger graduation → AMM

programs/jam_amm/src/
├── lib.rs
├── error.rs
├── math.rs             x*y=k math + invariant check
├── state/mod.rs        Pool account + events
└── instructions/
    ├── create_pool.rs  Create AMM pool
    ├── seed_pool.rs    Seed initial liquidity
    └── swap.rs         SOL↔Token swaps

packages/sdk/src/
├── curve.ts            TS mirror of curve math (uses BigInt)
├── amm.ts              TS mirror of AMM math
├── constants.ts        Program IDs, seeds, defaults
├── pda.ts              PDA derivation helpers
├── state.ts            Account fetcher/decoders
├── ipfs.ts             Pluggable IPFS adapters (Local + Pinata)
└── transactions/
    ├── createToken.ts  Build create_token tx
    └── trade.ts        Build buy/sell txs

apps/api/src/
├── index.ts            Fastify server
├── lib/                Prisma + Redis clients
├── routes/             REST handlers
├── ws/                 WebSocket server
└── indexer/            Solana event subscriber + candle builder

apps/web/src/
├── app/                Next.js App Router pages
├── components/
│   ├── Navbar.tsx
│   ├── token/          TokenCard
│   └── trading/        TradingPanel, TradesTable, PriceChart
├── hooks/              useProgram, useTokenTrades
├── lib/                api client, formatters
└── providers/          WalletProvider
```

---

## Contributing

1. Fork the repo
2. Create a feature branch: `git checkout -b feat/my-feature`
3. Run tests: `pnpm test && pnpm anchor:test`
4. Submit a PR

## License

MIT — see [LICENSE](LICENSE)
