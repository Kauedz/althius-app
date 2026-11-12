import { brlToCostMicros } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import type { EnrichmentCallError } from "./enrichment.js";
import {
  KIPFLOW_PEOPLE_MAX,
  KipflowPeopleSource,
  linkedinCompanyId,
  memberOfKipflow,
  rankByRoles,
} from "./kipflow-people.js";

const CNPJ = "11222333000181";
const PAGE = "https://www.linkedin.com/company/acme-construtora/";

const person = (id: string, name: string, title: string) => ({
  id: `urn:${id}`,
  public_id: id,
  url: `https://www.linkedin.com/in/${id}`,
  name,
  current_position: { job_title: title, seniority: "C-SUITE / DIRETOR", area: "OPERACOES" },
});

type Call = { url: string; method: string; body?: { $filter: unknown; $size: number } };

/**
 * The service, shaped as it answers (measured): the company's presence data, the people search, and an e-mail by profile.
 * Each call is told with what it was asked, and billed as the service bills it.
 */
function service(
  own: {
    page?: string | null;
    people?: ReturnType<typeof person>[];
    emails?: Record<string, { address: string; validation_status: string }[] | 404>;
    peopleStatus?: number;
  } = {},
) {
  const calls: Call[] = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
    if (url.includes("/v2/companies/")) {
      return new Response(
        JSON.stringify({
          data: {
            cnpj: CNPJ,
            digital_presence: {
              websites: [],
              social_profiles:
                own.page === null ? [] : [{ platform: "LinkedIn", url: own.page ?? PAGE }],
            },
          },
          cost: 0.07,
        }),
        { status: 200 },
      );
    }
    if (url.includes("/v2/social/people/search")) {
      const people = own.people ?? [];
      return new Response(
        JSON.stringify({ data: { results: people }, cost: 0.49 * people.length }),
        {
          status: own.peopleStatus ?? 200,
        },
      );
    }
    const profile = decodeURIComponent(/by-social-id\/([^/]+)\/emails/.exec(url)?.[1] ?? "");
    const emails = own.emails?.[profile];
    if (!emails || emails === 404) return new Response("{}", { status: 404 });
    return new Response(
      JSON.stringify({ data: { person: { social_id: profile }, emails }, cost: 0.13 }),
      {
        status: 200,
      },
    );
  });
  return { fetcher, calls };
}

const source = (fetcher: unknown, token: string | null = "kf-key") =>
  new KipflowPeopleSource({
    token: async () => token ?? undefined,
    fetcher: fetcher as never,
    retryAfterMs: 1,
  });

const lookup = { cnpj: CNPJ, domain: "acme.com.br", company: "Acme", roles: [], limit: 3 };

describe("the company's page and the people of the service's answer", () => {
  it("reads the universal name of the company's LinkedIn page from its profiles", () => {
    expect(
      linkedinCompanyId({
        social_profiles: [
          { platform: "Instagram", url: "https://instagram.com/acme" },
          { platform: "LinkedIn", url: PAGE },
        ],
      }),
    ).toBe("acme-construtora");
    expect(
      linkedinCompanyId({
        social_profiles: [{ platform: "Instagram", url: "https://instagram.com/acme" }],
      }),
    ).toBeUndefined();
    expect(linkedinCompanyId(null)).toBeUndefined();
  });

  it("turns a person of the answer into a member found, with the company they were found for", () => {
    expect(
      memberOfKipflow(person("ana", "Ana Souza", "Diretora de Operações"), {
        name: "Acme",
        domain: "acme.com.br",
      }),
    ).toEqual({
      fullName: "Ana Souza",
      title: "Diretora de Operações",
      company: "Acme",
      companyDomain: "acme.com.br",
      linkedinUrl: "https://www.linkedin.com/in/ana",
    });
    expect(memberOfKipflow({ id: "x" }, {})).toBeNull();
    expect(memberOfKipflow(null, {})).toBeNull();
  });

  it("puts the people whose title has the roles asked first, in the order of the roles, and keeps the rest in order", () => {
    const people = [
      { title: "Gerente Financeiro" },
      { title: "Diretor de Compras" },
      { title: "Gerente de Importação" },
      { title: undefined },
    ];
    expect(rankByRoles(people, ["importação", "Compras"]).map((p) => p.title)).toEqual([
      "Gerente de Importação",
      "Diretor de Compras",
      "Gerente Financeiro",
      undefined,
    ]);
    expect(rankByRoles(people, [])).toEqual(people);
  });
});

