import { normalizeCnpj } from "@althius/contracts";
import type { CommitteeLookup, CostReport, EnrichedMember } from "./enrichment.js";
import { kipflowCall } from "./kipflow-client.js";

/**
 * What the Brazilian company data service charges, in reais, for each step of finding the decision makers of a company
 * (its price list; the answer says what it really charged).
 */
export const KIPFLOW_PEOPLE_PRICE_BRL = { company: 0.07, person: 0.49, email: 0.13 } as const;

/** The seniorities that decide or run a company, as the service names them. */
const DECIDER_SENIORITIES = ["C-SUITE / DIRETOR", "GERENTE"] as const;

/** The most people one search asks for: every person returned is billed. */
export const KIPFLOW_PEOPLE_MAX = 5;

/** The addresses the service vouches for, best first: the others are not kept. */
const DELIVERABLE = ["ENTREGAVEL", "ARRISCADO"] as const;

type Row = Record<string, unknown>;

const record = (value: unknown): Row | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** The universal name of a company's LinkedIn page, from the profiles the service lists for it. */
export function linkedinCompanyId(presence: unknown): string | undefined {
  const profiles = record(presence)?.social_profiles;
  for (const profile of Array.isArray(profiles) ? profiles : []) {
    const url = text(record(profile)?.url) ?? "";
    const id = /linkedin\.com\/company\/([^/?#]+)/i.exec(url)?.[1];
    if (id) return decodeURIComponent(id);
  }
  return undefined;
}

/** A person of the service's answer as a member found, or null without a name. */
export function memberOfKipflow(
  row: unknown,
  company: { name?: string | undefined; domain?: string | undefined },
): EnrichedMember | null {
  const person = record(row);
  const fullName = text(person?.name);
  if (!person || !fullName) return null;
  const title = text(record(person.current_position)?.job_title);
  const linkedinUrl = text(person.url);
  return {
    fullName,
    ...(title ? { title } : {}),
    ...(company.name ? { company: company.name } : {}),
    ...(company.domain ? { companyDomain: company.domain } : {}),
    ...(linkedinUrl ? { linkedinUrl } : {}),
  };
}

/** The roles the person looks for come first, in the order given; the rest keep the order the service gave. */
export function rankByRoles<T extends { title?: string | undefined }>(
  people: T[],
  roles: string[],
): T[] {
  const wanted = roles.map(fold).filter(Boolean);
  if (wanted.length === 0) return people;
  const rank = (person: T) => {
    const title = fold(person.title ?? "");
    const at = wanted.findIndex((role) => title.includes(role));
    return at === -1 ? wanted.length : at;
  };
  return people
    .map((person, index) => ({ person, index, rank: rank(person) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.person);
}

/**
 * Finds the people who run a Brazilian company through the platform's company data: the company's own LinkedIn page is
 * read from its presence data (by CNPJ, or by domain), the managers and directors of that page are listed with their
 * title and profile, and each one's work e-mail is asked by the profile. Every person listed and every e-mail found is
 * billed, an e-mail not found is not; people are asked for exactly as many as wanted. A company with no LinkedIn page, or
 * no CNPJ or domain to find it by, gives nobody, so the next service is asked. Failures throw `EnrichmentCallError`.
 */
export class KipflowPeopleSource {
  constructor(
    private readonly options: {
      token: () => Promise<string | undefined>;
      fetcher?: typeof fetch;
      retryAfterMs?: number;
    },
  ) {}

  async configured(): Promise<boolean> {
    return Boolean(await this.options.token());
  }

  private call(
    token: string,
    request: Omit<Parameters<typeof kipflowCall>[0], "token" | "fetcher" | "retryAfterMs">,
  ) {
    return kipflowCall({
      token,
      ...request,
      ...(this.options.fetcher ? { fetcher: this.options.fetcher } : {}),
      ...(this.options.retryAfterMs !== undefined
        ? { retryAfterMs: this.options.retryAfterMs }
        : {}),
    });
  }

  /** The company's LinkedIn page, by its CNPJ when known and by its domain otherwise. */
  private async companyPage(
    token: string,
    lookup: { cnpj?: string | undefined; domain?: string | undefined },
    onCost?: CostReport,
  ): Promise<string | undefined> {
    const cnpj = lookup.cnpj ? normalizeCnpj(lookup.cnpj) : null;
    const domain = lookup.domain?.trim().toLowerCase();
    const path = cnpj
      ? `/v2/companies/${cnpj}`
      : domain
        ? `/v2/companies/by-domain/${encodeURIComponent(domain)}`
        : undefined;
    if (!path) return undefined;
    const data = await this.call(token, {
      path,
      query: { datasets: "digital_presence" },
      referenceBrl: KIPFLOW_PEOPLE_PRICE_BRL.company,
      ...(onCost ? { onCost } : {}),
    });
    return linkedinCompanyId(record(data)?.digital_presence);
  }

  async people(
    lookup: CommitteeLookup & { cnpj?: string | undefined },
    onCost?: CostReport,
  ): Promise<EnrichedMember[]> {
    const token = await this.options.token();
    if (!token) return [];
    const wanted = Math.min(KIPFLOW_PEOPLE_MAX, Math.max(1, lookup.limit));
    const pageId = await this.companyPage(token, lookup, onCost);
    if (!pageId) return [];
    const answer = await this.call(token, {
      method: "POST",
      path: "/v2/social/people/search",
      body: {
        $filter: {
          $and: [
            { seniority: { $in: [...DECIDER_SENIORITIES] } },
            { current_company_public_id: pageId },
          ],
        },
        $page: 0,
        $size: wanted,
      },
      referenceBrl: KIPFLOW_PEOPLE_PRICE_BRL.person * wanted,
      ...(onCost ? { onCost } : {}),
    });
    const rows = Array.isArray(record(answer)?.results)
      ? (record(answer)?.results as unknown[])
      : [];
    const company = {
      name: lookup.company,
      ...(lookup.domain ? { domain: lookup.domain } : {}),
    };
    const members = rankByRoles(
      rows.flatMap((row) => {
        const member = memberOfKipflow(row, company);
        const profile = text(record(row)?.public_id);
        return member ? [{ member, profile, title: member.title }] : [];
      }),
      lookup.roles,
    ).slice(0, wanted);
    const found: EnrichedMember[] = [];
    for (const { member, profile } of members) {
      const email = profile ? await this.emailOf(token, profile, onCost) : undefined;
      found.push(email ? { ...member, email } : member);
    }
    return found;
  }

  /** The work e-mail of a profile that the service vouches for, or nothing. */
  private async emailOf(
    token: string,
    profile: string,
    onCost?: CostReport,
  ): Promise<string | undefined> {
    const data = await this.call(token, {
      path: `/v2/contacts/people/by-social-id/${encodeURIComponent(profile)}/emails`,
      referenceBrl: KIPFLOW_PEOPLE_PRICE_BRL.email,
      ...(onCost ? { onCost } : {}),
    });
    const listed = record(data)?.emails;
    const emails = (Array.isArray(listed) ? (listed as unknown[]) : [])
      .map(record)
      .filter((item): item is Row => Boolean(item));
    for (const status of DELIVERABLE) {
      const hit = emails.find((item) => text(item.validation_status)?.toUpperCase() === status);
      const address = text(hit?.address);
      if (address) return address;
    }
    return undefined;
  }
}
