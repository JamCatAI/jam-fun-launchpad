import { PublicKey } from "@solana/web3.js";

export const LAUNCHPAD_PROGRAM_ID = new PublicKey(
  "JamLP11111111111111111111111111111111111111"
);

export const AMM_PROGRAM_ID = new PublicKey(
  "JamAMM1111111111111111111111111111111111111"
);

export const GLOBAL_CONFIG_SEED = "global_config";
export const TOKEN_STATE_SEED = "token";
export const SOL_VAULT_SEED = "sol_vault";
export const AMM_POOL_SEED = "pool";
export const AMM_SOL_VAULT_SEED = "pool_sol_vault";
export const AMM_TOKEN_VAULT_SEED = "pool_token_vault";

export const GRADUATION_THRESHOLD_SOL = 85; // SOL
export const DEFAULT_PROTOCOL_FEE_BPS = 100; // 1%
export const DEFAULT_CREATOR_FEE_BPS = 100;  // 1%
export const DEFAULT_AMM_FEE_BPS = 30;        // 0.3%
