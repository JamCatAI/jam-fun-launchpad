import { PublicKey } from "@solana/web3.js";
import {
  LAUNCHPAD_PROGRAM_ID,
  AMM_PROGRAM_ID,
  GLOBAL_CONFIG_SEED,
  TOKEN_STATE_SEED,
  SOL_VAULT_SEED,
  AMM_POOL_SEED,
  AMM_SOL_VAULT_SEED,
} from "./constants.js";

export function findGlobalConfig(): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(GLOBAL_CONFIG_SEED)],
    LAUNCHPAD_PROGRAM_ID
  );
}

export function findTokenState(mint: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(TOKEN_STATE_SEED), mint.toBuffer()],
    LAUNCHPAD_PROGRAM_ID
  );
}

export function findSolVault(mint: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(SOL_VAULT_SEED), mint.toBuffer()],
    LAUNCHPAD_PROGRAM_ID
  );
}

export function findAmmPool(mint: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(AMM_POOL_SEED), mint.toBuffer()],
    AMM_PROGRAM_ID
  );
}

export function findAmmSolVault(mint: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(AMM_SOL_VAULT_SEED), mint.toBuffer()],
    AMM_PROGRAM_ID
  );
}
