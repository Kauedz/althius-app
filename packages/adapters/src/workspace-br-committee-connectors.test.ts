import type { AdapterContext, SecretStore } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  CONNECTED_COMMITTEE_APPS,
  connectedCommitteeSources,
} from "./committee-connected-providers.js";
import { findCommittee } from "./committee-tools.js";
import {
  createWorkspaceDrivaCommitteeSource,
  createWorkspaceKipflowCommitteeSource,
  createWorkspaceSpeedioCommitteeSource,
  DRIVA_HUNTER_BASE_URL,
  SPEEDIO_BASE_URL,
  WorkspaceDrivaSettings,
  WorkspaceKipflowSettings,
  WorkspaceSpeedioSettings,
} from "./workspace-br-committee-connectors.js";

function memoryPrisma() {
  const rows = new Map<string, { id: string; ciphertext: string }>();
  return {
    rows,
    integrationProviderConfig: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { id: string };
          create: { id: string; ciphertext: string };
          update: { ciphertext: string };
        }) => {
          const next = rows.has(where.id)
            ? { id: where.id, ciphertext: update.ciphertext }
            : create;
          rows.set(where.id, next);
          return next;
        },
      ),
      deleteMany: vi.fn(async ({ where }: { where: { id: string } }) => {
        const existed = rows.delete(where.id);
        return { count: existed ? 1 : 0 };
      }),
    },
    connection: {
      findMany: vi.fn(async () => []),
    },
  };
}

function memorySecrets(): SecretStore {
  return {
    put: vi.fn(async (plaintext: string, _ctx: AdapterContext, opts?: { recordId?: string }) => ({
      ciphertext: `enc:${opts?.recordId ?? ""}:${plaintext}`,
      keyVersion: 1,
    })),
    load: vi.fn(async (ciphertext: string, recordId?: string) => {
      const prefix = `enc:${recordId ?? ""}:`;
      if (!ciphertext.startsWith(prefix)) throw new Error("AAD mismatch");
      return ciphertext.slice(prefix.length);
    }),
  } as unknown as SecretStore;
}

