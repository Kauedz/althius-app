import { describe, expect, it } from "vitest";
import {
  type ActorPeopleLookup,
  COMPANY_LINKEDIN_ACTOR,
  PEOPLE_ACTORS,
  sameCompany,
} from "./apify-actors.js";

const lookup: ActorPeopleLookup = {
  company: "Acme Cargas Ltda",
  domain: "acme.com.br",
  roles: ["compras", "suprimentos"],
  limit: 5,
};
const actor = (id: string) => {
  const found = PEOPLE_ACTORS.find((item) => item.id === id);
  if (!found) throw new Error(`missing actor ${id}`);
  return found;
};

describe("sameCompany", () => {
  it("matches on the main word of the name or on the website", () => {
    expect(sameCompany({ company: "ACME Logistica SA" }, lookup)).toBe(true);
    expect(sameCompany({ domain: "www.acme.com.br" }, lookup)).toBe(true);
    expect(sameCompany({ company: "Outra Empresa" }, lookup)).toBe(false);
    expect(sameCompany({}, lookup)).toBe(false);
  });

  it("ignores filler words such as Ltda when picking the word to match", () => {
    expect(
      sameCompany({ company: "Ltda Qualquer" }, { ...lookup, domain: undefined, company: "Ltda" }),
    ).toBe(false);
  });
});

describe("the people actors", () => {
  it("asks the leads finder by company and country, and keeps only that company's people with their contacts", () => {
    const leads = actor("devon_gtme~leads-finder");
    expect(leads.input(lookup)).toEqual({
      jobTitles: ["compras", "suprimentos"],
      locationCountries: ["Brazil"],
      companyKeywords: ["acme.com.br"],
      maxResults: 5,
    });
    expect(
      leads.members(
        [
          {
            fullName: "Rita Souza",
            jobTitle: "Diretora de Compras",
            email: "rita@acme.com.br",
            mobileNumber: "+5511999990000",
            companyName: "Acme Cargas",
            linkedin: "https://linkedin.com/in/rita",
          },
          { fullName: "Pedro Alves", jobTitle: "Comprador", companyName: "Beta Transportes" },
          { jobTitle: "no name", companyName: "Acme" },
        ],
        lookup,
      ),
    ).toEqual([
      {
        fullName: "Rita Souza",
        title: "Diretora de Compras",
        email: "rita@acme.com.br",
        phone: "+5511999990000",
        linkedinUrl: "https://linkedin.com/in/rita",
      },
    ]);
  });

  it("does not ask the website actor without a website", () => {
    const b2b = actor("evascrape~b2b-leads-finder");
    expect(b2b.input({ ...lookup, domain: undefined })).toBeNull();
    expect(b2b.input(lookup)).toMatchObject({ companyDomains: ["acme.com.br"], maxResults: 5 });
    expect(
      b2b.members(
        [{ firstName: "Caio", lastName: "Lima", jobTitle: "Gerente", email: "c@acme.com.br" }],
        lookup,
      ),
    ).toEqual([{ fullName: "Caio Lima", title: "Gerente", email: "c@acme.com.br" }]);
  });

  it("asks the LinkedIn actor only once the company's page is known", () => {
    const employees = actor("steadyfetch~linkedin-company-employees-scraper");
    expect(employees.input(lookup)).toBeNull();
    expect(
      employees.input({ ...lookup, companyLinkedinUrl: "https://www.linkedin.com/company/acme" }),
    ).toEqual({
      companies: ["https://www.linkedin.com/company/acme"],
      maxEmployees: 5,
      jobTitle: "compras",
    });
    expect(
      employees.members(
        [
          { name: "Ana", headline: "Compradora", profileUrl: "https://linkedin.com/in/ana" },
          { status: "not found" },
        ],
        lookup,
      ),
    ).toEqual([
      { fullName: "Ana", title: "Compradora", linkedinUrl: "https://linkedin.com/in/ana" },
    ]);
  });
});

describe("the company page search", () => {
  it("asks a web search for the company's page and reads the first LinkedIn company link", () => {
    expect(COMPANY_LINKEDIN_ACTOR.input(lookup)).toMatchObject({
      queries: 'site:linkedin.com/company "acme.com.br"',
      countryCode: "br",
    });
    expect(
      COMPANY_LINKEDIN_ACTOR.url([
        {
          organicResults: [
            { url: "https://example.com/acme" },
            { url: "https://br.linkedin.com/company/acme-cargas?trk=x" },
          ],
        },
      ]),
    ).toBe("https://br.linkedin.com/company/acme-cargas");
    expect(COMPANY_LINKEDIN_ACTOR.url([{ organicResults: [] }])).toBeUndefined();
  });
});
