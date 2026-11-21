import { describe, expect, it, vi } from "vitest";
import {
  isOwnCompanyDomain,
  linkedinActorPostedWithin,
  linkedinJobsSearchUrls,
  mapGupyJobRows,
  mapLinkedinJobRows,
  mapMetaAdsRows,
} from "./discovery-actor-mappers.js";
import { DiscoveryActorRegistry, expandActorInput } from "./discovery-actor-registry.js";

describe("discovery-actor-mappers", () => {
  it("filters social, shorteners, app stores, landing builders, and bare .br SLDs", () => {
    expect(isOwnCompanyDomain("https://www.viasoft.com.br/erp")).toBe("viasoft.com.br");
    expect(isOwnCompanyDomain("https://wa.me/5511999990000")).toBeNull();
    expect(isOwnCompanyDomain("https://play.google.com/store/apps/details?id=x")).toBeNull();
    expect(isOwnCompanyDomain("https://idea.rds.land/lp")).toBeNull();
    expect(isOwnCompanyDomain("https://inf.br")).toBeNull();
    expect(isOwnCompanyDomain("https://linktr.ee/acme")).toBeNull();
  });

  it("maps curious_coder snake_case and apify camelCase Meta ads while extracting caption domains", () => {
    const rows = [
      {
        ad_archive_id: "111",
        page_id: "p1",
        page_name: "Calima ERP",
        start_date_formatted: "2026-11-10T12:00:00.000Z",
        snapshot: {
          page_name: "Calima ERP",
          title: "Sistema Contábil",
          link_url: "https://l.instagram.com/?u=x",
          caption: "Acesse calima.com.br para testar",
          body: { text: "Fale com João (11) 99999-0000" },
        },
      },
      {
        adArchiveID: "222",
        pageID: "p2",
        pageName: "Omie",
        snapshot: { pageName: "Omie", linkUrl: "https://www.omie.com.br" },
      },
    ];
    const items = mapMetaAdsRows(rows, "anuncios-meta");
    expect(items[0]).toMatchObject({
      name: "Calima ERP",
      advertiserKey: "p1",
      domain: "calima.com.br",
      domainOrigin: "scraped",
      evidence: { phrase: "Sistema Contábil", url: "https://www.facebook.com/ads/library/?id=111" },
    });
    expect(JSON.stringify(items[0])).not.toContain("João");
    expect(items[1]?.domain).toBe("omie.com.br");
  });

  it("builds LinkedIn search URLs with geoId=106057199&location=Brazil", () => {
    const urls = linkedinJobsSearchUrls(["Vendedor"], "SP");
    expect(urls).toHaveLength(1);
    const parsed = new URL(urls[0]!);
    expect(parsed.searchParams.get("geoId")).toBe("106057199");
    expect(parsed.searchParams.get("location")).toBe("Brazil");
    expect(parsed.searchParams.get("keywords")).toContain("Vendedor");
    expect(parsed.searchParams.get("f_TPR")).toBe("r2592000");
  });

  it("gives each LinkedIn source the code for the window asked", () => {
    const tpr = (window: "24h" | "48h" | "3d" | "7d" | "30d") =>
      new URL(linkedinJobsSearchUrls(["SDR"], undefined, window)[0]!).searchParams.get("f_TPR");
    expect(tpr("24h")).toBe("r86400");
    expect(tpr("48h")).toBe("r172800");
    expect(tpr("3d")).toBe("r259200");
    expect(tpr("7d")).toBe("r604800");
    // Actors whose date field takes a day, a week or a month get the narrowest one that holds the window.
    expect(linkedinActorPostedWithin("24h")).toBe("r86400");
    expect(linkedinActorPostedWithin("48h")).toBe("r604800");
    expect(linkedinActorPostedWithin("7d")).toBe("r604800");
    expect(linkedinActorPostedWithin("30d")).toBe("r2592000");
    expect(linkedinActorPostedWithin()).toBe("r2592000");
    expect(
      expandActorInput(
        { datePosted: "{{postedWithin}}", limit: "{{limit}}" },
        { limit: 5, postedWithin: "r604800" },
      ),
    ).toEqual({ datePosted: "r604800", limit: 5 });
    expect(expandActorInput({ publishedAt: "{{postedWithin}}" }, { limit: 5 })).toEqual({
      publishedAt: "r2592000",
    });
  });

  it("maps LinkedIn and Gupy job postings cleanly", () => {
    const li = mapLinkedinJobRows(
      [
        {
          companyName: "Aquila Aceleradora Comercial",
          companyWebsite: "https://www.aquilaaceleradora.com.br",
          companyLinkedinUrl: "https://www.linkedin.com/company/aquila",
          location: "Florianópolis, Santa Catarina, Brazil",
          companyEmployeesCount: 45,
          title: "Executivo de Vendas B2B",
          link: "https://www.linkedin.com/jobs/view/123",
        },
      ],
      "abertura-de-vagas",
    );
    expect(li[0]).toMatchObject({
      name: "Aquila Aceleradora Comercial",
      domain: "aquilaaceleradora.com.br",
      city: "Florianópolis",
      state: "SC",
      employees: 45,
    });

    const gupy = mapGupyJobRows(
      [{ companyName: "Translog", name: "Motorista", city: "Campinas", state: "SP" }],
      "abertura-de-vagas",
    );
    expect(gupy[0]).toMatchObject({ name: "Translog", city: "Campinas", state: "SP" });
  });
});

