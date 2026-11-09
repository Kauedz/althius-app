import { describe, expect, it, vi } from "vitest";
import { normalizeEvidence, sourceCall, TregSignalCollector } from "./treg-signal-collector.js";

const credentials = async () => ({ baseUrl: "https://treg.test/", token: "tk" });
const tag = { organizationId: "org_1", spaceId: "ws_1" };

function answer(body: unknown, cost?: string) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json", ...(cost ? { "X-Treg-Cost-Micro": cost } : {}) },
  });
}

describe("TregSignalCollector", () => {
  it("searches news capped in price, tagged with the customer, and reads the cost", async () => {
    const fetcher = vi.fn(async () =>
      answer(
        {
          output: {
            results: [
              {
                title: "Acme capta R$ 50 milhões",
                url: "https://news.example/acme",
                snippet: "A Acme anunciou uma rodada série B.",
                date: "2026-10-30T10:00:00Z",
              },
            ],
          },
          raw: { vendor: "secret" },
          _treg: { cost_micro: 900 },
        },
        "1200",
      ),
    );
    const onCost = vi.fn();
    const collector = new TregSignalCollector({ credentials, fetcher: fetcher as never });
    const result = await collector.collect({ name: "Acme", topic: "rodada" }, "news", tag, onCost);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://treg.test/call/treg.web.search.news");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ q: "Acme rodada", limit: 10 });
    expect(init.headers).toMatchObject({
      "X-Treg-Token": "tk",
      "X-Treg-Route-Max-Cost": "0.02",
      "X-Treg-Meta": "customer=org_1,workspace=ws_1,feature=signals",
    });
    expect(result.costMicros).toBe(1200);
    expect(onCost).toHaveBeenCalledWith(1200);
    expect(result.items).toEqual([
      {
        sourceId: "news",
        url: "https://news.example/acme",
        title: "Acme capta R$ 50 milhões",
        snippet: "A Acme anunciou uma rodada série B.",
        publishedAt: "2026-10-30T10:00:00.000Z",
        dedupeKey: expect.stringMatching(/^news:[0-9a-f]{24}$/),
      },
    ]);
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("asks the Meta ad library by the company's domain, or by its name, the way the service takes them", () => {
    expect(sourceCall("meta-ads", { name: "Acme", domain: "acme.com.br" })?.params).toEqual({
      company_domain: "acme.com.br",
    });
    expect(sourceCall("meta-ads", { name: "Acme" })?.params).toEqual({ company_name: "Acme" });
  });

  it("searches LinkedIn jobs of the last month, in Brazil, by the company's name", () => {
    expect(sourceCall("linkedin-jobs", { name: "Acme" })?.params).toEqual({
      query: "Acme",
      location: "Brazil",
      posted: "month",
      // A page holds up to 60 cards, for the same price, and most are other companies' that the filter drops.
      limit: 60,
    });
  });

  it("reads the answer of a provider's own endpoint, which comes without the router's output wrapper", async () => {
    const fetcher = vi.fn(async () =>
      answer({
        meta: { elapsed_ms: 5 },
        recipe: "linkedin-jobs",
        rows: [
          {
            company: "Acme Cargas",
            title: "Comprador",
            location: "Santos, SP",
            posted_on: "2026-11-04",
            url: "https://www.linkedin.com/jobs/view/9",
          },
        ],
      }),
    );
    const collector = new TregSignalCollector({ credentials, fetcher: fetcher as never });
    const result = await collector.collect({ name: "Acme Cargas" }, "linkedin-jobs", tag);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      title: "Comprador",
      publishedAt: "2026-11-04T00:00:00.000Z",
    });
  });

  it("reads LinkedIn posts, whose list is `elements`, whose link is `linkedinUrl` and whose date is an object", () => {
    const items = normalizeEvidence("linkedin-posts", {
      elements: [
        {
          linkedinUrl: "https://www.linkedin.com/posts/acme_novo-1",
          content: "Abrimos a nova unidade de Santos.",
          postedAt: {
            timestamp: 1793990280804,
            date: "2026-11-06T18:38:00.804Z",
            postedAgoText: "2 days ago",
          },
        },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      url: "https://www.linkedin.com/posts/acme_novo-1",
      snippet: "Abrimos a nova unidade de Santos.",
      publishedAt: "2026-11-06T18:38:00.804Z",
    });
  });

  it("reads Google ads, which name the advertiser and give an ad link and the dates it was shown", () => {
    const items = normalizeEvidence("google-ads", {
      ads: [
        {
          advertiserName: "Acme Cargas Ltda",
          adUrl: "https://adstransparency.google.com/advertiser/AR1/creative/CR1",
          format: "text",
          firstShown: "2026-10-01",
          lastShown: "2026-11-05",
        },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: "Acme Cargas Ltda",
      url: "https://adstransparency.google.com/advertiser/AR1/creative/CR1",
      publishedAt: "2026-10-01T00:00:00.000Z",
    });
  });

  it("keeps only the job cards of the company asked about, with their date and where they are", async () => {
    const fetcher = vi.fn(async () =>
      answer({
        output: {
          rows: [
            {
              company: "Acme Cargas Ltda",
              title: "Analista de Compras",
              location: "São Paulo, SP",
              posted_on: "2026-11-02",
              url: "https://www.linkedin.com/jobs/view/1",
            },
            {
              company: "Outra Empresa S.A.",
              title: "Analista de Compras",
              location: "Campinas, SP",
              posted_on: "2026-11-03",
              url: "https://www.linkedin.com/jobs/view/2",
            },
          ],
        },
        _treg: { cost_micro: 450 },
      }),
    );
    const collector = new TregSignalCollector({ credentials, fetcher: fetcher as never });
    const result = await collector.collect({ name: "Acme Cargas" }, "linkedin-jobs", tag);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      title: "Analista de Compras",
      url: "https://www.linkedin.com/jobs/view/1",
      publishedAt: "2026-11-02T00:00:00.000Z",
    });
    expect(result.items[0]?.snippet).toContain("São Paulo, SP");
  });

  it("asks GET endpoints with a query string", async () => {
    const fetcher = vi.fn(async () =>
      answer({ output: { posts: [] }, _treg: { cost_micro: 300 } }),
    );
    const collector = new TregSignalCollector({ credentials, fetcher: fetcher as never });
    const result = await collector.collect(
      { name: "Acme", linkedin: "https://www.linkedin.com/company/acme-br/" },
      "linkedin-posts",
      tag,
    );
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://treg.test/call/harvestapi.linkedin.company.posts?companyUniversalName=acme-br&page=1",
    );
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(result.costMicros).toBe(300);
  });

  it("finds the place first, then its reviews, adding both costs", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(answer({ output: { places: [{ place_id: "p1" }] } }, "500"))
      .mockResolvedValueOnce(
        answer(
          { output: { reviews: [{ review_text: "Atendimento demorado", date: "1730000000" }] } },
          "700",
        ),
      );
    const collector = new TregSignalCollector({ credentials, fetcher: fetcher as never });
    const result = await collector.collect({ name: "Acme" }, "maps-reviews", tag);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String((fetcher.mock.calls[1] as [string, RequestInit])[1].body))).toEqual({
      place_id: "p1",
    });
    expect(result.costMicros).toBe(1200);
    expect(result.items[0]).toMatchObject({
      title: "Atendimento demorado",
      publishedAt: "2024-10-27T03:33:20.000Z",
    });
  });

  it("skips a source the target cannot feed, without a call", async () => {
    const fetcher = vi.fn();
    const collector = new TregSignalCollector({ credentials, fetcher: fetcher as never });
    const result = await collector.collect({ name: "Acme" }, "instagram", tag);
    expect(result).toEqual({
      sourceId: "instagram",
      items: [],
      costMicros: 0,
      error: "missing_target",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("reports a failed call with what it still cost", async () => {
    const fetcher = vi.fn(
      async () => new Response("no", { status: 502, headers: { "X-Treg-Cost-Micro": "100" } }),
    );
    const collector = new TregSignalCollector({ credentials, fetcher: fetcher as never });
    const result = await collector.collect({ name: "Acme" }, "youtube", tag);
    expect(result.error).toContain("502");
    expect(result.costMicros).toBe(100);
  });

  it("never calls Treg for an Apify source", async () => {
    const fetcher = vi.fn();
    const collector = new TregSignalCollector({ credentials, fetcher: fetcher as never });
    const result = await collector.collect({ name: "Acme" }, "reclame-aqui", tag);
    expect(result.error).toBe("connector_source");
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("normalizeEvidence", () => {
  it("keeps the same key for the same item and drops repeats and rows with nothing to show", () => {
    const output = {
      jobs: [
        { job_title: "SDR", job_url: "https://linkedin.com/jobs/1", posted_at: "2026-11-01" },
        { job_title: "SDR", job_url: "https://linkedin.com/jobs/1", posted_at: "2026-11-01" },
        { salary: 10 },
      ],
    };
    const items = normalizeEvidence("linkedin-jobs", output);
    expect(items).toHaveLength(1);
    expect(normalizeEvidence("linkedin-jobs", output)[0]?.dedupeKey).toBe(items[0]?.dedupeKey);
  });

  it("drops links that are not web links", () => {
    expect(
      normalizeEvidence("web", [{ title: "x", url: "javascript:alert(1)" }])[0]?.url,
    ).toBeNull();
  });
});
