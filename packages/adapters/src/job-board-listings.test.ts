import { describe, expect, it } from "vitest";
import {
  boardListingRequests,
  cathoListingUrls,
  hydrateJobBoardListings,
  hydrateListingFromJobPage,
  infoJobsListingUrls,
  linkedInGuestListingUrls,
  listingToFoundCompany,
  parseCathoListing,
  parseInfoJobsListing,
  parseLinkedInListing,
  parseRelativeJobDate,
  stripRepeatedTemplateCnpjs,
} from "./job-board-listings.js";
import { isRejectedCompanyName } from "./job-posting-extract.js";

const NOW = new Date("2026-11-25T15:00:00.000Z");

const CATHO_CARD = `
<ul>
  <li data-offer-item="39421687" data-blind="false" class="mb-5">
    <article class="offer highlight">
      <span class="of_highlight mb-1">VAGA PATROCINADA</span>
      <span class="tag pub_hoje mb-2">Publicada Hoje</span>
      <span class="tag rec_ativo mb-2">Recrutador ativo</span>
      <h2 class="title_offer">
        <a href="/vagas/supervisor-de-vendas-internas/39421687" title="Supervisor de Vendas Internas" data-navigation-offer>Supervisor de Vendas Internas</a>
      </h2>
      <p class="mb-2">
        <span class="text-12">STOK D&#xC1;GUA</span>
      </p>
      <p>
        <span class="icon i_job_location"></span>
        <strong>1 vaga</strong>
        - S&#xE3;o Paulo
      </p>
    </article>
  </li>
  <li data-offer-item="39405875" class="mb-5">
    <article class="offer">
      <span class="tag mb-2">Publicada Ontem</span>
      <h2 class="title_offer">
        <a href="/vagas/vendas/39405875" title="Vendas" data-navigation-offer>Vendas</a>
      </h2>
      <p class="mb-2"><span class="text-12">Empresa Confidencial</span></p>
      <p><span class="icon i_job_location"></span><strong>1 vaga</strong> - S&#xE3;o Paulo</p>
    </article>
  </li>
  <li data-offer-item="39344271" class="mb-5">
    <article class="offer">
      <span class="tag mb-2">Publicada em 19/11</span>
      <h2 class="title_offer">
        <a href="/vagas/vendas/39344271" title="vendas" data-navigation-offer>vendas</a>
      </h2>
      <p class="mb-2"><span class="text-12">BLUEBEACH</span></p>
      <p><span class="icon i_job_location"></span><strong>1 vaga</strong> - S&#xE3;o Paulo</p>
    </article>
  </li>
</ul>
`;

const INFOJOBS_CARD = `
<div id="vacancy11894217" data-id="11894217" class="pt-24 js_vacancyLoad js_cardLink" data-href="/vaga-de-eletrecista-em-sao-paulo__11894217.aspx">
  <div hidden class="js_date" data-value="2026/11/25 10:37:00"></div>
  <a href="/vaga-de-eletrecista-em-sao-paulo__11894217.aspx">
    <h2 class="js_vacancyTitle">Eletrecista Automotivo</h2>
  </a>
  <div class="text-medium small text-nowrap">Hoje</div>
  <a class="text-body" href="https://www.infojobs.com.br/empresa-nelfree-arcondicionado__588556.aspx">
    NELFREE ARCONDICIONADO
    <span class="text-nowrap">AUTOMOTIVO</span>
  </a>
</div>
<div id="vacancy11894218" data-href="/vaga-de-consultor-comercial-em-sao-paulo__12176194.aspx">
  <div hidden class="js_date" data-value="2026/11/18 09:00:00"></div>
  <h2 class="js_vacancyTitle">Consultor Comercial</h2>
  <a href="/empresa-rhf-talentos__1.aspx">RHF Talentos Botucatu</a>
</div>
`;

const LINKEDIN_CARD = `
<div class="base-card base-search-card job-search-card" data-entity-urn="urn:li:jobPosting:4123456789">
  <a href="https://br.linkedin.com/jobs/view/analista-comercial-at-acme-4123456789?position=1" class="base-card__full-link"></a>
  <h3 class="base-search-card__title">Analista Comercial</h3>
  <h4 class="base-search-card__subtitle">
    <a href="https://www.linkedin.com/company/acme-ltda?trk=public_jobs">Acme Ltda</a>
  </h4>
  <span class="job-search-card__location">São Paulo, São Paulo, Brazil</span>
  <time class="job-search-card__listdate" datetime="2026-11-24">2 days ago</time>
</div>
<div class="base-card base-search-card job-search-card" data-entity-urn="urn:li:jobPosting:4123456790">
  <a href="https://www.linkedin.com/jobs/view/vaga-confidencial-4123456790" class="base-card__full-link"></a>
  <h3 class="base-search-card__title">Vendedor</h3>
  <h4 class="base-search-card__subtitle">Empresa Confidencial</h4>
  <span class="job-search-card__location">Campinas, São Paulo, Brazil</span>
</div>
`;

