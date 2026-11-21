import { getLogger } from "@althius/logging";
import {
  type ActorPeopleLookup,
  COMPANY_LINKEDIN_ACTORS,
  CONTACT_ACTORS,
  type CompanyLinkedinActor,
  type ContactActor,
  EMAIL_FINDER_ACTORS,
  type EmailFinderActor,
  PEOPLE_ACTORS,
  type PeopleActor,
  type SiteContacts,
} from "./apify-actors.js";
import { runApifyActor, runApifyActorCollect } from "./apify-client.js";
import { hasEnoughPeople, mergeMembers } from "./committee-members.js";
import {
  type CostReport,
  type EmailLookup,
  type EnrichedEmail,
  type EnrichedMember,
  EnrichmentCallError,
  enrichmentFailureKind,
} from "./enrichment.js";

const MICROS_PER_USD = 1_000_000;
/** How long one people search may take across its actors; the rows found by then are kept. */
const DEFAULT_PEOPLE_DEADLINE_MS = 75_000;
/** No new actor is started with less time than this left. */
const MIN_PEOPLE_ACTOR_WINDOW_MS = 10_000;

/** An actor's place in the registry: the order to try them in, and whether an operator turned one off. */
export type PeopleActorOrder = Array<{ actorId: string; enabled: boolean }>;

/**
 * The operator's Apify account as a source of people for a company. Actors are tried in the order of the table, each
 * with its own time limit and cost ceiling; one that fails or finds nobody costs the next one a turn, and the search
 * ends at the first that brings people. An account with no credit left ends it for good, since the next actor would
 * be refused the same way.
 */
export class ApifyPeopleSource {
  private readonly fetcher: typeof fetch | undefined;
  private readonly token: () => Promise<string | undefined>;
  private readonly actors: PeopleActor[];
  private readonly contactActors: ContactActor[];
  private readonly emailActors: EmailFinderActor[];
  private readonly companyLinkedinActors: CompanyLinkedinActor[];
  private readonly order: (() => Promise<PeopleActorOrder | undefined>) | undefined;
  private readonly deadlineMs: number;

  constructor(options: {
    token: () => Promise<string | undefined>;
    fetcher?: typeof fetch;
    actors?: PeopleActor[];
    contactActors?: ContactActor[];
    emailActors?: EmailFinderActor[];
    companyLinkedinActors?: CompanyLinkedinActor[];
    /** The registry's order for the people actors; unlisted actors keep the code's order after the listed ones. */
    order?: () => Promise<PeopleActorOrder | undefined>;
    deadlineMs?: number;
  }) {
    this.token = options.token;
    this.order = options.order;
    this.deadlineMs = options.deadlineMs ?? DEFAULT_PEOPLE_DEADLINE_MS;
    this.fetcher = options.fetcher;
    this.actors = options.actors ?? PEOPLE_ACTORS;
    this.contactActors = options.contactActors ?? CONTACT_ACTORS;
    this.emailActors = options.emailActors ?? EMAIL_FINDER_ACTORS;
    this.companyLinkedinActors = options.companyLinkedinActors ?? COMPANY_LINKEDIN_ACTORS;
  }

  async configured(): Promise<boolean> {
    return Boolean(await this.token());
  }

  /** The company's LinkedIn page found through fallback search/company actors, or undefined. */
  async companyLinkedin(
    lookup: { company: string; domain?: string },
    onCost?: CostReport,
  ): Promise<string | undefined> {
    const token = await this.token();
    if (!token) throw new EnrichmentCallError("not_configured", "Enrichment is not set up");
    let lastError: unknown;
    let answered = 0;
    for (const actor of this.companyLinkedinActors) {
      let rows: unknown[];
      try {
        rows = await runApifyActor({
          token,
          actorId: actor.id,
          input: actor.input(lookup),
          timeoutSeconds: actor.timeoutSeconds,
          maxChargeUsd: actor.maxChargeUsd,
          ...(this.fetcher ? { fetcher: this.fetcher } : {}),
        });
      } catch (error) {
        lastError = error;
        if (enrichmentFailureKind(error) !== "unavailable") throw error;
        continue;
      }
      answered += 1;
      onCost?.(Math.round(actor.costPerRunUsd * MICROS_PER_USD));
      const found = actor.url(rows);
      if (found) return found;
    }
    if (answered === 0 && lastError) throw lastError;
    return undefined;
  }

