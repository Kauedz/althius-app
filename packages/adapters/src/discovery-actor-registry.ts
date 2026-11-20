import type { DiscoveryActor, PrismaClient } from "@althius/db";
import {
  DEFAULT_DISCOVERY_ACTORS,
  listDiscoveryActorsForSignal,
  recordDiscoveryActorCost,
  recordDiscoveryActorHealth,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import {
  type ApifySchemaGuard,
  createApifySchemaGuard,
  runApifyActor,
  runApifyActorCollect,
} from "./apify-client.js";
import { DISCOVERY_ACTOR_MAPPERS, type ScrapedCompanyItem } from "./discovery-actor-mappers.js";
import { enrichmentFailureKind } from "./enrichment.js";

const CACHE_TTL_MS = 60_000;

export type RegistryActorSpec = {
  id?: string;
  signal: string;
  actorId: string;
  build?: string | null;
  priority: number;
  mapper: string;
  inputTemplate: Record<string, unknown>;
  maxWaitSecs: number;
  memoryMbytes: number;
  estCostMicros: number;
};

export type ActorTemplateVariables = {
  urls?: string[];
  queries?: string[];
  limit: number;
  country?: string;
  location?: string;
  /** Brazilian state codes asked for (SP, RJ), for actors that filter by them. */
  states?: string[];
  /** The state's full name ("São Paulo"), for actors that take it spelled out; empty for the whole country. */
  stateName?: string;
  /** How recent postings must be, in the day/week/month code LinkedIn job actors take; a month when absent. */
  postedWithin?: string;
};

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function fromRow(row: DiscoveryActor): RegistryActorSpec {
  return {
    id: row.id,
    signal: row.signal,
    actorId: row.actorId,
    build: row.build,
    priority: row.priority,
    mapper: row.mapper,
    inputTemplate: asObject(row.inputTemplate),
    maxWaitSecs: row.maxWaitSecs,
    memoryMbytes: row.memoryMbytes,
    estCostMicros: row.estCostMicros,
  };
}

function fromSeed(signal: string): RegistryActorSpec[] {
  return DEFAULT_DISCOVERY_ACTORS.filter((actor) => actor.signal === signal)
    .sort((a, b) => a.priority - b.priority)
    .map((actor) => ({
      signal: actor.signal,
      actorId: actor.actorId,
      build: actor.build ?? null,
      priority: actor.priority,
      mapper: actor.mapper,
      inputTemplate: asObject(actor.inputTemplate),
      maxWaitSecs: actor.maxWaitSecs ?? 90,
      memoryMbytes: actor.memoryMbytes ?? 1024,
      estCostMicros: actor.estCostMicros ?? 0,
    }));
}

/** Expands DB `inputTemplate` placeholders cleanly while preserving target array/number/string types. */
export function expandActorInput(
  template: Record<string, unknown>,
  vars: ActorTemplateVariables,
): Record<string, unknown> {
  const country = (vars.country ?? "BR").toUpperCase();
  const urls = vars.urls ?? [];
  const queries = vars.queries ?? [];
  const resolveValue = (value: unknown): unknown => {
    if (value === "{{urlObjects}}") return urls.map((url) => ({ url }));
    if (value === "{{urls}}") return urls;
    if (value === "{{queries}}") return queries.length <= 1 && queries[0] ? queries : queries;
    if (value === "{{query}}") return queries[0] ?? "";
    if (value === "{{keywordsOr}}") return queries.filter(Boolean).join(" OR ");
    if (value === "{{limit}}") return vars.limit;
    if (value === "{{country}}") return country;
    if (value === "{{countryLower}}") return country.toLowerCase();
    if (value === "{{location}}") return vars.location ?? "Brazil";
    if (value === "{{states}}") return vars.states ?? [];
    if (value === "{{stateName}}") return vars.stateName ?? "";
    if (value === "{{postedWithin}}") return vars.postedWithin ?? "r2592000";
    if (Array.isArray(value)) return value.map(resolveValue);
    if (value && typeof value === "object") {
      return expandActorInput(value as Record<string, unknown>, vars);
    }
    return value;
  };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(template)) {
    const expanded = resolveValue(value);
    // Single-string query actors like latinamericadata expect a string when template uses query
    if (key === "searchTerm" || key === "query") {
      out[key] = Array.isArray(expanded) ? String(expanded[0] ?? "") : expanded;
    } else {
      out[key] = expanded;
    }
  }
  return out;
}

