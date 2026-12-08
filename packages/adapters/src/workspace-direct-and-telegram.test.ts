import { isWorkspaceTelegramProvider, workspaceTelegramProvider } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { connectedCommitteeSources } from "./committee-connected-providers.js";
import { notFoundMessage } from "./committee-tools.js";
import type { TelegramBotCredentials } from "./messaging-platforms.js";
import {
  createWorkspaceLushaCommitteeSource,
  createWorkspaceTombaCommitteeSource,
  parseLushaPerson,
  WorkspaceDirectKeys,
} from "./workspace-direct-committee-connectors.js";
import {
  WorkspaceTelegramSettings,
  withWorkspaceTelegramBots,
} from "./workspace-telegram-settings.js";

function memoryStore() {
  const rows = new Map<string, { id: string; ciphertext: string }>();
  const prisma = {
    integrationProviderConfig: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null),
      findMany: vi.fn(async ({ where }: { where: { id: { startsWith: string } } }) =>
        [...rows.values()].filter((row) => row.id.startsWith(where.id.startsWith)),
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
        }: {
          where: { id: string };
          create: { id: string; ciphertext: string };
        }) => {
          rows.set(where.id, create);
          return create;
        },
      ),
      deleteMany: vi.fn(async ({ where }: { where: { id: string } }) => {
        rows.delete(where.id);
        return { count: 1 };
      }),
    },
  };
  const secrets = {
    put: vi.fn(async (plain: string) => ({ ciphertext: `enc:${plain}` })),
    load: vi.fn(async (ciphertext: string) => ciphertext.slice(4)),
  };
  return { rows, prisma: prisma as never, secrets: secrets as never };
}

const ctx = {
  operationId: "t",
  traceId: "t",
  spaceId: "s1",
  userId: "u1",
  signal: new AbortController().signal,
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("a workspace's own Telegram bot", () => {
  it("mounts under a provider id of letters and digits that names no space id", () => {
    const provider = workspaceTelegramProvider("space_ABC-123");
    expect(isWorkspaceTelegramProvider(provider)).toBe(true);
    expect(provider).not.toContain("ABC");
    expect(isWorkspaceTelegramProvider("telegram")).toBe(false);
  });

  it("saves a token Telegram accepts, never returns it, and joins the platforms", async () => {
    const { prisma, secrets } = memoryStore();
    const fetcher = vi.fn(async () =>
      json({ ok: true, result: { is_bot: true, username: "acme_bot" } }),
    );
    const settings = new WorkspaceTelegramSettings(prisma, secrets, { fetch: fetcher as never });
    await settings.save("s1", { token: "123:abc" }, ctx);
    expect(await settings.configured("s1")).toBe(true);
    expect(await settings.username("s1")).toBe("acme_bot");
    expect(await settings.spaceIdForProvider(workspaceTelegramProvider("s1"))).toBe("s1");
    const values = await withWorkspaceTelegramBots<{ telegramBots?: TelegramBotCredentials[] }>(
      { telegramBots: [] },
      settings,
    );
    expect(values.telegramBots).toHaveLength(1);
    expect(values.telegramBots?.[0]?.name).toBe(
      workspaceTelegramProvider("s1").slice("telegram-".length),
    );
  });

  it("turns away a token Telegram refuses, with our words only", async () => {
    const { prisma, secrets } = memoryStore();
    const fetcher = vi.fn(async () =>
      json({ ok: false, description: "Unauthorized 123:abc" }, 401),
    );
    const settings = new WorkspaceTelegramSettings(prisma, secrets, { fetch: fetcher as never });
    await expect(settings.save("s1", { token: "123:abc" }, ctx)).rejects.toThrow(
      "Telegram did not accept this token",
    );
    expect(await settings.configured("s1")).toBe(false);
  });
});

describe("direct Lusha and Tomba with the workspace's own keys", () => {
  it("prefers the personal e-mail and the mobile phone from Lusha", () => {
    expect(
      parseLushaPerson({
        contact: {
          data: {
            emailAddresses: [{ email: "ana@acme.com" }, { email: "ana@gmail.com" }],
            phoneNumbers: [
              { number: "+55 11 3333-0000", phoneType: "work" },
              { number: "+55 11 99999-0000", phoneType: "mobile" },
            ],
            socialLinks: { linkedin: "https://linkedin.com/in/ana" },
          },
        },
      }),
    ).toEqual({
      email: "ana@gmail.com",
      phone: "+55 11 99999-0000",
      linkedinUrl: "https://linkedin.com/in/ana",
    });
  });

  it("answers nothing (not found, nothing charged) when Lusha misses", async () => {
    const keys = { resolve: vi.fn(async () => ({ token: "k" })) };
    const fetcher = vi.fn(async () => json({ message: "not found" }, 404));
    const source = createWorkspaceLushaCommitteeSource({
      spaceId: "s1",
      keys,
      fetcher: fetcher as never,
    });
    expect(await source.workEmail?.({ fullName: "Ana Lima", domain: "acme.com" })).toBeNull();
    expect(notFoundMessage([{ app: "lusha" } as never])).toBe("Não encontrado no Lusha");
    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      { headers: Record<string, string> },
    ];
    expect(url).toContain("/v2/person?");
    expect(init.headers.api_key).toBe("k");
  });

  it("finds people, e-mail and phone through Tomba with key and secret", async () => {
    const keys = { resolve: vi.fn(async () => ({ token: "k", secret: "s" })) };
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes("domain-search"))
        return json({
          data: {
            emails: [
              { first_name: "Ana", last_name: "Lima", position: "CEO", email: "ana@acme.com" },
            ],
          },
        });
      if (url.includes("email-finder")) return json({ data: { email: "ana@acme.com" } });
      return json({ data: { intl_format: "+55 11 99999-0000" } });
    });
    const source = createWorkspaceTombaCommitteeSource({
      spaceId: "s1",
      keys,
      fetcher: fetcher as never,
    });
    const people = await source.people({ domain: "acme.com", roles: ["CEO"], limit: 3 });
    expect(people[0]).toMatchObject({ fullName: "Ana Lima", title: "CEO", email: "ana@acme.com" });
    expect(await source.workEmail?.({ fullName: "Ana Lima", domain: "acme.com" })).toBe(
      "ana@acme.com",
    );
    expect(await source.phone?.({ fullName: "Ana Lima", email: "ana@acme.com" })).toBe(
      "+55 11 99999-0000",
    );
  });

  it("a direct key takes the place of the same app through Composio", async () => {
    const { prisma, secrets } = memoryStore();
    const fetcher = vi.fn(async () => json({ ok: true }));
    const keys = new WorkspaceDirectKeys(prisma, secrets, { fetch: fetcher as never });
    await keys.save("lusha", "s1", { token: "k" }, ctx);
    await expect(keys.save("tomba", "s1", { token: "k" }, ctx)).rejects.toThrow();
    const sources = await connectedCommitteeSources({
      prisma: { connection: { findMany: vi.fn(async () => []) } } as never,
      composio: undefined,
      spaceId: "s1",
      workspaceDirect: keys,
    });
    expect([...sources.keys()]).toEqual(["lusha"]);
  });
});
