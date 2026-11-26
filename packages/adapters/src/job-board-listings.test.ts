import { describe, expect, it } from "vitest";
import { isRejectedCompanyName } from "./job-posting-extract.js";
import {
  cathoListingUrls,
  hydrateListingFromJobPage,
  infoJobsListingUrls,
  listingToFoundCompany,
  parseCathoListing,
  parseInfoJobsListing,
  parseRelativeJobDate,
} from "./job-board-listings.js";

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

describe("job board listings", () => {
  it("builds Catho and InfoJobs URLs for SP sales searches", () => {
    const catho = cathoListingUrls("vendas", { state: "SP", stateName: "São Paulo" }, 2);
    expect(catho[0]).toContain("https://www.catho.com.br/vagas/vendas/sao-paulo-sp/");
    expect(catho[0]).toContain("order=dataAtualizacao");
    expect(catho[1]).toContain("page=2");
    const info = infoJobsListingUrls("consultor comercial", { state: "SP", stateName: "São Paulo" });
    expect(info[0]).toBe(
      "https://www.infojobs.com.br/vagas-de-consultor-comercial-em-sao-paulo.aspx?campo=griddate&orden=desc",
    );
  });

  it("parses relative job dates in Portuguese", () => {
    expect(parseRelativeJobDate("Publicada Hoje", NOW)?.toISOString().slice(0, 10)).toBe("2026-11-25");
    expect(parseRelativeJobDate("Ontem", NOW)?.toISOString().slice(0, 10)).toBe("2026-11-24");
    expect(parseRelativeJobDate("Publicada em 19/11", NOW)?.toISOString().slice(0, 10)).toBe("2026-11-19");
    expect(parseRelativeJobDate("2026/11/25 10:37:00", NOW)?.toISOString().slice(0, 10)).toBe("2026-11-25");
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

  it("hydrates a job page CNPJ and JSON-LD title", () => {
    const listing = {
      url: "https://www.catho.com.br/vagas/vendas/38710736",
      title: "Vendas",
      company: "ECON MAIS DIGITAL",
      city: "São Paulo",
      state: "SP",
      source: "catho" as const,
    };
    const html = `<script type="application/ld+json">{"@context":"https://schema.org/","@type":"JobPosting","title":"Vendas","datePosted":"2026-11-20T23:59:59Z","hiringOrganization":{"@type":"Organization","name":"ECON MAIS DIGITAL"},"jobLocation":{"@type":"Place","address":{"addressLocality":"São Paulo","addressRegion":"SP"}}}</script><p>CNPJ 03.753.088/0001-00</p>`;
    const hydrated = hydrateListingFromJobPage(listing, html);
    expect(hydrated.cnpj).toBe("03.753.088/0001-00");
    expect(hydrated.publishedAt).toContain("2026-11-20");
    const company = listingToFoundCompany(hydrated, "abertura-de-vagas");
    expect(company?.cnpj).toBe("03753088000100");
    expect(company?.evidence?.source).toBe("catho");
  });

  it("rejects confidential company names", () => {
    expect(isRejectedCompanyName("Empresa Confidencial")).toBe(true);
    expect(isRejectedCompanyName("STOK DÁGUA")).toBe(false);
  });
});
