import type { SequenceChannel } from "@althius/contracts";
import type { MatrixConfig, MatrixNetwork } from "./client.js";
import { MATRIX_NETWORKS } from "./client.js";

/** The channels a bridge serves; e-mail is not one of them. */
export const CHANNEL_NETWORK: Partial<Record<SequenceChannel, MatrixNetwork>> = {
  whatsapp: "whatsapp",
  linkedin: "linkedin",
};

/** The channels a person can connect through the bridges this deployment has. */
export function matrixChannels(config: MatrixConfig): SequenceChannel[] {
  return (Object.entries(CHANNEL_NETWORK) as [SequenceChannel, MatrixNetwork][])
    .filter(([, network]) => config.bridges[network])
    .map(([channel]) => channel);
}

/**
 * The Matrix server and bridges of the deployment, from the environment; undefined while the server or the token is
 * missing, which leaves the integration off. Each bridge needs its address and its provisioning secret.
 */
export function matrixConfigFromEnv(
  env: Record<string, string | undefined>,
): MatrixConfig | undefined {
  const homeserverUrl = env.MATRIX_HOMESERVER_URL?.trim();
  const asToken = env.MATRIX_AS_TOKEN?.trim();
  if (!homeserverUrl || !asToken) return undefined;
  const bridges: MatrixConfig["bridges"] = {};
  for (const network of MATRIX_NETWORKS) {
    const key = `MATRIX_BRIDGE_${network.toUpperCase()}`;
    const url = env[`${key}_URL`]?.trim();
    const secret = env[`${key}_SECRET`]?.trim();
    if (url && secret) bridges[network] = { url, secret };
  }
  return {
    homeserverUrl,
    serverName: env.MATRIX_SERVER_NAME?.trim() || "althius.local",
    asToken,
    ...(env.MATRIX_HS_TOKEN?.trim() ? { hsToken: env.MATRIX_HS_TOKEN.trim() } : {}),
    bridges,
  };
}
