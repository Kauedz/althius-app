import type { ConnectorCall, ConnectorEvent } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  buildClayPeopleQuery,
  type ConnectedCommitteeSource,
  ConnectedProviderError,
  committeeAppsToReconnect,
  connectedCommitteeSources,
  createComposioCommitteeSource,
  isPersonalEmail,
} from "./committee-connected-providers.js";

const connection = (provider: string) => ({
  id: "conn-1",
  provider,
  displayName: provider,
  providerRef: null,
});

/** Composio answering each tool with what the test says; `error` makes the call fail with that message. */
function composioWith(answers: Record<string, unknown | { error: string }>) {
  const execute = vi.fn(async function* (call: ConnectorCall): AsyncGenerator<ConnectorEvent> {
    const answer = answers[call.tool];
    if (answer && typeof answer === "object" && "error" in answer) {
      yield { type: "error", message: (answer as { error: string }).error };
      return;
    }
    yield { type: "result", data: answer };
  });
  return { execute };
}

function sourceFor(
  provider: string,
  answers: Record<string, unknown | { error: string }>,
): { source: ConnectedCommitteeSource; execute: ReturnType<typeof composioWith>["execute"] } {
  const composio = composioWith(answers);
  const source = createComposioCommitteeSource({
    composio,
    spaceId: "ws-1",
    userId: "u1",
    connection: connection(provider),
  });
  if (!source) throw new Error("no source");
  return { source, execute: composio.execute };
}

const sentTo = (execute: ReturnType<typeof composioWith>["execute"], index = 0) =>
  (execute.mock.calls[index] as unknown as [ConnectorCall])[0];

