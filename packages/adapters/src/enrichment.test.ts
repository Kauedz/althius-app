import { isRetryableError } from "@althius/core";
import { describe, expect, it, vi } from "vitest";
import {
  CALL_TIMEOUT_MS,
  callTimeoutMs,
  EnrichmentCallError,
  type EnrichmentProvider,
  planEnrichment,
  RoutedEnrichment,
  runEnrichment,
} from "./enrichment.js";

/** A tool call, planned and run, without any charge. */
async function enrichmentFromTool(provider: EnrichmentProvider, args: Record<string, unknown>) {
  const plan = planEnrichment(args);
  return "error" in plan ? plan : runEnrichment(provider, plan);
}

const credentials = async () => ({ baseUrl: "https://enrich.example", token: "tok" });
const answer = (output: unknown, status = 200) =>
  new Response(
    JSON.stringify({ output, raw: { secretVendorField: 1 }, _treg: { served_by: "acme" } }),
    {
      status,
    },
  );
function provider(fetcher: typeof fetch): EnrichmentProvider {
  return new RoutedEnrichment({ credentials, fetcher });
}

describe("RoutedEnrichment", () => {
  it("looks a person up from what is known, with the token and a spending ceiling", async () => {
    const fetcher = vi.fn(async () =>
      answer({
        full_name: "Ada Lovelace",
        title: "CTO",
        company: "Acme",
        company_domain: "acme.test",
        linkedin_url: "https://linkedin.com/in/ada",
        location: "London",
      }),
    );
    const person = await provider(fetcher as never).person({ email: "ada@acme.test" });

    expect(person).toEqual({
      fullName: "Ada Lovelace",
      title: "CTO",
      company: "Acme",
      companyDomain: "acme.test",
      linkedinUrl: "https://linkedin.com/in/ada",
      location: "London",
    });
    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      { method: string; headers: Record<string, string>; body: string },
    ];
    expect(url).toBe("https://enrich.example/call/treg.people.enrich");
    expect(init.method).toBe("POST");
    expect(init.headers["X-Treg-Token"]).toBe("tok");
    expect(Number(init.headers["X-Treg-Route-Max-Cost"])).toBeLessThanOrEqual(0.25);
    expect(JSON.parse(init.body)).toEqual({ email: "ada@acme.test" });
  });

  it("sends the person's name and domain together, and only what it was given", async () => {
    const fetcher = vi.fn(async () => answer({ full_name: "Ada Lovelace" }));
    await provider(fetcher as never).person({ fullName: "Ada Lovelace", domain: "acme.test" });
    const body = JSON.parse(
      (fetcher.mock.calls[0] as unknown as [string, { body: string }])[1].body,
    );
    expect(body).toEqual({ full_name: "Ada Lovelace", domain: "acme.test" });
  });

  it("looks a company up", async () => {
    const fetcher = vi.fn(async () =>
      answer({
        name: "Acme",
        domain: "acme.test",
        industry: "Logistics",
        employees: "51-200",
        founded: 2012,
        location: "Santos",
        description: "Freight.",
      }),
    );
    expect(await provider(fetcher as never).company({ domain: "acme.test" })).toEqual({
      name: "Acme",
      domain: "acme.test",
      description: "Freight.",
      industry: "Logistics",
      employees: "51-200",
      founded: 2012,
      location: "Santos",
    });
    expect(String((fetcher.mock.calls[0] as unknown as [string])[0])).toBe(
      "https://enrich.example/call/treg.companies.enrich",
    );
  });

  it("finds a work email", async () => {
    const fetcher = vi.fn(async () =>
      answer({ email: "ada@acme.test", confidence: 0.9, verified: true }),
    );
    expect(
      await provider(fetcher as never).workEmail({ linkedinUrl: "https://linkedin.com/in/ada" }),
    ).toEqual({ email: "ada@acme.test", confidence: 0.9, verified: true });
    expect(String((fetcher.mock.calls[0] as unknown as [string])[0])).toBe(
      "https://enrich.example/call/treg.people.email.find",
    );
  });

  it("returns null on a miss, and never exposes the vendor's raw answer or name", async () => {
    const miss = await provider(vi.fn(async () => answer({ full_name: null })) as never).person({
      email: "x@y.test",
    });
    expect(miss).toBeNull();
    const found = await provider(vi.fn(async () => answer({ full_name: "Ada" })) as never).person({
      email: "x@y.test",
    });
    expect(JSON.stringify(found)).not.toMatch(/secretVendorField|acme|served/i);
  });

  it("tells what a lookup cost, in millionths of a dollar, when the service says", async () => {
    const withCost = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ output: { full_name: "Ada" }, _treg: { cost_micro: 4950 } }),
          { status: 200 },
        ),
    );
    const costs: number[] = [];
    await provider(withCost as never).person({ email: "a@b.test" }, (micros) => costs.push(micros));
    expect(costs).toEqual([4950]);
  });

  it("tells the cost of a miss too, because a miss can be billed", async () => {
    const miss = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ output: { full_name: null }, _treg: { cost_micro: "120" } }),
          {
            status: 200,
          },
        ),
    );
    const costs: number[] = [];
    expect(
      await provider(miss as never).person({ email: "a@b.test" }, (micros) => costs.push(micros)),
    ).toBeNull();
    expect(costs).toEqual([120]);
  });

  it("says nothing about cost when the service does not report one", async () => {
    const costs: number[] = [];
    await provider(vi.fn(async () => answer({ full_name: "Ada" })) as never).person(
      { email: "a@b.test" },
      (micros) => costs.push(micros),
    );
    expect(costs).toEqual([]);
  });

  it("throws EnrichmentCallError with status on HTTP failure", async () => {
    const err = await provider(vi.fn(async () => answer({}, 401)) as never)
      .person({ email: "a@b.test" })
      .then(
        () => null,
        (error) => error,
      );
    expect(err).toBeInstanceOf(EnrichmentCallError);
    expect(err).toMatchObject({ kind: "unavailable", status: 401 });
    expect(String(err)).not.toMatch(/tok|treg/i);
  });

  it("tells an account with no credit from a passing fault", async () => {
    const fetcher = vi.fn(async () => answer({}, 402));
    const err = await provider(fetcher as never)
      .people({ domain: "acme.test", roles: ["compras", "suprimentos", "diretor"], limit: 3 })
      .then(
        () => null,
        (error) => error,
      );
    expect(err).toBeInstanceOf(EnrichmentCallError);
    expect(err).toMatchObject({ kind: "out_of_balance", status: 402 });
    expect(String(err)).not.toMatch(/tok|treg/i);
  });

  it("looks nothing up before an admin has saved a key", async () => {
    const fetcher = vi.fn();
    const none = new RoutedEnrichment({
      credentials: async () => undefined,
      fetcher: fetcher as never,
    });
    await expect(none.person({ email: "x@y.test" })).rejects.toThrow("Enrichment is not set up");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("throws a retryable error when rate limited or broken, and a plain one when it cannot identify", async () => {
    await expect(
      provider(vi.fn(async () => answer({}, 429)) as never).person({ email: "a@b.test" }),
    ).rejects.toSatisfy(isRetryableError);
    await expect(
      provider(vi.fn(async () => answer({}, 503)) as never).person({ email: "a@b.test" }),
    ).rejects.toSatisfy(isRetryableError);
    const unidentified = provider(vi.fn(async () => answer({}, 422)) as never);
    await expect(unidentified.person({ email: "a@b.test" })).rejects.not.toSatisfy(
      isRetryableError,
    );
  });

  it("rejects with unavailable on timeout when the fetcher never answers", async () => {
    vi.useFakeTimers();
    try {
      const hangingFetcher = vi.fn(() => new Promise<Response>(() => {}));
      const promise = provider(hangingFetcher as never).person({ email: "a@b.test" });
      const expectation = expect(promise).rejects.toMatchObject({
        kind: "unavailable",
      });
      await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS + 1000);
      await expectation;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("planning and running a lookup", () => {
  const found = { fullName: "Ada" };
  const make = () => ({
    person: vi.fn(async () => found),
    company: vi.fn(async () => ({ name: "Acme" })),
    workEmail: vi.fn(async () => ({ email: "a@b.test" })),
  });

  it("routes by kind and returns the data", async () => {
    const p = make();
    expect(await enrichmentFromTool(p as never, { kind: "person", email: "a@b.test" })).toEqual({
      found: true,
      data: found,
    });
    expect(await enrichmentFromTool(p as never, { kind: "company", domain: "acme.test" })).toEqual({
      found: true,
      data: { name: "Acme" },
    });
    expect(
      await enrichmentFromTool(p as never, {
        kind: "email",
        linkedinUrl: "https://linkedin.com/in/a",
      }),
    ).toEqual({ found: true, data: { email: "a@b.test" } });
  });

  it("says nothing was found, rather than an error, on a miss", async () => {
    const p = make();
    p.person.mockResolvedValue(null as never);
    expect(await enrichmentFromTool(p as never, { kind: "person", email: "a@b.test" })).toEqual({
      found: false,
    });
  });

  it("asks for more when too little was given, without calling the service", async () => {
    const p = make();
    expect(await enrichmentFromTool(p as never, { kind: "person" })).toEqual({
      error: "Give an email, a LinkedIn URL, or a name with a company domain.",
    });
    expect(await enrichmentFromTool(p as never, { kind: "company" })).toEqual({
      error: "Give a domain, a name or a LinkedIn URL.",
    });
    expect(await enrichmentFromTool(p as never, { kind: "email", fullName: "Ada" })).toEqual({
      error: "Give a LinkedIn URL, or a name with a company domain.",
    });
    expect(await enrichmentFromTool(p as never, { kind: "other" })).toEqual({
      error: "kind must be person, company or email.",
    });
    expect(p.person).not.toHaveBeenCalled();
  });

  it("reports a failure as unavailable, without the service's own words", async () => {
    const p = make();
    p.person.mockRejectedValue(new Error("vendor said: key tok123 expired") as never);
    const result = await enrichmentFromTool(p as never, { kind: "person", email: "a@b.test" });
    expect(result).toEqual({ error: "Lookup is unavailable right now. Try again later." });
    expect(JSON.stringify(result)).not.toMatch(/tok123|vendor/i);
  });

  it("reports a missing key as not set up, distinct from unavailable", async () => {
    const p = make();
    p.person.mockRejectedValue(
      new EnrichmentCallError("not_configured", "Enrichment is not set up") as never,
    );
    expect(await enrichmentFromTool(p as never, { kind: "person", email: "a@b.test" })).toEqual({
      error: "Lookup is not set up.",
    });
  });
});

describe("RoutedEnrichment, the people of a buying committee", () => {
  const bodyOf = (fetcher: { mock: { calls: unknown[][] } }, call = 0) =>
    JSON.parse((fetcher.mock.calls[call] as [string, { body: string }])[1].body);

  it("asks for each role at the company's domain and reads the people it finds", async () => {
    const fetcher = vi.fn(async () =>
      answer({
        people: [
          {
            full_name: "Rita Souza",
            title: "Diretora de Compras",
            linkedin_url: "https://linkedin.com/in/rita",
            email: "rita@acme.test",
            phone: "+5511999990000",
          },
          { name: "Caio Lima", headline: "Gerente de Suprimentos" },
        ],
      }),
    );
    const found = await provider(fetcher as never).people({
      domain: "acme.test",
      roles: ["Compras"],
      limit: 2,
    });
    expect(found).toEqual([
      {
        fullName: "Rita Souza",
        title: "Diretora de Compras",
        linkedinUrl: "https://linkedin.com/in/rita",
        email: "rita@acme.test",
        phone: "+5511999990000",
      },
      { fullName: "Caio Lima", title: "Gerente de Suprimentos" },
    ]);
    const [url] = fetcher.mock.calls[0] as unknown as [string];
    expect(url).toBe("https://enrich.example/call/treg.people.search");
    expect(bodyOf(fetcher)).toEqual({ company_domain: "acme.test", title: "Compras", limit: 2 });
  });

  it("reads the LinkedIn profile Treg answers as profile_url", async () => {
    const fetcher = vi.fn(async () =>
      answer({
        people: [
          {
            name: "Bia Rocha",
            profile_url: "https://www.linkedin.com/in/bia-rocha",
            title: "Diretora Comercial",
            company_domain: "acme.test",
          },
          { name: "Leo Dias", profile_url: "https://acme.test/team/leo", title: "Gerente" },
        ],
      }),
    );
    const found = await provider(fetcher as never).people({
      domain: "acme.test",
      roles: ["Comercial"],
      limit: 2,
    });
    expect(found[0]).toMatchObject({ linkedinUrl: "https://www.linkedin.com/in/bia-rocha" });
    expect(found[1]?.linkedinUrl).toBeUndefined();
  });

  it("describes the person in words when the company has no domain", async () => {
    const fetcher = vi.fn(async () => answer({ people: [] }));
    await provider(fetcher as never).people({
      company: "Acme Cargas",
      roles: ["Diretor de Compras"],
      limit: 3,
    });
    expect(bodyOf(fetcher)).toEqual({ q: "Diretor de Compras at Acme Cargas", limit: 3 });
  });

  it("searches every role at once, never repeating a person", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        answer({
          people: [{ full_name: "Rita Souza", linkedin_url: "https://linkedin.com/in/rita" }],
        }),
      )
      .mockResolvedValueOnce(
        answer({
          people: [
            { full_name: "Rita Souza", linkedin_url: "https://linkedin.com/in/rita" },
            { full_name: "Caio Lima" },
          ],
        }),
      );
    const found = await provider(fetcher as never).people({
      domain: "acme.test",
      roles: ["Compras", "Suprimentos", "Logística"],
      limit: 2,
    });
    expect(found.map((person) => person.fullName)).toEqual(["Rita Souza", "Caio Lima"]);
    // The three roles and everyone listed there, all at once.
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("leaves out a row with no name, and asks once with no role at all", async () => {
    const fetcher = vi.fn(async () =>
      answer({ people: [{ title: "Diretor" }, { full_name: "Ana" }] }),
    );
    const found = await provider(fetcher as never).people({
      domain: "acme.test",
      roles: [],
      limit: 5,
    });
    expect(found).toEqual([{ fullName: "Ana" }]);
    expect(bodyOf(fetcher)).toEqual({ company_domain: "acme.test", limit: 5 });
  });

  it("reports what the searches cost, together", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ output: { people: [] }, _treg: { cost_micro: 1500 } })),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ output: { people: [] }, _treg: { cost_micro: 2500 } })),
      );
    const onCost = vi.fn();
    await provider(fetcher as never).people(
      { domain: "acme.test", roles: ["A", "B"], limit: 2 },
      onCost,
    );
    expect(onCost.mock.calls.reduce((sum, [micros]) => sum + micros, 0)).toBe(4000);
  });

  it("finds a phone from the profile, and answers null when there is none", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(answer({ phone: "+5511999990000" }))
      .mockResolvedValueOnce(answer({ phone: null }));
    const lookup = provider(fetcher as never);
    expect(await lookup.phone({ linkedinUrl: "https://linkedin.com/in/rita" })).toBe(
      "+5511999990000",
    );
    expect(await lookup.phone({ fullName: "Caio Lima", domain: "acme.test" })).toBeNull();
    const [url] = fetcher.mock.calls[0] as unknown as [string];
    expect(url).toBe("https://enrich.example/call/treg.people.phone.find");
    expect(bodyOf(fetcher, 0)).toEqual({ linkedin_url: "https://linkedin.com/in/rita" });
    expect(bodyOf(fetcher, 1)).toEqual({ full_name: "Caio Lima", domain: "acme.test" });
  });

  it("tries once with no role when role search returns empty and there was no error", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(answer({ people: [] }))
      .mockResolvedValueOnce(
        answer({ people: [{ full_name: "Ana Silva", title: "Gerente Geral" }] }),
      );
    const found = await provider(fetcher as never).people({
      domain: "acme.test",
      roles: ["Compras"],
      limit: 2,
    });
    expect(found).toEqual([{ fullName: "Ana Silva", title: "Gerente Geral" }]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(bodyOf(fetcher, 0)).toEqual({
      company_domain: "acme.test",
      title: "Compras",
      limit: 2,
    });
    expect(bodyOf(fetcher, 1)).toEqual({ company_domain: "acme.test", limit: 2 });
  });

  it("throws lastError when all role attempts throw errors", async () => {
    const fetcher = vi.fn(async () => {
      throw new EnrichmentCallError("unavailable", "Search failed");
    });
    await expect(
      provider(fetcher as never).people({
        domain: "acme.test",
        roles: ["Compras"],
        limit: 2,
      }),
    ).rejects.toThrow("Search failed");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

describe("RoutedEnrichment, company LinkedIn and employees", () => {
  const bodyOf = (fetcher: { mock: { calls: unknown[][] } }, call = 0) =>
    JSON.parse((fetcher.mock.calls[call] as [string, { body: string }])[1].body);

  it("finds company LinkedIn from domain (cleaning https and www)", async () => {
    const fetcher = vi.fn(async () =>
      answer({
        found: true,
        company_linkedin_url: "https://www.linkedin.com/company/exemplo",
        company_name: "Exemplo",
      }),
    );
    const url = await provider(fetcher as never).companyLinkedin!({
      domain: "https://www.exemplo.com.br/sobre",
    });
    expect(url).toBe("https://www.linkedin.com/company/exemplo");
    const [callUrl] = fetcher.mock.calls[0] as unknown as [string];
    expect(callUrl).toBe("https://enrich.example/call/blitzapi.companies.domain-to-linkedin");
    expect(bodyOf(fetcher, 0)).toEqual({ domain: "exemplo.com.br" });
  });

  it("returns null when domain is not found on LinkedIn", async () => {
    const fetcher = vi.fn(async () =>
      answer({
        found: false,
      }),
    );
    const url = await provider(fetcher as never).companyLinkedin!({
      domain: "desconhecido.com.br",
    });
    expect(url).toBeNull();
  });

  it("finds company LinkedIn by name using company enrich when no domain is provided", async () => {
    const fetcher = vi.fn(async () =>
      answer({
        name: "Acme Brasil",
        linkedin_url: "https://www.linkedin.com/company/acme-brasil",
      }),
    );
    const url = await provider(fetcher as never).companyLinkedin!({
      name: "Acme Brasil",
    });
    expect(url).toBe("https://www.linkedin.com/company/acme-brasil");
    const [callUrl] = fetcher.mock.calls[0] as unknown as [string];
    expect(callUrl).toBe("https://enrich.example/call/treg.companies.enrich");
    expect(bodyOf(fetcher, 0)).toEqual({ name: "Acme Brasil" });
  });

  it("maps employees list from LinkedIn without email or phone, using headline or current job title", async () => {
    const fetcher = vi.fn(async () =>
      answer({
        results: [
          {
            full_name: "Ana Exemplo",
            headline: "Diretora de Compras",
            linkedin_url: "https://www.linkedin.com/in/ana-exemplo",
            experiences: [{ job_title: "Diretora de Compras", job_is_current: true }],
          },
          {
            full_name: "Bruno Exemplo",
            headline: "",
            linkedin_url: "https://www.linkedin.com/in/bruno-exemplo",
            experiences: [
              { job_title: "Gerente Antigo", job_is_current: false },
              { job_title: "Gerente de Suprimentos", job_is_current: true },
            ],
          },
        ],
        results_length: 2,
      }),
    );
    const employees = await provider(fetcher as never).linkedinEmployees!({
      companyLinkedinUrl: "https://www.linkedin.com/company/exemplo",
      limit: 5,
    });
    expect(employees).toEqual([
      {
        fullName: "Ana Exemplo",
        title: "Diretora de Compras",
        linkedinUrl: "https://www.linkedin.com/in/ana-exemplo",
      },
      {
        fullName: "Bruno Exemplo",
        title: "Gerente de Suprimentos",
        linkedinUrl: "https://www.linkedin.com/in/bruno-exemplo",
      },
    ]);
    const [callUrl] = fetcher.mock.calls[0] as unknown as [string];
    expect(callUrl).toBe("https://enrich.example/call/blitzapi.people.employee-finder");
    expect(bodyOf(fetcher, 0)).toEqual({
      company_linkedin_url: "https://www.linkedin.com/company/exemplo",
      max_results: 5,
      page: 1,
    });
  });

  it("returns empty list when no employees are found even after filtered retry", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(answer({ results: [] }))
      .mockResolvedValueOnce(answer({ results: [] }));
    const employees = await provider(fetcher as never).linkedinEmployees!({
      companyLinkedinUrl: "https://www.linkedin.com/company/exemplo",
      limit: 10,
    });
    expect(employees).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(bodyOf(fetcher, 1)).toEqual({
      company_linkedin_url: "https://www.linkedin.com/company/exemplo",
      max_results: 10,
      page: 1,
      job_level: ["C-Team", "VP", "Director", "Manager"],
    });
  });
});

describe("RoutedEnrichment cost ceilings", () => {
  it("workEmail sends X-Treg-Route-Max-Cost 0.015 and X-Treg-Route-Exclude harvestapi,orbisearch", async () => {
    const fetcher = vi.fn(async () => answer({ email: "ana.souza@exemplo.com.br" }));
    await provider(fetcher as never).workEmail({
      fullName: "Ana Souza",
      domain: "exemplo.com.br",
    });
    const [, init] = fetcher.mock.calls[0] as unknown as [
      string,
      { method: string; headers: Record<string, string>; body: string },
    ];
    expect(init.headers["X-Treg-Route-Max-Cost"]).toBe("0.015");
    expect(init.headers["X-Treg-Route-Exclude"]).toBe("harvestapi,orbisearch");
  });

  it("phone sends X-Treg-Route-Max-Cost 0.03 and does not send X-Treg-Route-Exclude", async () => {
    const fetcher = vi.fn(async () => answer({ phone: "+5511999990000" }));
    await provider(fetcher as never).phone({
      fullName: "Ana Souza",
      domain: "exemplo.com.br",
    });
    const [, init] = fetcher.mock.calls[0] as unknown as [
      string,
      { method: string; headers: Record<string, string>; body: string },
    ];
    expect(init.headers["X-Treg-Route-Max-Cost"]).toBe("0.03");
    expect(init.headers).not.toHaveProperty("X-Treg-Route-Exclude");
  });

  it("people with domain sends 0.01 and excluded sources on every call", async () => {
    const fetcher = vi.fn(async () => answer({ people: [] }));
    await provider(fetcher as never).people({
      domain: "exemplo.com.br",
      roles: ["Compras", "Suprimentos"],
      limit: 2,
    });
    expect(fetcher).toHaveBeenCalled();
    for (const call of fetcher.mock.calls) {
      const [, init] = call as unknown as [
        string,
        { method: string; headers: Record<string, string>; body: string },
      ];
      expect(init.headers["X-Treg-Route-Max-Cost"]).toBe("0.01");
      expect(init.headers["X-Treg-Route-Exclude"]).toBe(
        "parallel,exa,harvestapi,companyenrich,findymail",
      );
    }
  });

  it("person keeps 0.25", async () => {
    const fetcher = vi.fn(async () => answer({ full_name: "Ana Souza" }));
    await provider(fetcher as never).person({ email: "ana@exemplo.com.br" });
    const [, init] = fetcher.mock.calls[0] as unknown as [
      string,
      { method: string; headers: Record<string, string>; body: string },
    ];
    expect(init.headers["X-Treg-Route-Max-Cost"]).toBe("0.25");
  });

  it("a 402 with route_max_cost resolves with null for workEmail and [] for people without throwing", async () => {
    const fetcherWorkEmail = vi.fn(
      async () =>
        new Response(JSON.stringify({ detail: { error: "route_max_cost" } }), { status: 402 }),
    );
    const emailResult = await provider(fetcherWorkEmail as never).workEmail({
      fullName: "Ana Souza",
      domain: "exemplo.com.br",
    });
    expect(emailResult).toBeNull();

    const fetcherPeople = vi.fn(
      async () =>
        new Response(JSON.stringify({ detail: { error: "route_max_cost" } }), { status: 402 }),
    );
    const peopleResult = await provider(fetcherPeople as never).people({
      domain: "exemplo.com.br",
      roles: ["Compras"],
      limit: 2,
    });
    expect(peopleResult).toEqual([]);
  });

  it("a 402 with insufficient_balance throws EnrichmentCallError with out_of_balance", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ detail: { error: "insufficient_balance" } }), {
          status: 402,
        }),
    );
    await expect(
      provider(fetcher as never).workEmail({
        fullName: "Ana Souza",
        domain: "exemplo.com.br",
      }),
    ).rejects.toMatchObject({
      name: "EnrichmentCallError",
      kind: "out_of_balance",
      status: 402,
    });
  });

  it("reads cost from response header before body, and falls back to charged_micro", async () => {
    const withHeader = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            output: { full_name: "Ana Souza" },
            _treg: { charged_micro: 999 },
          }),
          { status: 200, headers: { "X-Treg-Cost-Micro": "700" } },
        ),
    );
    const costsHeader: number[] = [];
    await provider(withHeader as never).person({ email: "ana@exemplo.com.br" }, (micros) =>
      costsHeader.push(micros),
    );
    expect(costsHeader).toEqual([700]);

    const withoutHeader = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            output: { full_name: "Ana Souza" },
            _treg: { charged_micro: 450 },
          }),
          { status: 200 },
        ),
    );
    const costsBody: number[] = [];
    await provider(withoutHeader as never).person({ email: "ana@exemplo.com.br" }, (micros) =>
      costsBody.push(micros),
    );
    expect(costsBody).toEqual([450]);
  });

  it("workEmail with domain_match false returns null, and with domain_match true returns the email", async () => {
    const fetcherMismatch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            output: { email: "ana@outra.com.br" },
            _treg: { domain_match: false },
          }),
          { status: 200 },
        ),
    );
    const mismatchResult = await provider(fetcherMismatch as never).workEmail({
      fullName: "Ana Souza",
      domain: "exemplo.com.br",
    });
    expect(mismatchResult).toBeNull();

    const fetcherMatch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            output: { email: "ana@exemplo.com.br", confidence: 0.9, verified: true },
            _treg: { domain_match: true },
          }),
          { status: 200 },
        ),
    );
    const matchResult = await provider(fetcherMatch as never).workEmail({
      fullName: "Ana Souza",
      domain: "exemplo.com.br",
    });
    expect(matchResult).toEqual({
      email: "ana@exemplo.com.br",
      confidence: 0.9,
      verified: true,
    });
  });

  it("a 200 miss with ceiling in real format returns null, does not throw, and reports cost 0", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            output: {
              email: null,
              confidence: null,
              first_name: null,
              last_name: null,
              verified: null,
            },
            raw: null,
            _treg: {
              served_by: null,
              outcome: "miss",
              tried: [],
              charged_micro: 0,
              capped: true,
            },
          }),
          {
            status: 200,
            headers: { "X-Treg-Cost-Micro": "0" },
          },
        ),
    );
    const costs: number[] = [];
    const result = await provider(fetcher as never).workEmail(
      { fullName: "Ana Souza", domain: "exemplo.com.br" },
      (micros) => costs.push(micros),
    );
    expect(result).toBeNull();
    expect(costs).toEqual([0]);
  });

  it("callTimeoutMs returns 90s for email, 30s for phone, and CALL_TIMEOUT_MS for enrich", () => {
    expect(callTimeoutMs("treg.people.email.find")).toBe(90_000);
    expect(callTimeoutMs("treg.people.phone.find")).toBe(30_000);
    expect(callTimeoutMs("treg.people.enrich")).toBe(CALL_TIMEOUT_MS);
  });
});