  /** Employees listed on a company's LinkedIn page using LinkedIn employee actors only. */
  async linkedinEmployees(
    lookup: { companyLinkedinUrl: string; limit: number },
    onCost?: CostReport,
  ): Promise<EnrichedMember[]> {
    return this.peopleForActors(
      this.actors.filter((actor) => actor.needs === "linkedin"),
      {
        company: lookup.companyLinkedinUrl,
        roles: [],
        limit: lookup.limit,
        companyLinkedinUrl: lookup.companyLinkedinUrl,
      },
      onCost,
    );
  }

  /**
   * The people of a company from the actors, until enough are found. Throws only when no actor answered and one
   * failed. `deadlineMs` shortens the search's own time limit, so a caller with less time left keeps the rows found.
   */
  async people(
    lookup: ActorPeopleLookup,
    onCost?: CostReport,
    deadlineMs?: number,
  ): Promise<EnrichedMember[]> {
    return this.peopleForActors(await this.orderedActors(), lookup, onCost, deadlineMs);
  }

  /** The people actors in the registry's order, without the ones an operator disabled. */
  private async orderedActors(): Promise<PeopleActor[]> {
    const rows = this.order ? await this.order().catch(() => undefined) : undefined;
    if (!rows || rows.length === 0) return this.actors;
    const byId = new Map(this.actors.map((actor) => [actor.id, actor]));
    const listed = rows.filter((row) => row.enabled).flatMap((row) => byId.get(row.actorId) ?? []);
    const known = new Set(rows.map((row) => row.actorId));
    return [...listed, ...this.actors.filter((actor) => !known.has(actor.id))];
  }

  private async peopleForActors(
    actorList: PeopleActor[],
    lookup: ActorPeopleLookup,
    onCost?: CostReport,
    deadlineMs?: number,
  ): Promise<EnrichedMember[]> {
    const token = await this.token();
    if (!token) throw new EnrichmentCallError("not_configured", "Enrichment is not set up");
    const deadlineAt =
      Date.now() + Math.min(this.deadlineMs, deadlineMs ?? Number.POSITIVE_INFINITY);
    // The company's LinkedIn page is looked up once, by the first actor that needs it.
    let linkedinUrl: Promise<string | undefined> | undefined = lookup.companyLinkedinUrl
      ? Promise.resolve(lookup.companyLinkedinUrl)
      : undefined;
    let knownUrl = lookup.companyLinkedinUrl;
    type Outcome = { members: EnrichedMember[] } | { error: unknown; stop: boolean } | null;

    const tryActor = async (actor: PeopleActor): Promise<Outcome> => {
      let asked = lookup;
      if (actor.needs === "linkedin" && !knownUrl) {
        linkedinUrl ??= this.companyLinkedin(lookup, onCost);
        try {
          knownUrl = await linkedinUrl;
        } catch (error) {
          const kind = enrichmentFailureKind(error);
          return { error, stop: kind === "out_of_balance" || kind === "limit_reached" };
        }
      }
      if (knownUrl) asked = { ...lookup, companyLinkedinUrl: knownUrl };
      const input = actor.input(asked);
      const left = deadlineAt - Date.now();
      if (!input || left < MIN_PEOPLE_ACTOR_WINDOW_MS) return null;
      try {
        // Collected, not synced: a run that runs out of time still hands over the people it found.
        const run = await runApifyActorCollect({
          token,
          actorId: actor.id,
          input,
          timeoutSeconds: actor.timeoutSeconds,
          deadlineMs: Math.min(left, (actor.timeoutSeconds + 15) * 1000),
          ...(this.fetcher ? { fetcher: this.fetcher } : {}),
        });
        onCost?.(
          Math.round(
            (actor.costPerRunUsd + actor.costPerResultUsd * run.rows.length) * MICROS_PER_USD,
          ),
        );
        return { members: actor.members(run.rows, asked) };
      } catch (error) {
        getLogger().warn("people actor failed", {
          actor: actor.id,
          kind: enrichmentFailureKind(error),
        });
        // Every other actor would be refused the same way.
        return { error, stop: enrichmentFailureKind(error) !== "unavailable" };
      }
    };

    let lastError: unknown;
    let stopError: unknown;
    let answered = 0;
    let merged: EnrichedMember[] = [];
    const enough = () =>
      hasEnoughPeople(merged, lookup.limit, (member) => Boolean(member.email || member.phone));
    // Every actor adds the people the ones before missed and fills their missing details; a refusal only ends the
    // search after the people already found are kept.
    const settle = (outcomes: Outcome[]) => {
      for (const outcome of outcomes) {
        if (outcome && "members" in outcome) {
          answered += 1;
          merged = mergeMembers(merged, outcome.members);
        }
      }
      for (const outcome of outcomes) {
        if (outcome && "error" in outcome) {
          lastError = outcome.error;
          if (outcome.stop) stopError ??= outcome.error;
        }
      }
      return enough() || stopError !== undefined;
    };

    // The first two run side by side, so the second no longer waits out the first's time limit.
    const [first, second, ...rest] = actorList;
    let done = settle(
      await Promise.all([first, second].flatMap((actor) => (actor ? [tryActor(actor)] : []))),
    );
    for (const actor of rest) {
      if (done || deadlineAt - Date.now() < MIN_PEOPLE_ACTOR_WINDOW_MS) break;
      done = settle([await tryActor(actor)]);
    }
    if (merged.length > 0) return merged.slice(0, lookup.limit);
    if (stopError !== undefined) throw stopError;
    if (answered === 0 && lastError) throw lastError;
    return [];
  }

