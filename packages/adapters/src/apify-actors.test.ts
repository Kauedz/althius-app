import { describe, expect, it } from "vitest";
import {
  type ActorPeopleLookup,
  COMPANY_LINKEDIN_ACTOR,
  CONTACT_ACTORS,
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
      "evascrape~b2b-leads-finder",
      "steadyfetch~linkedin-company-employees-scraper",
    ]);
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
});
