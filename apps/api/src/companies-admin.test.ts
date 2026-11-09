import { describe, expect, it, vi } from "vitest";
import { senderAccountsRoutes } from "./routes/sender-accounts.js";

function createContext({ isAdmin = true, hasEmail = false, emailSend = vi.fn() } = {}) {
  const prisma = {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        if (where.id === "admin-user") {
          return { email: "admin@example.test", emailVerified: true, name: "Admin" };
        }
        return { email: "other@example.test", emailVerified: true, name: "Other" };
      }),
    },
    organization: {
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(async () => null),
      create: vi.fn(async ({ data }: any) => ({ ...data })),
    },
    space: {
      create: vi.fn(async ({ data }: any) => ({ ...data })),
      findFirst: vi.fn(async () => null),
    },
    billingAccount: {
      upsert: vi.fn(),
    },
    invitation: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: any) => ({ ...data, id: "inv-1" })),
    },
    member: {
      findFirst: vi.fn(async () => null),
    },
  };

  const env = {
    adminEmails: ["admin@example.test"],
    webOrigin: "https://althius.test",
  };

  const actor = {
    userId: isAdmin ? "admin-user" : "non-admin-user",
    spaceId: "space-1",
    email: isAdmin ? "admin@example.test" : "other@example.test",
    isDeploymentOwner: false,
  };

  const authed = new Proxy(
    {},
    {
      get: () =>
        new Proxy(
          {},
          {
            get: () => ({
              handler: (fn: any) => fn,
            }),
          },
        ),
    },
  );

  const deps = {
    prisma,
    env,
    email: hasEmail ? { send: emailSend } : undefined,
  };

  return {
    routes: senderAccountsRoutes({ authed, deps } as any) as any,
    actor,
    deps,
    emailSend,
  };
}

describe("companiesAdmin.create", () => {
  it("rejects non-admin users with FORBIDDEN", async () => {
    const { routes, actor } = createContext({ isAdmin: false });

    await expect(
      routes.companiesAdmin.create({
        context: { actor },
        input: { name: "New Co", email: "lead@newco.test" },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("provisions company and returns inviteUrl when transactional email is not configured", async () => {
    const { routes, actor } = createContext({ isAdmin: true, hasEmail: false });

    const result = await routes.companiesAdmin.create({
      context: { actor },
      input: { name: "New Co", email: "lead@newco.test", seats: 10 },
    });

    expect(result).toMatchObject({
      organizationId: expect.any(String),
      spaceId: expect.any(String),
      invitationId: "inv-1",
      inviteUrl: "https://althius.test/invite/inv-1",
    });
  });

  it("sends invitation email when transactional email is configured", async () => {
    const emailSend = vi.fn(async () => undefined);
    const { routes, actor } = createContext({ isAdmin: true, hasEmail: true, emailSend });

    const result = await routes.companiesAdmin.create({
      context: { actor },
      input: { name: "New Co", email: "lead@newco.test" },
    });

    expect(result.inviteUrl).toBeUndefined();
    expect(emailSend).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "lead@newco.test",
      }),
    );
  });
});
