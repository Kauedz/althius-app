import { getLogger } from "@althius/logging";
import { type SchemaDivergence, validateArgsAgainstJsonSchema } from "./composio-schema-guard.js";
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

const APIFY_SCHEMA_TTL_MS = 24 * 60 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Normalizes an Apify build `inputSchema` object into a standard JSON Schema. */
export function apifyInputSchemaToJsonSchema(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const properties = isRecord(raw.properties) ? raw.properties : {};
  const mappedProps: Record<string, Record<string, unknown>> = {};
  for (const [key, entry] of Object.entries(properties)) {
    if (!isRecord(entry)) continue;
    const rawType = typeof entry.type === "string" ? entry.type.toLowerCase() : "string";
    let jsonType: string = rawType;
    if (rawType === "requestlistsources") jsonType = "array";
    else if (rawType === "select" || rawType === "proxy") jsonType = "string";
    mappedProps[key] = {
      ...entry,
      type: jsonType,
    };
  }
  const required = Array.isArray(raw.required)
    ? raw.required.filter((item): item is string => typeof item === "string")
    : [];
  return {
    type: "object",
    properties: mappedProps,
    required,
    ...(typeof raw.additionalProperties === "boolean"
      ? { additionalProperties: raw.additionalProperties }
      : {}),
  };
}

/** Fetches the input schema of an Apify actor's build (default or pinned tag). */
export async function fetchApifyActorInputSchema(input: {
  token: string;
  actorId: string;
  build?: string | null;
  fetcher?: typeof fetch;
}): Promise<Record<string, unknown> | null> {
  const tag = input.build?.trim() || "default";
  const url = `${APIFY_BASE_URL}/acts/${encodeURIComponent(input.actorId)}/builds/${encodeURIComponent(tag)}`;
  try {
    const response = await (input.fetcher ?? fetch)(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${input.token}`,
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const data = isRecord(body?.data) ? body.data : body;
    if (!isRecord(data)) return null;
    const rawSchema =
      (isRecord(data.inputSchema) && data.inputSchema) ||
      (isRecord(data.actorDefinition) &&
        isRecord(data.actorDefinition.input) &&
        data.actorDefinition.input) ||
      null;
    if (!rawSchema) return null;
    return apifyInputSchemaToJsonSchema(rawSchema);
  } catch {
    return null;
  }
}

export interface ApifySchemaGuard {
  validate(input: {
    token: string;
    actorId: string;
    build?: string | null;
    actorInput: Record<string, unknown>;
    fetcher?: typeof fetch;
  }): Promise<
    | { ok: true }
    | {
        ok: false;
        reason: "schema_mismatch" | "schema_unavailable";
        divergentFields: SchemaDivergence[];
      }
  >;
  invalidate(actorId?: string): void;
}

/** Caches Apify actor build input schemas for 24h and aborts on input schema drift. */
export function createApifySchemaGuard(options?: {
  ttlMs?: number;
  now?: () => number;
}): ApifySchemaGuard {
  const ttlMs = options?.ttlMs ?? APIFY_SCHEMA_TTL_MS;
  const now = options?.now ?? (() => Date.now());
  const cache = new Map<string, { schema: Record<string, unknown>; fetchedAt: number }>();

  return {
    invalidate(actorId?: string) {
      if (!actorId) cache.clear();
      else {
        for (const key of cache.keys()) {
          if (key.startsWith(`${actorId}::`)) cache.delete(key);
        }
      }
    },
    async validate({ token, actorId, build, actorInput, fetcher }) {
      const cacheKey = `${actorId}::${build ?? "default"}`;
      const cached = cache.get(cacheKey);
      let schema: Record<string, unknown> | null =
        cached && now() - cached.fetchedAt < ttlMs ? cached.schema : null;

      if (!schema) {
        schema = await fetchApifyActorInputSchema({ token, actorId, build, fetcher });
        if (schema) {
          cache.set(cacheKey, { schema, fetchedAt: now() });
        }
      }

      if (!schema) {
        getLogger().warn("apify.input_schema_unavailable", { actorId, build: build ?? "default" });
        return { ok: false, reason: "schema_unavailable", divergentFields: [] };
      }

      const check = validateArgsAgainstJsonSchema(actorInput, schema);
      if (!check.valid) {
        getLogger().warn("apify.input_schema_mismatch", {
          actorId,
          build: build ?? "default",
          divergentFields: check.divergentFields.map((f) => `${f.field}:${f.reason}`),
        });
        return { ok: false, reason: "schema_mismatch", divergentFields: check.divergentFields };
      }

      return { ok: true };
    },
  };
}
