const VAULT_PREFIX = "vault/";

/** Documents under `vault/` are the vault: they are always part of the memory a bot is given. */
export function isVaultPath(path: string): boolean {
  return path.startsWith(VAULT_PREFIX);
}

/** The path a document has once it is in the vault, or out of it. */
export function withVaultPath(path: string, inVault: boolean): string {
  if (isVaultPath(path) === inVault) return path;
  return inVault ? `${VAULT_PREFIX}${path}` : path.slice(VAULT_PREFIX.length);
}
