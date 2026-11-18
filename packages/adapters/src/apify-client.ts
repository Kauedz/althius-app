import { getLogger } from "@althius/logging";
import { EnrichmentCallError } from "./enrichment.js";

export const APIFY_BASE_URL = "https://api.apify.com/v2";

/** What one run may cost at most, in US dollars, whatever the actor decides to do. */
export const APIFY_MAX_CHARGE_PER_RUN_USD = 0.25;

/** A run that does not finish within this is dropped, and the next actor is tried. */
export const APIFY_DEFAULT_TIMEOUT_SECONDS = 40;

const OUT_OF_BALANCE_ERROR = /usage|limit|credit|payment|budget|insufficient/i;

/**
 * Runs one actor and returns the rows it produced. The call waits for the run to finish (`run-sync-get-dataset-items`),
 * so it needs no polling and no library. Failures throw `EnrichmentCallError`: a refusal for payment or a usage limit
 * is `out_of_balance` (the operator's account needs attention and asking again cannot help), a rejected key is
 * `not_configured`, and anything else is `unavailable`, which only costs the next actor a turn.
 */
export async function runApifyActor(input: {
  token: string;
  actorId: string;
  input: Record<string, unknown>;
  timeoutSeconds?: number;
  maxChargeUsd?: number;
  build?: string;
  memoryMbytes?: number;
  fetcher?: typeof fetch;
}): Promise<unknown[]> {
  const timeoutSeconds = input.timeoutSeconds ?? APIFY_DEFAULT_TIMEOUT_SECONDS;
  const query = new URLSearchParams({
    timeout: String(timeoutSeconds),
    maxTotalChargeUsd: String(input.maxChargeUsd ?? APIFY_MAX_CHARGE_PER_RUN_USD),
    format: "json",
    clean: "true",
    ...(input.build ? { build: input.build } : {}),
    ...(input.memoryMbytes && Number.isFinite(input.memoryMbytes) && input.memoryMbytes > 0
      ? { memory: String(Math.round(input.memoryMbytes)) }
      : {}),
  });
  const url = `${APIFY_BASE_URL}/acts/${encodeURIComponent(input.actorId)}/run-sync-get-dataset-items?${query}`;
  let response: Response;
  try {
    response = await (input.fetcher ?? fetch)(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        authorization: `Bearer ${input.token}`,
      },
      body: JSON.stringify(input.input),
      signal: AbortSignal.timeout((timeoutSeconds + 10) * 1000),
    });
  } catch (error) {
    getLogger().warn("apify run network error", {
      actor: input.actorId,
      name: error instanceof Error ? error.name : "unknown",
    });
    throw new EnrichmentCallError("unavailable", "The data run could not be reached.");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { type?: string; message?: string };
    } | null;
    const reason = `${body?.error?.type ?? ""} ${body?.error?.message ?? ""}`;
    if (response.status === 401) {
      getLogger().error("apify key was rejected", { actor: input.actorId, status: 401 });
      throw new EnrichmentCallError("not_configured", "The data service key was rejected.", 401);
    }
    if (response.status === 402 || (response.status === 403 && OUT_OF_BALANCE_ERROR.test(reason))) {
      getLogger().error("apify account is out of balance: check the operator's plan and usage", {
        actor: input.actorId,
        status: response.status,
      });
      throw new EnrichmentCallError(
        "out_of_balance",
        "The data service refused for payment.",
        response.status,
      );
    }
    getLogger().warn("apify run failed", { actor: input.actorId, status: response.status });
    throw new EnrichmentCallError(
      "unavailable",
      `The data run answered ${response.status}.`,
      response.status,
    );
  }
  const rows = (await response.json().catch(() => [])) as unknown;
  return Array.isArray(rows) ? rows : [];
}
