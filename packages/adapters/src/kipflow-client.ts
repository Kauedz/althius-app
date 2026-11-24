import type { SecretStore } from "@althius/adapter-kit";
import { brlToCostMicros } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { getLogger } from "@althius/logging";
import type { CostReport } from "./enrichment.js";
import { EnrichmentCallError } from "./enrichment.js";
import { OperatorKey } from "./operator-key.js";

export const KIPFLOW_BASE_URL = "https://api.kipflow.io";

/** A call that does not answer within this is dropped. */
export const KIPFLOW_TIMEOUT_MS = 30_000;

/** How long to wait before asking again after the service says the request limit was reached. */
const RATE_LIMIT_PAUSE_MS = 1_200;

/** A CNPJ no company has: asking for it costs nothing, and only a key the service accepts gets past the door. */
const CHECK_PATH = "/v2/companies/00000000000000";

/**
 * The path of a call as it may be logged: what names a company (its CNPJ, its domain) or a person (a profile) is taken
 * out, so a log never says who was looked up.
 */
export function loggablePath(path: string): string {
  return path
    .replace(/\/by-social-id\/[^/]+/, "/by-social-id/:profile")
    .replace(/\/by-domain\/[^/]+/, "/by-domain/:domain")
    .replace(/\/[0-9A-Za-z]{14}(?=\/|$)/g, "/:cnpj")
    .replace(/\/\d{8}(?=\/|$)/g, "/:cnpj");
}

/**
 * One call to the Brazilian company data service. It answers what the service put in `data`, or null when the service
 * knows nothing for what was asked (404). `onCost` hears what the service says the call cost, which it bills in reais,
 * in the millionths of a dollar the cost ledger keeps; when the answer does not say, `referenceBrl` (the value of the
 * price list for what was asked) is reported instead, so the monthly ceiling never runs blind. Failures throw
 * `EnrichmentCallError`: a rejected key is `not_configured`, a refusal for payment is `out_of_balance`, and anything
 * else, the request limit included, is `unavailable`. Neither the key nor what the service answered is logged.
 */
export async function kipflowCall(input: {
  token: string;
  method?: "GET" | "POST";
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  referenceBrl?: number;
  onCost?: CostReport;
  fetcher?: typeof fetch;
  timeoutMs?: number;
  /** How long to wait before asking again after a 429. */
  retryAfterMs?: number;
}): Promise<unknown | null> {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(input.query ?? {})) {
    if (value !== undefined) query.set(name, String(value));
  }
  const url = `${KIPFLOW_BASE_URL}${input.path}${query.size > 0 ? `?${query}` : ""}`;
  const ask = () =>
    (input.fetcher ?? fetch)(url, {
      method: input.method ?? "GET",
      headers: {
        accept: "application/json",
        "X-API-Key": input.token,
        ...(input.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(input.body !== undefined ? { body: JSON.stringify(input.body) } : {}),
      signal: AbortSignal.timeout(input.timeoutMs ?? KIPFLOW_TIMEOUT_MS),
    });
  let response: Response;
  try {
    response = await ask();
    // The service allows 5 requests a second to the whole workspace: a call over it is asked once more after a beat.
    if (response.status === 429) {
      await new Promise((resolve) =>
        setTimeout(resolve, input.retryAfterMs ?? RATE_LIMIT_PAUSE_MS),
      );
      response = await ask();
    }
  } catch (error) {
    getLogger().warn("company data call network error", {
      path: loggablePath(input.path),
      name: error instanceof Error ? error.name : "unknown",
    });
    throw new EnrichmentCallError("unavailable", "The company data service could not be reached.");
  }
  const body = (await response.json().catch(() => null)) as {
    data?: unknown;
    cost?: unknown;
  } | null;
  // A miss can cost too: what the service says it charged is kept whatever the status.
  // A cost of zero is an answer too (a check that found nothing is not charged): only a missing one is replaced.
  const charged = typeof body?.cost === "number" && body.cost >= 0 ? body.cost : undefined;
  if (charged !== undefined && charged > 0) input.onCost?.(brlToCostMicros(charged));
  if (response.status === 404) return null;
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      getLogger().error("company data key was rejected", { status: response.status });
      throw new EnrichmentCallError(
        "not_configured",
        "The company data service key was rejected.",
        response.status,
      );
    }
    if (response.status === 402) {
      getLogger().error("company data account is out of balance: check the operator credit", {
        status: 402,
      });
      throw new EnrichmentCallError(
        "out_of_balance",
        "The company data service refused for payment.",
        402,
      );
    }
    getLogger().warn("company data call failed", {
      path: loggablePath(input.path),
      status: response.status,
    });
    throw new EnrichmentCallError(
      "unavailable",
      `The company data service answered ${response.status}.`,
      response.status,
    );
  }
  if (charged === undefined && input.referenceBrl) {
    input.onCost?.(brlToCostMicros(input.referenceBrl));
  }
  return body?.data ?? null;
}

/**
 * The operator key for the Brazilian company data service. A key is accepted when the service lets it in: the check
 * asks for a company that does not exist, so it costs nothing, and only a rejected key or no answer refuses it.
 */
export function kipflowSettings(
  prisma: PrismaClient,
  secrets: SecretStore,
  options: { fetch?: typeof fetch } = {},
): OperatorKey {
  return new OperatorKey(prisma, secrets, {
    providerId: "kipflow",
    verify: async (token) => {
      try {
        await kipflowCall({
          token,
          path: CHECK_PATH,
          ...(options.fetch ? { fetcher: options.fetch } : {}),
        });
        return true;
      } catch (error) {
        // The service answered and did not turn the key away: a bad request for the made-up CNPJ, or no credit yet.
        return (
          error instanceof EnrichmentCallError &&
          error.kind !== "not_configured" &&
          error.status !== undefined &&
          error.status < 500 &&
          error.status !== 429
        );
      }
    },
  });
}