const ctx = (spaceId: string): AdapterContext => ({
  operationId: "test",
  traceId: "test",
  spaceId,
  userId: "user-1",
  signal: new AbortController().signal,
});

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("G28 item 3 — Workspace BYOK connectors (Kipflow, Speedio, Driva.io)", () => {
  it("lists kipflow, speedio, and driva alongside apollo, clay, hunter, lusha, tomba, and treg", () => {
    expect(CONNECTED_COMMITTEE_APPS).toEqual([
      "apollo",
      "clay",
      "hunter",
      "lusha",
      "tomba",
      "treg",
      "kipflow",
      "speedio",
      "driva",
    ]);
  });

  describe("Kipflow BYOK", () => {
    it("verifies X-API-Key, isolates by spaceId, rejects invalid keys without leaking secret, and fetches committee", async () => {
      const prisma = memoryPrisma();
      const secrets = memorySecrets();
      const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const key = (init?.headers as Record<string, string>)?.["X-API-Key"];
        if (key === "bad-kip-secret") return jsonResponse({ error: "unauthorized" }, 401);
        if (url.includes("/v2/companies/00000000000000")) {
          return jsonResponse({ data: null }, 404);
        }
        if (url.includes("/v2/companies/11222333000181")) {
          return jsonResponse({
            data: {
              digital_presence: {
                social_profiles: [{ url: "https://www.linkedin.com/company/acme-logistica" }],
              },
            },
          });
        }
        if (url.includes("/v2/social/people/search")) {
          return jsonResponse({
            data: {
              results: [
                {
                  name: "Marina Duarte",
                  public_id: "marina-duarte",
                  url: "https://www.linkedin.com/in/marina-duarte",
                  current_position: { job_title: "Diretora de Operações" },
                },
              ],
            },
          });
        }
        if (url.includes("/v2/contacts/people/by-social-id/marina-duarte/emails")) {
          return jsonResponse({
            data: {
              emails: [{ address: "marina@acmelog.com.br", validation_status: "ENTREGAVEL" }],
            },
          });
        }
        return jsonResponse({}, 404);
      }) as unknown as typeof fetch;

      const settings = new WorkspaceKipflowSettings(prisma as never, secrets, { fetch: fetcher });

      await expect(settings.save("ws_a", { token: "bad-kip-secret" }, ctx("ws_a"))).rejects.toThrow(
        "Could not verify this key",
      );
      expect(await settings.configured("ws_a")).toBe(false);

      await settings.save("ws_a", { token: "kip_live_secret_a" }, ctx("ws_a"));
      expect(await settings.configured("ws_a")).toBe(true);
      expect(await settings.configured("ws_b")).toBe(false);

      const source = createWorkspaceKipflowCommitteeSource({
        spaceId: "ws_a",
        settings,
        fetcher,
      });
      const people = await source.people({
        cnpj: "11.222.333/0001-81",
        domain: "acmelog.com.br",
        company: "Acme Logística",
        roles: ["Diretora"],
        limit: 3,
      });

      expect(people).toEqual([
        {
          fullName: "Marina Duarte",
          title: "Diretora de Operações",
          company: "Acme Logística",
          companyDomain: "acmelog.com.br",
          linkedinUrl: "https://www.linkedin.com/in/marina-duarte",
          email: "marina@acmelog.com.br",
        },
      ]);

      const email = await source.workEmail?.({
        fullName: "Marina Duarte",
        linkedinUrl: "https://www.linkedin.com/in/marina-duarte",
      });
      expect(email).toBe("marina@acmelog.com.br");
    });
  });

  describe("Speedio BYOK", () => {
    it("verifies HTTP Basic Auth, isolates by spaceId, and enriches contacts by CNPJ", async () => {
      const prisma = memoryPrisma();
      const secrets = memorySecrets();
      const expectedAuth = `Basic ${Buffer.from("user@empresa.com:spd_pass_123", "utf8").toString("base64")}`;

      const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const auth = (init?.headers as Record<string, string>)?.authorization;
        if (auth !== expectedAuth) return jsonResponse({ error: "unauthorized" }, 401);
        if (url.includes("00000000000000")) return jsonResponse([], 200);
        if (url.startsWith(`${SPEEDIO_BASE_URL}/search_enriched_leads/cnpj`)) {
          return jsonResponse([
            {
              cnpj: "11222333000181",
              nome_fantasia: "Acme Logística",
              dominio: "acmelog.com.br",
              contatos: [
                {
                  nome: "Pedro Nogueira",
                  cargo: "Gerente Comercial",
                  emails: ["pedro@acmelog.com.br"],
                  telefones: ["+551133334444", "+5511998887766"],
                  linkedin: "https://linkedin.com/in/pedro-nogueira",
                },
                {
                  nome: "Lucia Ferraz",
                  cargo: "CEO",
                  email: "lucia@acmelog.com.br",
                  celular: "+5511977776655",
                },
              ],
            },
          ]);
        }
        return jsonResponse([], 404);
      }) as unknown as typeof fetch;

      const settings = new WorkspaceSpeedioSettings(prisma as never, secrets, { fetch: fetcher });

      await expect(
        settings.save("ws_a", { username: "wrong", password: "wrong" }, ctx("ws_a")),
      ).rejects.toThrow("Could not verify these credentials");

      await settings.save(
        "ws_a",
        { username: "user@empresa.com", password: "spd_pass_123" },
        ctx("ws_a"),
      );
      expect(await settings.configured("ws_a")).toBe(true);
      expect(await settings.configured("ws_b")).toBe(false);

      const source = createWorkspaceSpeedioCommitteeSource({
        spaceId: "ws_a",
        settings,
        fetcher,
      });
      const people = await source.people({
        cnpj: "11.222.333/0001-81",
        company: "Acme Logística",
        domain: "acmelog.com.br",
        roles: ["CEO", "Gerente Comercial"],
        limit: 5,
      });

      expect(people).toEqual([
        {
          fullName: "Lucia Ferraz",
          title: "CEO",
          company: "Acme Logística",
          companyDomain: "acmelog.com.br",
          email: "lucia@acmelog.com.br",
          phone: "+5511977776655",
        },
        {
          fullName: "Pedro Nogueira",
          title: "Gerente Comercial",
          company: "Acme Logística",
          companyDomain: "acmelog.com.br",
          linkedinUrl: "https://linkedin.com/in/pedro-nogueira",
          email: "pedro@acmelog.com.br",
          phone: "+5511998887766",
        },
      ]);

      // Cached CNPJ lookup serves workEmail & phone without duplicate HTTP requests
      const email = await source.workEmail?.({
        fullName: "Pedro Nogueira",
        cnpj: "11222333000181",
      });
      const phone = await source.phone?.({
        fullName: "Pedro Nogueira",
        cnpj: "11222333000181",
      });
      expect(email).toBe("pedro@acmelog.com.br");
      expect(phone).toBe("+5511998887766");
    });
  });

  describe("Driva.io Hunter BYOK", () => {
    it("verifies Bearer token, isolates by spaceId, and queries /api/v1/contacts", async () => {
      const prisma = memoryPrisma();
      const secrets = memorySecrets();

      const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const auth = (init?.headers as Record<string, string>)?.authorization;
        if (auth !== "Bearer driva_tok_live") return jsonResponse({ error: "unauthorized" }, 401);
        if (url.startsWith(`${DRIVA_HUNTER_BASE_URL}/api/v1/contacts`)) {
          return jsonResponse({
            data: [
              {
                first_name: "Rafael",
                last_name: "Mendes",
                job_title: "Head de Suprimentos",
                email: "rafael.mendes@acmelog.com.br",
                whatsapp: "+5511966665544",
                linkedin_url: "https://linkedin.com/in/rafael-mendes",
                company: { name: "Acme Logística", domain: "acmelog.com.br" },
              },
            ],
          });
        }
        return jsonResponse({}, 404);
      }) as unknown as typeof fetch;

      const settings = new WorkspaceDrivaSettings(prisma as never, secrets, { fetch: fetcher });

      await expect(settings.save("ws_a", { token: "invalid_tok" }, ctx("ws_a"))).rejects.toThrow(
        "Could not verify this key",
      );

      await settings.save("ws_a", { token: "driva_tok_live" }, ctx("ws_a"));
      expect(await settings.configured("ws_a")).toBe(true);
      expect(await settings.configured("ws_b")).toBe(false);

      const source = createWorkspaceDrivaCommitteeSource({
        spaceId: "ws_a",
        settings,
        fetcher,
      });
      const people = await source.people({
        domain: "acmelog.com.br",
        company: "Acme Logística",
        roles: ["Suprimentos"],
        limit: 5,
      });

      expect(people).toEqual([
        {
          fullName: "Rafael Mendes",
          title: "Head de Suprimentos",
          company: "Acme Logística",
          companyDomain: "acmelog.com.br",
          linkedinUrl: "https://linkedin.com/in/rafael-mendes",
          email: "rafael.mendes@acmelog.com.br",
          phone: "+5511966665544",
        },
      ]);

      expect(
        await source.workEmail?.({ fullName: "Rafael Mendes", domain: "acmelog.com.br" }),
      ).toBe("rafael.mendes@acmelog.com.br");
      expect(await source.phone?.({ fullName: "Rafael Mendes", domain: "acmelog.com.br" })).toBe(
        "+5511966665544",
      );
    });
  });

  describe("End-to-end findCommittee with Kipflow + Speedio + Driva.io", () => {
    it("merges contacts from all 3 BR BYOK providers with persona classification, 0 credits, and 0 operator calls", async () => {
      const prisma = memoryPrisma();
      const secrets = memorySecrets();
      const speedioAuth = `Basic ${Buffer.from("spd_user:spd_pass", "utf8").toString("base64")}`;

      const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = (init?.headers as Record<string, string>) ?? {};
        if (url.includes("api.kipflow.io")) {
          if (headers["X-API-Key"] !== "kip_tok") return jsonResponse({}, 401);
          if (url.includes("00000000000000")) return jsonResponse({ data: null }, 404);
          if (url.includes("/v2/companies/11222333000181")) {
            return jsonResponse({
              data: {
                digital_presence: {
                  social_profiles: [{ url: "https://linkedin.com/company/acme-log" }],
                },
              },
            });
          }
          if (url.includes("/v2/social/people/search")) {
            return jsonResponse({
              data: {
                results: [
                  {
                    name: "Marina Duarte",
                    public_id: "marina-duarte",
                    url: "https://linkedin.com/in/marina-duarte",
                    current_position: { job_title: "Diretora Financeira" },
                  },
                ],
              },
            });
          }
          if (url.includes("/by-social-id/marina-duarte/emails")) {
            return jsonResponse({
              data: {
                emails: [{ address: "marina@acmelog.com.br", validation_status: "ENTREGAVEL" }],
              },
            });
          }
        }
        if (url.startsWith(SPEEDIO_BASE_URL)) {
          if (headers.authorization !== speedioAuth) return jsonResponse({}, 401);
          if (url.includes("00000000000000")) return jsonResponse([], 200);
          return jsonResponse([
            {
              nome_fantasia: "Acme Logística",
              dominio: "acmelog.com.br",
              contatos: [
                {
                  nome: "Pedro Nogueira",
                  cargo: "Gerente Comercial",
                  email: "pedro@acmelog.com.br",
                  celular: "+5511998887766",
                },
              ],
            },
          ]);
        }
        if (url.startsWith(DRIVA_HUNTER_BASE_URL)) {
          if (headers.authorization !== "Bearer driva_tok") return jsonResponse({}, 401);
          return jsonResponse({
            data: [
              {
                name: "Fernanda Lima",
                job_title: "Analista de Compras",
                email: "fernanda@acmelog.com.br",
                phone: "+5511988881111",
                company: { name: "Acme Logística", domain: "acmelog.com.br" },
              },
            ],
          });
        }
        return jsonResponse({}, 404);
      }) as unknown as typeof fetch;

      const workspaceKipflow = new WorkspaceKipflowSettings(prisma as never, secrets, {
        fetch: fetcher,
      });
      const workspaceSpeedio = new WorkspaceSpeedioSettings(prisma as never, secrets, {
        fetch: fetcher,
      });
      const workspaceDriva = new WorkspaceDrivaSettings(prisma as never, secrets, {
        fetch: fetcher,
      });

      await workspaceKipflow.save("ws_br", { token: "kip_tok" }, ctx("ws_br"));
      await workspaceSpeedio.save(
        "ws_br",
        { username: "spd_user", password: "spd_pass" },
        ctx("ws_br"),
      );
      await workspaceDriva.save("ws_br", { token: "driva_tok" }, ctx("ws_br"));

      const connected = await connectedCommitteeSources({
        prisma: prisma as never,
        composio: undefined,
        spaceId: "ws_br",
        workspaceKipflow,
        workspaceSpeedio,
        workspaceDriva,
        fetcher,
      });
      expect([...connected.keys()]).toEqual(["kipflow", "speedio", "driva"]);

      const operatorSpy = {
        person: vi.fn(async () => null),
        company: vi.fn(async () => null),
        workEmail: vi.fn(async () => null),
        phone: vi.fn(async () => null),
        people: vi.fn(async () => []),
      };
      const credits = {
        organizationOf: vi.fn(async () => "org_br"),
        spend: vi.fn(async () => ({
          ok: false as const,
          balance: { monthlyRemaining: 0, topup: 0, total: 0 },
        })),
        refund: vi.fn(async () => {}),
        recordCost: vi.fn(async () => {}),
      };
      const accountPrisma = {
        targetAccount: {
          findFirst: vi.fn(async () => ({
            id: "acc-br",
            name: "Acme Logística",
            domain: "acmelog.com.br",
            legalIdentifier: "11222333000181",
          })),
        },
        targetContact: {
          findMany: vi.fn(async () => []),
        },
      };

      const result = await findCommittee({
        prisma: accountPrisma as never,
        provider: operatorSpy,
        credits,
        connected,
        context: { spaceId: "ws_br", userId: "user-1" },
        botId: "bot-1",
        runId: "run-1",
        effectKey: "fx-br",
        args: {
          accountId: "acc-br",
          people: 5,
          providers: { profiles: "all", emails: "all", phones: "all" },
        },
      });

      expect(operatorSpy.people).not.toHaveBeenCalled();
      expect(operatorSpy.workEmail).not.toHaveBeenCalled();
      expect(operatorSpy.phone).not.toHaveBeenCalled();
      expect(credits.spend).not.toHaveBeenCalled();

      expect(result).toMatchObject({
        found: 3,
        creditsSpent: 0,
        sources: expect.objectContaining({
          kipflow: { people: 1, emails: 1, phones: 0 },
          speedio: { people: 1, emails: 1, phones: 1 },
          driva: { people: 1, emails: 1, phones: 1 },
        }),
      });
      const people = (result as { people: Array<{ name: string; persona?: string }> }).people;
      expect(people.map((p) => [p.name, p.persona])).toEqual([
        ["Marina Duarte", "decision_maker"],
        ["Pedro Nogueira", "champion"],
        ["Fernanda Lima", "influencer"],
      ]);
    });
  });
});