describe("connected committee apps", () => {
  it("searches Apollo people by domain and role and reads the wrapped rows", async () => {
    const { source, execute } = sourceFor("apollo", {
      APOLLO_PEOPLE_SEARCH: {
        data: {
          people: [
            {
              first_name: "Rita",
              last_name: "Souza",
              title: "Diretora de Compras",
              linkedin_url: "https://linkedin.com/in/rita",
              organization: { name: "Acme", domain: "acme.com.br" },
            },
          ],
        },
        successful: true,
      },
    });
    expect(await source.people({ domain: "acme.com.br", roles: ["Compras"], limit: 3 })).toEqual([
      {
        fullName: "Rita Souza",
        title: "Diretora de Compras",
        company: "Acme",
        companyDomain: "acme.com.br",
        linkedinUrl: "https://linkedin.com/in/rita",
      },
    ]);
    expect(sentTo(execute).tool).toBe("APOLLO_PEOPLE_SEARCH");
    expect(sentTo(execute).args).toEqual({
      q_organization_domains: ["acme.com.br"],
      person_titles: ["Compras"],
      per_page: 3,
      page: 1,
    });
  });

  it("uses the company as Apollo's keyword when there is no domain", async () => {
    const { source, execute } = sourceFor("apollo", { APOLLO_PEOPLE_SEARCH: { people: [] } });
    await source.people({ company: "Acme Cargas", roles: [], limit: 2 });
    expect(sentTo(execute).args).toEqual({
      q_keywords: "Acme Cargas",
      person_titles: [],
      per_page: 2,
      page: 1,
    });
  });

  it("reads an Apollo e-mail and prefers the mobile phone from the same enrichment", async () => {
    const { source, execute } = sourceFor("apollo", {
      APOLLO_PEOPLE_ENRICHMENT: {
        person: {
          email: "rita@acme.com.br",
          phone_numbers: [
            { type: "mobile", number: "+5511999990000" },
            { type: "work_hq", number: "+551130000000" },
          ],
        },
      },
    });
    const lookup = { fullName: "Rita Souza", domain: "acme.com.br" };
    expect(await source.workEmail?.(lookup)).toBe("rita@acme.com.br");
    expect(await source.phone?.(lookup)).toBe("+5511999990000");
    expect(execute).toHaveBeenCalledTimes(1);
    expect(sentTo(execute).args).toEqual({
      name: "Rita Souza",
      domain: "acme.com.br",
      reveal_personal_emails: true,
    });
  });

  it("keeps a personal e-mail and a mobile phone when there is no professional one", async () => {
    expect(isPersonalEmail("ana@gmail.com")).toBe(true);
    expect(isPersonalEmail("ana@acme.com.br")).toBe(false);
    const { source } = sourceFor("apollo", {
      APOLLO_PEOPLE_ENRICHMENT: {
        person: { email: "ana@gmail.com", phone_numbers: [{ number: "+5511999990000" }] },
      },
    });
    expect(await source.workEmail?.({ fullName: "Ana", domain: "acme.com.br" })).toBe(
      "ana@gmail.com",
    );
    expect(await source.phone?.({ fullName: "Ana", domain: "acme.com.br" })).toBe("+5511999990000");
  });

  it("prefers Apollo's personal e-mail over a professional one", async () => {
    const { source } = sourceFor("apollo", {
      APOLLO_PEOPLE_ENRICHMENT: {
        person: { email: "ana@acme.com.br", personal_emails: ["ana@gmail.com"] },
      },
    });
    expect(await source.workEmail?.({ fullName: "Ana", domain: "acme.com.br" })).toBe(
      "ana@gmail.com",
    );
  });

  it("prefers Hunter rows whose position matches the roles and reads their work phone", async () => {
    const { source, execute } = sourceFor("hunter", {
      HUNTER_DOMAIN_SEARCH: {
        data: {
          emails: [
            {
              first_name: "Carlos",
              last_name: "Silva",
              position: "CEO",
              value: "carlos@acme.com.br",
              phone_number: "+551130000001",
            },
            {
              first_name: "Rita",
              last_name: "Souza",
              position: "Diretora de Compras",
              value: "rita@acme.com.br",
              phone_number: "+551130000002",
            },
          ],
        },
      },
    });
    const people = await source.people({ domain: "acme.com.br", roles: ["Compras"], limit: 2 });
    expect(people.map((person) => person.fullName)).toEqual(["Rita Souza", "Carlos Silva"]);
    expect(sentTo(execute).args).toEqual({ domain: "acme.com.br", limit: 2, type: "personal" });
    expect(await source.phone?.({ fullName: "Rita Souza", domain: "acme.com.br" })).toBe(
      "+551130000002",
    );
  });

  it("keeps a personal e-mail from a Hunter row", async () => {
    const { source } = sourceFor("hunter", {
      HUNTER_DOMAIN_SEARCH: {
        emails: [{ first_name: "Ana", last_name: "Souza", value: "ana@hotmail.com" }],
      },
    });
    expect(await source.people({ domain: "acme.com.br", roles: [], limit: 3 })).toEqual([
      { fullName: "Ana Souza", email: "ana@hotmail.com" },
    ]);
  });

  it("asks Hunter's e-mail finder", async () => {
    const { source, execute } = sourceFor("hunter", {
      HUNTER_EMAIL_FINDER: { data: { email: "rita@acme.com.br" } },
    });
    expect(await source.workEmail?.({ fullName: "Rita Souza", domain: "acme.com.br" })).toBe(
      "rita@acme.com.br",
    );
    expect(sentTo(execute).args).toEqual({ domain: "acme.com.br", full_name: "Rita Souza" });
  });

  it("builds a defensive Clay query and reads its rows", async () => {
    expect(buildClayPeopleQuery({ domain: 'acme".com', roles: ["Compras", "CFO"] })).toBe(
      'people where company_domain = "acme\\".com" and job_title in ("Compras", "CFO")',
    );
    const { source, execute } = sourceFor("clay", {
      CLAY_SEARCH_PEOPLE_OR_COMPANIES: {
        data: {
          results: [
            {
              full_name: "Rita Souza",
              job_title: "Diretora de Compras",
              linkedin: "https://linkedin.com/in/rita",
              work_email: "rita@acme.com.br",
            },
          ],
        },
      },
    });
    expect(await source.people({ domain: "acme.com.br", roles: ["Compras"], limit: 20 })).toEqual([
      {
        fullName: "Rita Souza",
        title: "Diretora de Compras",
        linkedinUrl: "https://linkedin.com/in/rita",
        email: "rita@acme.com.br",
      },
    ]);
    expect(sentTo(execute).args).toEqual({
      limit: 10,
      query: 'people where company_domain = "acme.com.br" and job_title in ("Compras")',
    });
    expect(await source.workEmail?.({ fullName: "Rita Souza" })).toBeNull();
    expect(await source.phone?.({ fullName: "Rita Souza" })).toBeNull();
  });

  it("throws the app's name when Composio reports an error event", async () => {
    const { source } = sourceFor("apollo", {
      APOLLO_PEOPLE_SEARCH: { error: "the connection was revoked" },
    });
    await expect(
      source.people({ domain: "acme.com.br", roles: [], limit: 1 }),
    ).rejects.toBeInstanceOf(ConnectedProviderError);
  });

  it("returns one source per connected app, preferring the run user's connection", async () => {
    const findMany = vi.fn(async () => [
      {
        id: "other",
        userId: "u2",
        provider: "apollo",
        displayName: "Apollo",
        providerRef: null,
      },
      {
        id: "mine",
        userId: "u1",
        provider: "apollo",
        displayName: "Apollo",
        providerRef: null,
      },
      {
        id: "clay-1",
        userId: "u2",
        provider: "clay",
        displayName: "Clay",
        providerRef: null,
      },
    ]);
    const sources = await connectedCommitteeSources({
      prisma: { connection: { findMany } } as never,
      composio: composioWith({}),
      spaceId: "ws-1",
      preferUserId: "u1",
    });
    expect([...sources.keys()]).toEqual(["apollo", "clay"]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          connectorId: "composio",
          provider: { in: ["apollo", "clay", "hunter", "lusha", "tomba"] },
          status: "connected",
        }),
      }),
    );
  });

  it("searches and enriches contacts through Lusha via Composio (G28)", async () => {
    const { source, execute } = sourceFor("lusha", {
      LUSHA_SEARCH_CONTACTS: {
        data: {
          contacts: [
            {
              firstName: "Paula",
              lastName: "Mendes",
              jobTitle: "Diretora Comercial",
              companyName: "Acme",
              companyDomain: "acme.com.br",
              linkedinUrl: "https://linkedin.com/in/paula",
            },
          ],
        },
      },
      LUSHA_ENRICH_CONTACTS: {
        data: {
          contacts: [
            {
              emailAddresses: [{ email: "paula@acme.com.br" }, { email: "paula@gmail.com" }],
              phoneNumbers: [{ phoneType: "mobile", internationalNumber: "+5511998887766" }],
            },
          ],
        },
      },
    });
    expect(await source.people({ domain: "acme.com.br", roles: ["Comercial"], limit: 3 })).toEqual([
      {
        fullName: "Paula Mendes",
        title: "Diretora Comercial",
        company: "Acme",
        companyDomain: "acme.com.br",
        linkedinUrl: "https://linkedin.com/in/paula",
      },
    ]);
    expect(sentTo(execute, 0).tool).toBe("LUSHA_SEARCH_CONTACTS");
    const lookup = { fullName: "Paula Mendes", domain: "acme.com.br" };
    expect(await source.workEmail?.(lookup)).toBe("paula@gmail.com");
    expect(await source.phone?.(lookup)).toBe("+5511998887766");
    // Reuses the same cached enrichment call for email + phone
    expect(execute).toHaveBeenCalledTimes(2);
    expect(sentTo(execute, 1).tool).toBe("LUSHA_ENRICH_CONTACTS");
  });

  it("searches and enriches contacts through Tomba via Composio (G28)", async () => {
    const { source, execute } = sourceFor("tomba", {
      TOMBA_DOMAIN_SEARCH: {
        data: {
          emails: [
            {
              first_name: "Marcos",
              last_name: "Alves",
              position: "Gerente de TI",
              email: "marcos@acme.com.br",
              phone_number: "+5511977776655",
            },
          ],
        },
      },
      TOMBA_EMAIL_FINDER: {
        data: { email: "marcos@acme.com.br" },
      },
      TOMBA_FIND_PHONE_NUMBERS: {
        data: { phones: [{ type: "mobile", number: "+5511966665544" }] },
      },
    });
    const people = await source.people({ domain: "acme.com.br", roles: ["TI"], limit: 2 });
    expect(people).toEqual([
      {
        fullName: "Marcos Alves",
        title: "Gerente de TI",
        email: "marcos@acme.com.br",
        phone: "+5511977776655",
      },
    ]);
    expect(sentTo(execute, 0).tool).toBe("TOMBA_DOMAIN_SEARCH");
    expect(await source.workEmail?.({ fullName: "Marcos Alves", domain: "acme.com.br" })).toBe(
      "marcos@acme.com.br",
    );
    expect(sentTo(execute, 1).tool).toBe("TOMBA_EMAIL_FINDER");
    expect(
      await source.phone?.({
        fullName: "Outro Contato",
        domain: "acme.com.br",
        email: "outro@acme.com.br",
      }),
    ).toBe("+5511966665544");
    expect(execute.mock.calls.map(([c]) => c.tool)).toContain("TOMBA_FIND_PHONE_NUMBERS");
  });

  it("includes workspace Treg.to API-key source when configured for the space (G28)", async () => {
    const findMany = vi.fn(async () => []);
    const sources = await connectedCommitteeSources({
      prisma: { connection: { findMany } } as never,
      composio: composioWith({}),
      spaceId: "ws-treg",
      workspaceTreg: {
        configured: async (spaceId) => spaceId === "ws-treg",
        resolve: async () => ({ baseUrl: "https://treg.to", token: "user_key" }),
      },
    });
    expect([...sources.keys()]).toEqual(["treg"]);
  });
});

describe("committeeAppsToReconnect", () => {
  it("lists the apps whose connection was revoked or broke, unless another one of theirs works", async () => {
    const findMany = vi.fn(async () => [
      { provider: "apollo", status: "revoked" },
      { provider: "hunter", status: "error" },
      { provider: "hunter", status: "connected" },
    ]);
    const apps = await committeeAppsToReconnect({
      prisma: { connection: { findMany } } as never,
      spaceId: "ws_1",
    });
    expect(apps).toEqual(["apollo"]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ spaceId: "ws_1", connectorId: "composio" }),
      }),
    );
  });
});