  /**
   * What a company's website publishes about its people, from the first contact actor that finds anything; null when
   * none does. A run that fails costs the next actor a turn; an account with no credit or a rejected key ends it.
   */
  async siteContacts(
    lookup: { domain: string },
    onCost?: CostReport,
  ): Promise<SiteContacts | null> {
    const token = await this.token();
    if (!token) throw new EnrichmentCallError("not_configured", "Enrichment is not set up");
    let lastError: unknown;
    let answered = 0;
    for (const actor of this.contactActors) {
      let rows: unknown[];
      try {
        rows = await runApifyActor({
          token,
          actorId: actor.id,
          input: actor.input(lookup.domain),
          timeoutSeconds: actor.timeoutSeconds,
          maxChargeUsd: actor.maxChargeUsd,
          ...(this.fetcher ? { fetcher: this.fetcher } : {}),
        });
      } catch (error) {
        lastError = error;
        getLogger().warn("contact actor failed", {
          actor: actor.id,
          kind: enrichmentFailureKind(error),
        });
        if (enrichmentFailureKind(error) !== "unavailable") throw error;
        continue;
      }
      answered += 1;
      const found = actor.contacts(rows);
      const useful =
        found.people.some((person) => Boolean(person.email)) || found.personalEmails.length > 0;
      if (
        useful ||
        rows.some(
          (row) =>
            Boolean(row) &&
            typeof row === "object" &&
            ((row as Record<string, unknown>).found === true ||
              (row as Record<string, unknown>).status === "ok"),
        )
      ) {
        onCost?.(Math.round((actor.costPerRunUsd + actor.costPerSiteUsd) * MICROS_PER_USD));
      }
      if (useful) return found;
    }
    if (answered === 0 && lastError) throw lastError;
    return null;
  }

  /** Looks up one person's work e-mail through configured finder actors when primary + website scraping missed. */
  async workEmail(lookup: EmailLookup, onCost?: CostReport): Promise<EnrichedEmail | null> {
    const token = await this.token();
    if (!token) throw new EnrichmentCallError("not_configured", "Enrichment is not set up");
    let lastError: unknown;
    let answered = 0;
    for (const actor of this.emailActors) {
      const input = actor.input(lookup);
      if (!input) continue;
      let rows: unknown[];
      try {
        rows = await runApifyActor({
          token,
          actorId: actor.id,
          input,
          timeoutSeconds: actor.timeoutSeconds,
          maxChargeUsd: actor.maxChargeUsd,
          ...(this.fetcher ? { fetcher: this.fetcher } : {}),
        });
      } catch (error) {
        lastError = error;
        getLogger().warn("email finder actor failed", {
          actor: actor.id,
          kind: enrichmentFailureKind(error),
        });
        if (enrichmentFailureKind(error) !== "unavailable") throw error;
        continue;
      }
      answered += 1;
      const result = actor.email(rows, lookup.domain);
      if (result) {
        onCost?.(Math.round((actor.costPerRunUsd + actor.costPerResultUsd) * MICROS_PER_USD));
        return result;
      }
    }
    if (answered === 0 && lastError) throw lastError;
    return null;
  }
}
