import { describe, expect, it } from "vitest";
import {
  type ActorPeopleLookup,
  COMPANY_LINKEDIN_ACTOR,
  COMPANY_LINKEDIN_ACTORS,
  CONTACT_ACTORS,
  EMAIL_FINDER_ACTORS,
  emailForPerson,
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
  it("has only actors that look a company up by its name, its website or its page", () => {
    expect(PEOPLE_ACTORS.map((item) => item.id)).toEqual([
      "pipelinelabs~lead-scraper-apollo-zoominfo-lusha-ppe",
      "microworlds~leads-finder",
      "harvestapi~linkedin-company-employees",
      "steadyfetch~linkedin-company-employees-scraper",
      "evascrape~b2b-leads-finder",
      "code_crafter~leads-finder",
    ]);
  });

  it("asks pipelinelabs by website only, skips its diagnostic row and keeps e-mail and phone", () => {
    const pl = actor("pipelinelabs~lead-scraper-apollo-zoominfo-lusha-ppe");
    expect(pl.input({ ...lookup, domain: undefined })).toBeNull();
    expect(pl.input(lookup)).toEqual({
      totalResults: Math.min(25, Math.max(5, lookup.limit * 3)),
      companyDomainIncludes: ["acme.com.br"],
    });
    expect(
      pl.members(
        [
          { rowType: "diagnostic", summary: "too strict" },
          {
            fullName: "Ana Souza",
            title: "Diretora Comercial",
            email: "ana@gmail.com",
            phone: "+5511999990000",
            linkedinUrl: "https://linkedin.com/in/ana",
            companyName: "Acme",
            companyDomain: "acme.com.br",
          },
          { fullName: "Rui Costa", companyName: "Outra", companyDomain: "outra.com" },
        ],
        lookup,
      ),
    ).toEqual([
      {
        fullName: "Ana Souza",
        title: "Diretora Comercial",
        email: "ana@gmail.com",
        phone: "+5511999990000",
        linkedinUrl: "https://linkedin.com/in/ana",
        company: "Acme",
        companyDomain: "acme.com.br",
      },
    ]);
  });

  it("asks microworlds with the roles and the mobile phone, and reads the mobile number", () => {
    const mw = actor("microworlds~leads-finder");
    expect(mw.input({ ...lookup, roles: ["Diretor Comercial"] })).toMatchObject({
      company_domains: ["acme.com.br"],
      contact_job_titles: ["Diretor Comercial"],
      include_mobile: true,
    });
    expect(
      mw.members(
        [
          {
            first_name: "Bia",
            last_name: "Lima",
            title: "Head de Vendas",
            email: "bia@acme.com.br",
            mobile_number: "+5511988887777",
            linkedin_url: "https://linkedin.com/in/bia",
            organization_name: "Acme",
            organization_primary_domain: "acme.com.br",
          },
        ],
        lookup,
      ),
    ).toEqual([
      {
        fullName: "Bia Lima",
        title: "Head de Vendas",
        email: "bia@acme.com.br",
        phone: "+5511988887777",
        linkedinUrl: "https://linkedin.com/in/bia",
        company: "Acme",
        companyDomain: "acme.com.br",
      },
    ]);
  });

  it("maps code_crafter~leads-finder input and company-matched results", () => {
    const cc = actor("code_crafter~leads-finder");
    expect(cc.input({ ...lookup, domain: undefined })).toBeNull();
    expect(cc.input(lookup)).toMatchObject({ company_domain: ["acme.com.br"], fetch_count: 10 });
    expect(
      cc.members(
        [
          {
            full_name: "Ana Paula",
            job_title: "Head de Compras",
            email: "ana@acme.com.br",
            company_domain: "acme.com.br",
          },
          {
            full_name: "Bob",
            job_title: "CEO",
            email: "bob@other.com.br",
            company_domain: "other.com.br",
          },
        ],
        lookup,
      ),
    ).toEqual([
      {
        fullName: "Ana Paula",
        title: "Head de Compras",
        email: "ana@acme.com.br",
        companyDomain: "acme.com.br",
      },
    ]);
  });

  it("maps harvestapi~linkedin-company-employees with emails and role priority", () => {
    const ha = actor("harvestapi~linkedin-company-employees");
    expect(
      ha.input({ ...lookup, companyLinkedinUrl: "https://www.linkedin.com/company/acme" }),
    ).toMatchObject({
      companies: ["https://www.linkedin.com/company/acme"],
      profileScraperMode: "Full + email search ($12 per 1k)",
    });
    expect(
      ha.members(
        [
          { fullName: "Designer X", headline: "UX Designer", linkedinUrl: "https://li/x" },
          {
            firstName: "Carlos",
            lastName: "Reis",
            currentPositions: [{ title: "Gerente de Compras" }],
            linkedinUrl: "https://li/carlos",
            emails: ["carlos@acme.com.br"],
          },
        ],
        lookup,
      )[0],
    ).toMatchObject({
      fullName: "Carlos Reis",
      title: "Gerente de Compras",
      email: "carlos@acme.com.br",
    });
  });

  it("does not ask the website actor without a website", () => {
    const b2b = actor("evascrape~b2b-leads-finder");
    expect(b2b.input({ ...lookup, domain: undefined })).toBeNull();
    // The actor refuses fewer than ten, so a small search still asks for ten.
    expect(b2b.input(lookup)).toMatchObject({ companyDomains: ["acme.com.br"], maxResults: 10 });
    expect(b2b.input({ ...lookup, limit: 25 })).toMatchObject({ maxResults: 25 });
    expect(
      b2b.members(
        [{ firstName: "Caio", lastName: "Lima", jobTitle: "Gerente", email: "c@acme.com.br" }],
        lookup,
      ),
    ).toEqual([{ fullName: "Caio Lima", title: "Gerente", email: "c@acme.com.br" }]);
  });

  it("asks the LinkedIn actor only once the company's page is known, for more people than wanted", () => {
    const employees = actor("steadyfetch~linkedin-company-employees-scraper");
    expect(employees.input(lookup)).toBeNull();
    expect(
      employees.input({ ...lookup, companyLinkedinUrl: "https://www.linkedin.com/company/acme" }),
    ).toEqual({
      companies: ["https://www.linkedin.com/company/acme"],
      maxEmployees: 15,
      includeKnownEmployees: true,
    });
  });

  it("reads the people of a company page and puts the ones whose title fits the roles first", () => {
    const employees = actor("steadyfetch~linkedin-company-employees-scraper");
    expect(
      employees.members(
        [
          { name: "Ana", headline: "Designer", profileUrl: "https://linkedin.com/in/ana" },
          {
            name: "Bia",
            headline: "Gerente de Compras",
            profileUrl: "https://linkedin.com/in/bia",
          },
          { status: "input_note", statusReason: "matched nobody" },
        ],
        lookup,
      ),
    ).toEqual([
      { fullName: "Bia", title: "Gerente de Compras", linkedinUrl: "https://linkedin.com/in/bia" },
      { fullName: "Ana", title: "Designer", linkedinUrl: "https://linkedin.com/in/ana" },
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

describe("contact actors", () => {
  it("CONTACT_ACTORS[0].input builds the expected input", () => {
    expect(CONTACT_ACTORS[0]!.input("exemplo.com.br")).toEqual({
      websites: ["exemplo.com.br"],
      maxItems: 1,
      maxPagesPerSite: 6,
      includePeople: true,
      outputMode: "company",
      outputFormat: "full",
    });
  });

  it("CONTACT_ACTORS[0].contacts reads people with name, title, email, linkedin and ignores without name", () => {
    const contacts = CONTACT_ACTORS[0]!.contacts([
      {
        people: [
          {
            name: "Ana Souza",
            title: "Diretora",
            email: "ana@exemplo.com.br",
            linkedin: "https://linkedin.com/in/ana",
          },
          { title: "Sem Nome", email: "anon@exemplo.com.br" },
        ],
      },
    ]);
    expect(contacts).toEqual({
      people: [
        {
          fullName: "Ana Souza",
          title: "Diretora",
          email: "ana@exemplo.com.br",
          linkedinUrl: "https://linkedin.com/in/ana",
        },
      ],
      personalEmails: [],
    });
  });

  it("CONTACT_ACTORS[1].contacts keeps only emails with type personal and ignores role and generic", () => {
    const contacts = CONTACT_ACTORS[1]!.contacts([
      {
        emails: [
          { address: "ana.souza@exemplo.com.br", type: "personal" },
          { address: "contato@exemplo.com.br", type: "generic" },
          { address: "vendas@exemplo.com.br", type: "role" },
        ],
      },
    ]);
    expect(contacts).toEqual({
      people: [],
      personalEmails: ["ana.souza@exemplo.com.br"],
    });
  });

  describe("emailForPerson", () => {
    const domain = "exemplo.com.br";

    it("matches by published name", () => {
      const contacts = {
        people: [{ fullName: "Ana Souza", email: "ana@exemplo.com.br" }],
        personalEmails: [],
      };
      expect(emailForPerson(contacts, { fullName: "Ana Souza" }, domain)).toBe(
        "ana@exemplo.com.br",
      );
    });

    it("matches by shape: ana.souza@, asouza@ and a.souza@exemplo.com.br", () => {
      expect(
        emailForPerson(
          { people: [], personalEmails: ["ana.souza@exemplo.com.br"] },
          { fullName: "Ana Souza" },
          domain,
        ),
      ).toBe("ana.souza@exemplo.com.br");
      expect(
        emailForPerson(
          { people: [], personalEmails: ["asouza@exemplo.com.br"] },
          { fullName: "Ana Souza" },
          domain,
        ),
      ).toBe("asouza@exemplo.com.br");
      expect(
        emailForPerson(
          { people: [], personalEmails: ["a.souza@exemplo.com.br"] },
          { fullName: "Ana Souza" },
          domain,
        ),
      ).toBe("a.souza@exemplo.com.br");
    });

    it("matches accented name: João Conceição with joao.conceicao@exemplo.com.br", () => {
      expect(
        emailForPerson(
          { people: [], personalEmails: ["joao.conceicao@exemplo.com.br"] },
          { fullName: "João Conceição" },
          domain,
        ),
      ).toBe("joao.conceicao@exemplo.com.br");
    });

    it("does not match an email from another domain", () => {
      expect(
        emailForPerson(
          { people: [], personalEmails: ["ana.souza@outra.com.br"] },
          { fullName: "Ana Souza" },
          domain,
        ),
      ).toBeUndefined();
    });

    it("does not match a single-word name", () => {
      expect(
        emailForPerson(
          { people: [], personalEmails: ["ana.souza@exemplo.com.br"] },
          { fullName: "Ana" },
          domain,
        ),
      ).toBeUndefined();
    });

    it("does not match another person", () => {
      expect(
        emailForPerson(
          { people: [], personalEmails: ["bruno.lima@exemplo.com.br"] },
          { fullName: "Ana Souza" },
          domain,
        ),
      ).toBeUndefined();
    });

    it("accepts subdomain: ana.souza@mail.exemplo.com.br", () => {
      expect(
        emailForPerson(
          { people: [], personalEmails: ["ana.souza@mail.exemplo.com.br"] },
          { fullName: "Ana Souza" },
          domain,
        ),
      ).toBe("ana.souza@mail.exemplo.com.br");
    });
  });

  it("supports vdrmota contact scraper reserve and tomba email finder catalog", () => {
    expect(CONTACT_ACTORS[2]!.id).toBe("vdrmota~contact-info-scraper");
    expect(CONTACT_ACTORS[2]!.contacts([{ emails: ["Ana.Souza@acme.com.br", "invalid"] }])).toEqual(
      { people: [], personalEmails: ["ana.souza@acme.com.br"] },
    );

    expect(COMPANY_LINKEDIN_ACTORS[1]!.id).toBe("harvestapi~linkedin-company");
    expect(
      COMPANY_LINKEDIN_ACTORS[1]!.url([{ linkedinUrl: "https://linkedin.com/company/acme?x=1" }]),
    ).toBe("https://linkedin.com/company/acme");

    expect(EMAIL_FINDER_ACTORS.map((a) => a.id)).toEqual([
      "tomba-io~linkedin-finder",
      "tomba-io~email-finder",
    ]);
  });
});
