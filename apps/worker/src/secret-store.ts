import type { RealtimeFanout, SecretStore } from "@althius/adapter-kit";
import { createSecretStore } from "@althius/adapters";
import { resolveEncryptionKey } from "@althius/core";

/** Worker composition without starting job hosts or database connections. */
export async function createWorkerSecretStore(
  source: NodeJS.ProcessEnv,
  realtime?: RealtimeFanout,
): Promise<SecretStore> {
  const store = createSecretStore(resolveEncryptionKey(source), source, realtime);
  await store.start();
  return store;
}
