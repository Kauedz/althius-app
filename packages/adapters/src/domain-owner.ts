import { normalizeCnpj } from "@althius/contracts";
import type { CnpjBaseResult, PrismaClient } from "@althius/db";
import {
  cnpjEstablishmentsByRoots,
  cnpjRootsByEmailDomain,
  findCachedDomainOwner,
  upsertDomainOwner,
} from "@althius/db";

type DomainOwnerDb = Partial<Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "domainOwner">>;

const RDAP_MIN_INTERVAL_MS = 5_000;
const RDAP_BREAKER_DURATION_MS = 60 * 60 * 1_000;
const MAX_EMAIL_DOMAIN_ROOTS = 3;

export type RdapLookupResult = {
  cnpj: string | null;
  legalName?: string | null;
  status: "hit" | "cached" | "miss" | "rate_limited" | "disabled" | "unsupported";
};

function extractCnpjFromRdap(body: Record<string, unknown>): {
  cnpj: string | null;
  legalName: string | null;
} {
  const entities = Array.isArray(body.entities) ? body.entities : [];
  let legalName: string | null = null;
  for (const entity of entities) {
    if (!entity || typeof entity !== "object") continue;
    const rec = entity as Record<string, unknown>;
    const vcard = Array.isArray(rec.vcardArray) ? rec.vcardArray[1] : undefined;
    if (Array.isArray(vcard)) {
      for (const row of vcard) {
        if (Array.isArray(row) && row[0] === "fn" && typeof row[3] === "string" && !legalName) {
          legalName = row[3].trim();
        }
      }
    }
    const pubIds = Array.isArray(rec.publicIds) ? rec.publicIds : [];
    for (const pub of pubIds) {
      if (!pub || typeof pub !== "object") continue;
      const identifier = (pub as Record<string, unknown>).identifier;
      if (typeof identifier === "string") {
        const cnpj = normalizeCnpj(identifier);
        if (cnpj) return { cnpj, legalName };
      }
    }
    const handle = typeof rec.handle === "string" ? normalizeCnpj(rec.handle) : null;
    if (handle) return { cnpj: handle, legalName };
  }
  const topPubs = Array.isArray(body.publicIds) ? body.publicIds : [];
  for (const pub of topPubs) {
    if (!pub || typeof pub !== "object") continue;
    const identifier = (pub as Record<string, unknown>).identifier;
    if (typeof identifier === "string") {
      const cnpj = normalizeCnpj(identifier);
      if (cnpj) return { cnpj, legalName };
    }
  }
  return { cnpj: null, legalName };
}

/**
 * Layer A (RDAP Registro.br) client with conservative pacing (>= 5s interval, 1 in-flight), 1-hour circuit breaker
 * on 403/429/rate-limit headers, DB cache in `domain_owners`, and explicit feature flag (OFF by default).
 */
export class DomainOwnerClient {
  private lastRequestAt = 0;
  private blockedUntil = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly options: {
      rdapEnabled?: boolean;
      fetcher?: typeof fetch;
      minIntervalMs?: number;
      now?: () => number;
      sleep?: (ms: number) => Promise<void>;
    } = {},
  ) {}

  get rdapEnabled(): boolean {
    return this.options.rdapEnabled === true;
  }

  async lookupRdap(db: DomainOwnerDb, domain: string): Promise<RdapLookupResult> {
    if (!this.rdapEnabled) return { cnpj: null, status: "disabled" };
    const clean = domain
      .trim()
      .toLowerCase()
      .replace(/^www\./, "");
    if (!clean.endsWith(".br")) return { cnpj: null, status: "unsupported" };

    const nowMs = (this.options.now ?? Date.now)();
    if (db.domainOwner) {
      const cached = await findCachedDomainOwner(
        { domainOwner: db.domainOwner },
        clean,
        new Date(nowMs),
      ).catch(() => null);
      if (cached) {
        return {
          cnpj: cached.cnpj,
          legalName: cached.legalName,
          status: "cached",
        };
      }
    }

    if (nowMs < this.blockedUntil) {
      return { cnpj: null, status: "rate_limited" };
    }

    let result: RdapLookupResult = { cnpj: null, status: "miss" };
    const task = this.queue.then(async () => {
      const current = (this.options.now ?? Date.now)();
      if (current < this.blockedUntil) {
        result = { cnpj: null, status: "rate_limited" };
        return;
      }
      const interval = this.options.minIntervalMs ?? RDAP_MIN_INTERVAL_MS;
      const waitMs = Math.max(0, this.lastRequestAt + interval - current);
      if (waitMs > 0) {
        await (this.options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))))(
          waitMs,
        );
      }
      this.lastRequestAt = (this.options.now ?? Date.now)();
      const fetcher = this.options.fetcher ?? fetch;
      let response: Response;
      try {
        response = await fetcher(`https://rdap.registro.br/domain/${encodeURIComponent(clean)}`, {
          headers: { accept: "application/rdap+json, application/json" },
          signal: AbortSignal.timeout(8_000),
        });
      } catch {
        return;
      }
      const rateLimitHeader = response.headers?.get?.("nicbr-rate-limit-exceeded");
      if (response.status === 403 || response.status === 429 || rateLimitHeader) {
        this.blockedUntil = (this.options.now ?? Date.now)() + RDAP_BREAKER_DURATION_MS;
        result = { cnpj: null, status: "rate_limited" };
        return;
      }
      if (!response.ok) {
        if (db.domainOwner) {
          await upsertDomainOwner(
            { domainOwner: db.domainOwner },
            { domain: clean, source: "rdap", rawStatus: String(response.status), ttlDays: 14 },
          ).catch(() => undefined);
        }
        result = { cnpj: null, status: "miss" };
        return;
      }
      const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      const parsed = json ? extractCnpjFromRdap(json) : { cnpj: null, legalName: null };
      if (db.domainOwner) {
        await upsertDomainOwner(
          { domainOwner: db.domainOwner },
          {
            domain: clean,
            cnpj: parsed.cnpj,
            legalName: parsed.legalName,
            source: "rdap",
            rawStatus: "200",
            ttlDays: parsed.cnpj ? 90 : 14,
          },
        ).catch(() => undefined);
      }
      result = {
        cnpj: parsed.cnpj,
        legalName: parsed.legalName,
        status: parsed.cnpj ? "hit" : "miss",
      };
    });
    this.queue = task.catch(() => undefined);
    await task;
    return result;
  }
}

/**
 * Layer B lookup: checks Federal Revenue corporate e-mail domain index (`cnpj_establishments.emailDomain`). Returns active
 * establishment rows only when the domain points to at most 3 distinct CNPJ roots (filtering shared accountant domains).
 */
export async function lookupByEmailDomain(
  db: Pick<PrismaClient, "$queryRaw">,
  domain: string,
): Promise<{ roots: string[]; rows: CnpjBaseResult[] }> {
  const clean = domain
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  if (!clean) return { roots: [], rows: [] };
  const roots = await cnpjRootsByEmailDomain(db, clean, MAX_EMAIL_DOMAIN_ROOTS + 2);
  if (roots.length === 0 || roots.length > MAX_EMAIL_DOMAIN_ROOTS) {
    return { roots: [], rows: [] };
  }
  const rows = await cnpjEstablishmentsByRoots(db, roots, 20);
  return { roots, rows };
}