describe("DiscoveryActorRegistry", () => {
  it("expands urlObjects/urls/queries/limit templates and falls back when primary actor fails", async () => {
    const expanded = expandActorInput(
      { urls: "{{urlObjects}}", count: "{{limit}}", "scrapePageAds.countryCode": "{{country}}" },
      { urls: ["https://www.facebook.com/ads/library/?q=erp"], limit: 40, country: "br" },
    );
    expect(expanded).toEqual({
      urls: [{ url: "https://www.facebook.com/ads/library/?q=erp" }],
      count: 40,
      "scrapePageAds.countryCode": "BR",
    });

    const seenPrimaryUrls: string[] = [];
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes("curious_coder~facebook-ads-library-scraper")) {
        seenPrimaryUrls.push(url);
        return new Response(JSON.stringify({}), { status: 500 });
      }
      return Response.json([
        {
          pageID: "p1",
          pageName: "Omie",
          snapshot: { pageName: "Omie", linkUrl: "https://omie.com.br" },
        },
      ]);
    });

    const registry = new DiscoveryActorRegistry();
    const res = await registry.runSignal({
      signal: "anuncios-meta",
      token: "tok",
      variables: {
        urls: ["https://www.facebook.com/ads/library/?q=erp"],
        limit: 20,
        country: "BR",
      },
      maxChargeUsd: 0.5,
      fetcher: fetcher as never,
    });
    expect(seenPrimaryUrls).toHaveLength(2);
    expect(seenPrimaryUrls[0]).toContain("build=2.7.29");
    expect(seenPrimaryUrls[1]).not.toContain("build=");
    expect(res.actorId).toBe("apify~facebook-ads-scraper");
    expect(res.items[0]?.domain).toBe("omie.com.br");
  });

  it("retries without pinned build when Apify rejects a build tag", async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes("build=2.7.29")) {
        return new Response(JSON.stringify({ error: { type: "unknown-build-tag" } }), {
          status: 403,
        });
      }
      return Response.json([
        {
          page_id: "p2",
          page_name: "Omie",
          snapshot: { page_name: "Omie", link_url: "https://omie.com.br" },
        },
      ]);
    });

    const registry = new DiscoveryActorRegistry();
    const res = await registry.runSignal({
      signal: "anuncios-meta",
      token: "tok",
      variables: {
        urls: ["https://www.facebook.com/ads/library/?q=erp"],
        limit: 20,
        country: "BR",
      },
      maxChargeUsd: 0.5,
      fetcher: fetcher as never,
    });
    expect(res.actorId).toBe("curious_coder~facebook-ads-library-scraper");
    expect(res.items[0]?.domain).toBe("omie.com.br");
  });
});