describe("job board listings", () => {
  it("builds LinkedIn guest URLs with keywords, place and a 7-day window", () => {
    const urls = linkedInGuestListingUrls(
      "vendedor",
      { state: "SP", stateName: "São Paulo", city: "São Paulo" },
      { postedWithin: "7d", pages: 2 },
    );
    expect(urls[0]).toContain(
      "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?",
    );
    expect(urls[0]).toContain("keywords=vendedor");
    expect(urls[0]).toContain("f_TPR=r604800");
    expect(urls[0]).toContain("start=0");
    expect(new URL(urls[0]!).searchParams.get("location")).toBe("São Paulo, São Paulo, Brazil");
    expect(urls[1]).toContain("start=25");
  });

  it("parses LinkedIn guest cards for company, date, place and company page, and skips confidential names", () => {
    const rows = parseLinkedInListing(LINKEDIN_CARD, { defaultState: "SP" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: "Analista Comercial",
      company: "Acme Ltda",
      city: "São Paulo",
      state: "SP",
      source: "linkedin",
      companyPage: "https://www.linkedin.com/company/acme-ltda",
    });
    expect(rows[0]!.url).toContain("/jobs/view/analista-comercial-at-acme-4123456789");
    expect(rows[0]!.publishedAt?.slice(0, 10)).toBe("2026-11-24");
  });

  it("puts LinkedIn guest pages after Gupy and before Catho", () => {
    const jobs = boardListingRequests(
      ["vendedor"],
      { state: "SP", stateName: "São Paulo" },
      { postedWithin: "24h" },
    );
    const sources = jobs.map((item) => item.source);
    expect(sources.indexOf("gupy")).toBeGreaterThanOrEqual(0);
    expect(sources.indexOf("linkedin")).toBeGreaterThan(sources.indexOf("gupy"));
    expect(sources.filter((item) => item === "linkedin").length).toBe(2);
    expect(jobs.find((item) => item.source === "linkedin")?.url).toContain("f_TPR=r86400");
  });

  it("builds Catho and InfoJobs URLs for SP sales searches", () => {
    const catho = cathoListingUrls("vendas", { state: "SP", stateName: "São Paulo" }, 2);
    expect(catho[0]).toContain("https://www.catho.com.br/vagas/vendas/sao-paulo-sp/");
    expect(catho[0]).toContain("order=dataAtualizacao");
    expect(catho[1]).toContain("page=2");
    const info = infoJobsListingUrls("consultor comercial", {
      state: "SP",
      stateName: "São Paulo",
    });
    expect(info[0]).toBe(
      "https://www.infojobs.com.br/vagas-de-consultor-comercial-em-sao-paulo.aspx?campo=griddate&orden=desc",
    );
  });

  it("parses relative job dates in Portuguese", () => {
    expect(parseRelativeJobDate("Publicada Hoje", NOW)?.toISOString().slice(0, 10)).toBe(
      "2026-11-25",
    );
    expect(parseRelativeJobDate("Ontem", NOW)?.toISOString().slice(0, 10)).toBe("2026-11-24");
    expect(parseRelativeJobDate("Publicada em 19/11", NOW)?.toISOString().slice(0, 10)).toBe(
      "2026-11-19",
    );
    expect(parseRelativeJobDate("2026/11/25 10:37:00", NOW)?.toISOString().slice(0, 10)).toBe(
      "2026-11-25",
    );
    expect(parseRelativeJobDate("23 nov", NOW)?.toISOString().slice(0, 10)).toBe("2026-11-23");
  });

  it("parses Catho cards and skips confidential companies", () => {
    const rows = parseCathoListing(CATHO_CARD, { now: NOW, defaultState: "SP" });
    expect(rows.map((row) => row.company)).toEqual(["STOK DÁGUA", "BLUEBEACH"]);
    expect(rows[0]?.title).toBe("Supervisor de Vendas Internas");
    expect(rows[0]?.city).toBe("São Paulo");
    expect(rows[0]?.state).toBe("SP");
    expect(rows[0]?.publishedAt?.slice(0, 10)).toBe("2026-11-25");
    expect(rows[1]?.publishedAt?.slice(0, 10)).toBe("2026-11-19");
    expect(rows[0]?.url).toContain("/vagas/supervisor-de-vendas-internas/39421687");
  });

  it("parses InfoJobs cards with data-value dates and company links", () => {
    const rows = parseInfoJobsListing(INFOJOBS_CARD, { now: NOW, defaultState: "SP" });
    expect(rows).toHaveLength(2);
    expect(rows[0]?.company).toMatch(/NELFREE ARCONDICIONADO/i);
    expect(rows[0]?.publishedAt?.slice(0, 10)).toBe("2026-11-25");
    expect(rows[1]?.company).toBe("RHF Talentos Botucatu");
  });

  it("hydrates a JobPosting taxID and ignores footer CNPJs", () => {
    const listing = {
      url: "https://www.catho.com.br/vagas/vendas/38710736",
      title: "Vendas",
      company: "ECON MAIS DIGITAL",
      city: "São Paulo",
      state: "SP",
      source: "catho" as const,
    };
    const footerOnly = `<script type="application/ld+json">{"@context":"https://schema.org/","@type":"JobPosting","title":"Vendas","datePosted":"2026-11-20T23:59:59Z","hiringOrganization":{"@type":"Organization","name":"ECON MAIS DIGITAL"},"jobLocation":{"@type":"Place","address":{"addressLocality":"São Paulo","addressRegion":"SP"}}}</script><p>CNPJ 03.753.088/0001-00</p>`;
    expect(hydrateListingFromJobPage(listing, footerOnly).cnpj).toBeUndefined();
    const withTaxId = `<script type="application/ld+json">{"@context":"https://schema.org/","@type":"JobPosting","title":"Vendas","datePosted":"2026-11-20T23:59:59Z","hiringOrganization":{"@type":"Organization","name":"ECON MAIS DIGITAL","taxID":"36.016.664/0001-96"},"jobLocation":{"@type":"Place","address":{"addressLocality":"São Paulo","addressRegion":"SP"}}}</script><p>CNPJ 03.753.088/0001-00</p>`;
    const hydrated = hydrateListingFromJobPage(listing, withTaxId);
    expect(hydrated.cnpj).toBe("36.016.664/0001-96");
    expect(hydrated.publishedAt).toContain("2026-11-20");
    const company = listingToFoundCompany(hydrated, "abertura-de-vagas");
    expect(company?.cnpj).toBe("36016664000196");
    expect(company?.evidence?.source).toBe("catho");
  });

  it("stamps Hoje on the São Paulo calendar day after 21:00 BRT", () => {
    const late = new Date("2026-11-26T01:00:00.000Z");
    expect(parseRelativeJobDate("Publicada Hoje", late)?.toISOString().slice(0, 10)).toBe(
      "2026-11-25",
    );
  });

  it("drops a CNPJ that appears on many unrelated listing pages", () => {
    const shared = "03.753.088/0001-00";
    const stripped = stripRepeatedTemplateCnpjs([
      { company: "NEO VIZZION", cnpj: shared, url: "a", title: "Vendas", source: "catho" as const },
      {
        company: "ECON MAIS DIGITAL",
        cnpj: shared,
        url: "b",
        title: "Vendas",
        source: "catho" as const,
      },
    ]);
    expect(stripped[0]?.cnpj).toBeUndefined();
    expect(stripped[1]?.cnpj).toBeUndefined();
  });

  it("hydrates listings with bounded concurrency", async () => {
    let peak = 0;
    let running = 0;
    const cnpjs = [
      "11.222.333/0001-81",
      "22.333.444/0001-81",
      "33.444.555/0001-81",
      "44.555.666/0001-81",
    ];
    const listings = cnpjs.map((_cnpj, index) => ({
      url: `https://www.catho.com.br/vagas/vendas/${index + 1}`,
      title: "Vendas",
      company: `Empresa ${index + 1}`,
      source: "catho" as const,
    }));
    const out = await hydrateJobBoardListings(listings, {
      concurrency: 2,
      fetch: async (url) => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, 20));
        running -= 1;
        const index = Number(url.slice(-1)) - 1;
        const cnpj = cnpjs[index]!;
        return {
          status: 200,
          body: `<script type="application/ld+json">{"@type":"JobPosting","title":"Vendas","hiringOrganization":{"name":"Empresa ${index + 1}","taxID":"${cnpj}"}}</script>`,
        };
      },
    });
    expect(peak).toBeLessThanOrEqual(2);
    expect(out.every((row) => row.cnpj)).toBe(true);
  });

  it("rejects confidential company names", () => {
    expect(isRejectedCompanyName("Empresa Confidencial")).toBe(true);
    expect(isRejectedCompanyName("STOK DÁGUA")).toBe(false);
  });
});
