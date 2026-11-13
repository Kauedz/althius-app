import { getLogger } from "@althius/logging";
import {
  type ActorPeopleLookup,
  COMPANY_LINKEDIN_ACTOR,
  CONTACT_ACTORS,
  type ContactActor,
  PEOPLE_ACTORS,
  type PeopleActor,
  type SiteContacts,
} from "./apify-actors.js";
import { runApifyActor } from "./apify-client.js";
import {
  type CostReport,
  type EnrichedMember,
  EnrichmentCallError,
  enrichmentFailureKind,
} from "./enrichment.js";

const MICROS_PER_USD = 1_000_000;

/** The same person however the sources spell them: by profile, else by e-mail, else by name. */
function memberKey(member: EnrichedMember): string {
  return (
    member.linkedinUrl?.toLowerCase().replace(/\/+$/, "") ??
    member.email?.toLowerCase() ??
    member.fullName.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
  );
}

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

  constructor(options: {
    token: () => Promise<string | undefined>;
    fetcher?: typeof fetch;
    actors?: PeopleActor[];
    contactActors?: ContactActor[];
  }) {
    this.token = options.token;
    this.fetcher = options.fetcher;
    this.actors = options.actors ?? PEOPLE_ACTORS;
    this.contactActors = options.contactActors ?? CONTACT_ACTORS;
  }

  async configured(): Promise<boolean> {
    return Boolean(await this.token());
  }

  /** The company's LinkedIn page found by a web search, or undefined. Failures throw. */
  async companyLinkedin(
    lookup: { company: string; domain?: string },
    onCost?: CostReport,
  ): Promise<string | undefined> {
    const token = await this.token();
    if (!token) throw new EnrichmentCallError("not_configured", "Enrichment is not set up");
    const rows = await runApifyActor({
      token,
      actorId: COMPANY_LINKEDIN_ACTOR.id,
      input: COMPANY_LINKEDIN_ACTOR.input(lookup),
      timeoutSeconds: COMPANY_LINKEDIN_ACTOR.timeoutSeconds,
      maxChargeUsd: COMPANY_LINKEDIN_ACTOR.maxChargeUsd,
      ...(this.fetcher ? { fetcher: this.fetcher } : {}),
    });
    onCost?.(Math.round(COMPANY_LINKEDIN_ACTOR.costPerRunUsd * MICROS_PER_USD));
    return COMPANY_LINKEDIN_ACTOR.url(rows);
  }

  /** The people of a company from the first actor that finds any. Throws only when no actor answered and one failed. */
  async people(lookup: ActorPeopleLookup, onCost?: CostReport): Promise<EnrichedMember[]> {
    const token = await this.token();
    if (!token) throw new EnrichmentCallError("not_configured", "Enrichment is not set up");
    let lastError: unknown;
    let answered = 0;
    let linkedinUrl = lookup.companyLinkedinUrl;
    for (const actor of this.actors) {
      let askedLookup = lookup;
      if (actor.needs === "linkedin" && !linkedinUrl) {
        try {
          linkedinUrl = await this.companyLinkedin(lookup, onCost);
        } catch (error) {
          lastError = error;
          if (["out_of_balance", "limit_reached"].includes(enrichmentFailureKind(error)))
            throw error;
          continue;
        }
      }
      if (linkedinUrl) askedLookup = { ...lookup, companyLinkedinUrl: linkedinUrl };
      const input = actor.input(askedLookup);
      if (!input) continue;
      let rows: unknown[];
      try {
        rows = await runApifyActor({
          token,
          actorId: actor.id,
          input,
          timeoutSeconds: actor.timeoutSeconds,
          ...(this.fetcher ? { fetcher: this.fetcher } : {}),
        });
      } catch (error) {
        lastError = error;
        getLogger().warn("people actor failed", {
          actor: actor.id,
          kind: enrichmentFailureKind(error),
        });
        // Every other actor would be refused the same way.
        if (enrichmentFailureKind(error) !== "unavailable") throw error;
        continue;
      }
      answered += 1;
      const members = new Map<string, EnrichedMember>();
      for (const member of actor.members(rows, askedLookup)) {
        if (!members.has(memberKey(member))) members.set(memberKey(member), member);
      }
      const found = [...members.values()].slice(0, lookup.limit);
      onCost?.(
        Math.round((actor.costPerRunUsd + actor.costPerResultUsd * rows.length) * MICROS_PER_USD),
      );
      if (found.length > 0) return found;
    }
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
}