type CacheEntry = { expiresAt: number; actors: RegistryActorSpec[] };

/** The source an actor reads: actors of one family stand in for each other, different families add up. */
export function actorFamily(actor: Pick<RegistryActorSpec, "mapper">): string {
  if (actor.mapper.startsWith("jobs_gupy")) return "gupy";
  if (actor.mapper.startsWith("jobs_linkedin")) return "linkedin";
  return actor.mapper;
}

/** Below this much time left an actor is not started: it could not finish and would only spend. */
const MIN_ACTOR_WINDOW_MS = 12_000;

/**
 * Loads discovery actors per signal with a 60s in-memory cache and executes them in priority order with pinned builds
 * and automatic fallback when a primary actor is unavailable or yields no usable items.
 */
export class DiscoveryActorRegistry {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly db?: Partial<Pick<PrismaClient, "discoveryActor">>,
    private readonly now: () => number = Date.now,
    private readonly schemaGuard: ApifySchemaGuard = createApifySchemaGuard(),
  ) {}

  async actorsFor(signal: string): Promise<RegistryActorSpec[]> {
    const cached = this.cache.get(signal);
    if (cached && cached.expiresAt > this.now()) return cached.actors;
    let actors: RegistryActorSpec[] = [];
    if (this.db?.discoveryActor) {
      const rows = await listDiscoveryActorsForSignal(
        { discoveryActor: this.db.discoveryActor },
        signal,
        { onlyEnabled: true },
      ).catch(() => []);
      actors = rows.map(fromRow);
    }
    if (actors.length === 0) actors = fromSeed(signal);
    this.cache.set(signal, { expiresAt: this.now() + CACHE_TTL_MS, actors });
    return actors;
  }

  invalidate(signal?: string): void {
    if (signal) this.cache.delete(signal);
    else this.cache.clear();
  }

  async runSignal(input: {
    signal: string;
    token: string;
    variables: ActorTemplateVariables;
    maxChargeUsd: number;
    overrideActorId?: string;
    fetcher?: typeof fetch;
    validateInputSchema?: boolean;
    beforeRun?: () => Promise<boolean> | boolean;
    /** Only the actors of this family (see `actorFamily`). */
    family?: string;
    /**
     * Epoch ms the whole call must end by. With it each run is started asynchronously, cut at the deadline, and the
     * rows it found so far are kept, instead of a run that times out losing everything it scraped.
     */
    deadlineAt?: number;
  }): Promise<{
    actorId: string;
    dbActorId?: string;
    build?: string | null;
    mapper: string;
    rows: unknown[];
    items: ScrapedCompanyItem[];
    costMicros: number;
  }> {
    let candidates = await this.actorsFor(input.signal);
    if (input.family) candidates = candidates.filter((a) => actorFamily(a) === input.family);
    if (input.overrideActorId) {
      const exact = candidates.filter((a) => a.actorId === input.overrideActorId);
      candidates = exact.length > 0 ? exact : candidates;
    }
    let lastError: unknown;
    let answered = 0;
    let emptyBest:
      | {
          actorId: string;
          dbActorId?: string;
          build?: string | null;
          mapper: string;
          rows: unknown[];
          items: ScrapedCompanyItem[];
          costMicros: number;
        }
      | undefined;

    for (const actor of candidates) {
      const mapperFn = DISCOVERY_ACTOR_MAPPERS[actor.mapper];
      if (!mapperFn) continue;
      if (input.beforeRun && !(await input.beforeRun())) {
        break;
      }
      const windowMs = input.deadlineAt !== undefined ? input.deadlineAt - this.now() : undefined;
      if (windowMs !== undefined && windowMs < MIN_ACTOR_WINDOW_MS) break;
      const actorInput = expandActorInput(actor.inputTemplate, input.variables);
      if (input.validateInputSchema) {
        const schemaCheck = await this.schemaGuard.validate({
          token: input.token,
          actorId: actor.actorId,
          build: actor.build,
          actorInput,
          fetcher: input.fetcher,
        });
        if (!schemaCheck.ok) {
          if (schemaCheck.reason === "schema_mismatch" && actor.id && this.db?.discoveryActor) {
            await recordDiscoveryActorHealth({ discoveryActor: this.db.discoveryActor }, actor.id, {
              ok: false,
              note: `apify.input_schema_mismatch: ${schemaCheck.divergentFields
                .map((f) => `${f.field}:${f.reason}`)
                .join(",")}`,
              disableOnFailure: true,
            }).catch(() => undefined);
          }
          continue;
        }
      }
      const invoke = async (build?: string | null): Promise<unknown[]> => {
        if (windowMs !== undefined) {
          const left = Math.max(MIN_ACTOR_WINDOW_MS, (input.deadlineAt ?? 0) - this.now());
          const out = await runApifyActorCollect({
            token: input.token,
            actorId: actor.actorId,
            input: actorInput,
            timeoutSeconds: Math.min(actor.maxWaitSecs, Math.floor(left / 1000)),
            deadlineMs: left,
            maxChargeUsd: input.maxChargeUsd,
            ...(build ? { build } : {}),
            ...(actor.memoryMbytes ? { memoryMbytes: actor.memoryMbytes } : {}),
            ...(input.fetcher ? { fetcher: input.fetcher } : {}),
          });
          return out.rows;
        }
        return runApifyActor({
          token: input.token,
          actorId: actor.actorId,
          input: actorInput,
          timeoutSeconds: actor.maxWaitSecs,
          maxChargeUsd: input.maxChargeUsd,
          ...(build ? { build } : {}),
          ...(actor.memoryMbytes ? { memoryMbytes: actor.memoryMbytes } : {}),
          ...(input.fetcher ? { fetcher: input.fetcher } : {}),
        });
      };
      let rows: unknown[];
      try {
        rows = await invoke(actor.build);
      } catch (error) {
        const kind = enrichmentFailureKind(error);
        if (actor.build && kind === "unavailable") {
          try {
            // Fall back to the store default build when a pinned build tag fails or is pruned.
            rows = await invoke(null);
          } catch (retryError) {
            lastError = retryError;
            const retryKind = enrichmentFailureKind(retryError);
            getLogger().warn("discovery actor failed", {
              signal: input.signal,
              actor: actor.actorId,
              kind: retryKind,
            });
            if (retryKind !== "unavailable") throw retryError;
            continue;
          }
        } else {
          lastError = error;
          getLogger().warn("discovery actor failed", {
            signal: input.signal,
            actor: actor.actorId,
            kind,
          });
          if (kind !== "unavailable") throw error;
          continue;
        }
      }
      answered += 1;
      const items = mapperFn(rows, input.signal);
      const costMicros = rows.length * Math.max(0, actor.estCostMicros);
      if (actor.id && rows.length > 0 && this.db?.discoveryActor) {
        const perItem = Math.round(costMicros / rows.length);
        await recordDiscoveryActorCost(
          { discoveryActor: this.db.discoveryActor },
          actor.id,
          perItem,
        ).catch(() => undefined);
      }
      if (items.length > 0) {
        return {
          actorId: actor.actorId,
          ...(actor.id ? { dbActorId: actor.id } : {}),
          build: actor.build ?? null,
          mapper: actor.mapper,
          rows,
          items,
          costMicros,
        };
      }
      emptyBest ??= {
        actorId: actor.actorId,
        ...(actor.id ? { dbActorId: actor.id } : {}),
        build: actor.build ?? null,
        mapper: actor.mapper,
        rows,
        items: [],
        costMicros,
      };
    }
    if (emptyBest) return emptyBest;
    if (answered === 0 && lastError) throw lastError;
    return {
      actorId: candidates[0]?.actorId ?? "",
      build: candidates[0]?.build ?? null,
      mapper: candidates[0]?.mapper ?? "",
      rows: [],
      items: [],
      costMicros: 0,
    };
  }
}