describe("finding who runs a company through its LinkedIn page", () => {
  it("reads the page by the CNPJ, lists managers and directors of it, and asks each one's e-mail by profile", async () => {
    const { fetcher, calls } = service({
      people: [
        person("ana", "Ana Souza", "Diretora de Operações"),
        person("caio", "Caio Lima", "Gerente de Obras"),
      ],
      emails: {
        ana: [{ address: "ana@acme.com.br", validation_status: "ENTREGAVEL" }],
        caio: 404,
      },
    });
    const found = await source(fetcher).people({ ...lookup, limit: 2 });
    expect(found).toEqual([
      {
        fullName: "Ana Souza",
        title: "Diretora de Operações",
        company: "Acme",
        companyDomain: "acme.com.br",
        linkedinUrl: "https://www.linkedin.com/in/ana",
        email: "ana@acme.com.br",
      },
      {
        fullName: "Caio Lima",
        title: "Gerente de Obras",
        company: "Acme",
        companyDomain: "acme.com.br",
        linkedinUrl: "https://www.linkedin.com/in/caio",
      },
    ]);
    expect(calls.map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([
      `GET /v2/companies/${CNPJ}`,
      "POST /v2/social/people/search",
      "GET /v2/contacts/people/by-social-id/ana/emails",
      "GET /v2/contacts/people/by-social-id/caio/emails",
    ]);
    expect(calls[0]!.url).toContain("datasets=digital_presence");
    expect(calls[1]!.body).toEqual({
      $filter: {
        $and: [
          { seniority: { $in: ["C-SUITE / DIRETOR", "GERENTE"] } },
          { current_company_public_id: "acme-construtora" },
        ],
      },
      $page: 0,
      $size: 2,
    });
  });

  it("finds the page by the domain when the account has no CNPJ", async () => {
    const { fetcher, calls } = service({ people: [person("ana", "Ana Souza", "Diretora")] });
    await source(fetcher).people({ domain: "acme.com.br", company: "Acme", roles: [], limit: 1 });
    expect(new URL(calls[0]!.url).pathname).toBe("/v2/companies/by-domain/acme.com.br");
  });

  it("gives nobody, and asks nothing more, when the company has no LinkedIn page or nothing to be found by", async () => {
    const noPage = service({ page: null });
    expect(await source(noPage.fetcher).people(lookup)).toEqual([]);
    expect(noPage.calls).toHaveLength(1);
    const nothing = service();
    expect(await source(nothing.fetcher).people({ company: "Acme", roles: [], limit: 3 })).toEqual(
      [],
    );
    expect(nothing.fetcher).not.toHaveBeenCalled();
  });

  it("keeps a risky address only when no deliverable one is given, and drops the ones the service does not vouch for", async () => {
    const { fetcher } = service({
      people: [
        person("a", "A Um", "Diretor"),
        person("b", "B Dois", "Diretor"),
        person("c", "C Tres", "Diretor"),
      ],
      emails: {
        a: [
          { address: "risky@acme.com.br", validation_status: "ARRISCADO" },
          { address: "good@acme.com.br", validation_status: "ENTREGAVEL" },
        ],
        b: [{ address: "only-risky@acme.com.br", validation_status: "ARRISCADO" }],
        c: [{ address: "bad@acme.com.br", validation_status: "INVALIDO" }],
      },
    });
    const found = await source(fetcher).people(lookup);
    expect(found.map((member) => member.email)).toEqual([
      "good@acme.com.br",
      "only-risky@acme.com.br",
      undefined,
    ]);
  });

  it("brings the roles asked first, and never more people than wanted", async () => {
    const { fetcher } = service({
      people: [
        person("fin", "F Inanceiro", "Gerente Financeiro"),
        person("com", "C Ompras", "Diretor de Compras"),
        person("imp", "I Mport", "Gerente de Importação"),
      ],
    });
    const found = await source(fetcher).people({ ...lookup, roles: ["Compras"], limit: 2 });
    expect(found.map((member) => member.fullName)).toEqual(["C Ompras", "F Inanceiro"]);
  });

  it(`asks for at most ${KIPFLOW_PEOPLE_MAX} people, since every one listed is billed`, async () => {
    const { fetcher, calls } = service({ people: [] });
    await source(fetcher).people({ ...lookup, limit: 40 });
    expect(calls[1]!.body!.$size).toBe(KIPFLOW_PEOPLE_MAX);
  });

  it("tells what each step cost, in the ledger's unit, as the service says it", async () => {
    const { fetcher } = service({
      people: [person("ana", "Ana Souza", "Diretora")],
      emails: { ana: [{ address: "ana@acme.com.br", validation_status: "ENTREGAVEL" }] },
    });
    const onCost = vi.fn();
    await source(fetcher).people({ ...lookup, limit: 1 }, onCost);
    const total = onCost.mock.calls.reduce((sum, [micros]) => sum + (micros as number), 0);
    expect(total).toBe(brlToCostMicros(0.07) + brlToCostMicros(0.49) + brlToCostMicros(0.13));
  });

  it("is not set up without a key, and asks nothing", async () => {
    const { fetcher } = service();
    expect(await source(fetcher, null).configured()).toBe(false);
    expect(await source(fetcher, null).people(lookup)).toEqual([]);
    expect(await source(fetcher).configured()).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("lets a failure of the service out, so the next service is asked", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 402 }));
    const failure = await source(fetcher)
      .people(lookup)
      .catch((error: unknown) => error);
    expect((failure as EnrichmentCallError).kind).toBe("out_of_balance");
  });
});
