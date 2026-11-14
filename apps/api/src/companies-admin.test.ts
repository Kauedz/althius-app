import { describe, expect, it, vi } from "vitest";
import { senderAccountsRoutes } from "./routes/sender-accounts.js";

function createContext({
  isAdmin = true,
  hasEmail = false,
  emailSend = vi.fn(),
  emailId = "resend",
} = {}) {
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
      findMany: vi.fn(async () => [
        {
          id: "inv-9",
          email: "late@newco.test",
          role: "member",
          expiresAt: new Date("2026-12-01"),
        },
      ]),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        where.id === "inv-9"
          ? {
              id: "inv-9",
              email: "late@newco.test",
              role: "admin",
              status: "pending",
              inviterId: "admin-user",
              organization: { name: "New Co" },
            }
          : null,
      ),
      update: vi.fn(async () => ({})),
    },
    member: {
      findFirst: vi.fn(async () => null),
    },
  };

  const env = {
    adminEmails: ["admin@example.test"],
    webOrigin: "https://althius.test",
    emailFrom: "Althius <hello@mail.example.test>",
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
    email: hasEmail ? { send: emailSend, describe: () => ({ id: emailId }) } : undefined,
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
    expect(result.emailSent).toBe(true);
    expect(emailSend).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "lead@newco.test",
        subject: expect.stringContaining("New Co"),
      }),
    );
  });

  it("keeps the invitation and hands back the link when the e-mail fails to send", async () => {
    const emailSend = vi.fn(async () => {
      throw new Error("provider down");
    });
    const { routes, actor } = createContext({ hasEmail: true, emailSend });

    const result = await routes.companiesAdmin.create({
      context: { actor },
      input: { name: "New Co", email: "lead@newco.test" },
    });

    expect(result).toMatchObject({
      invitationId: "inv-1",
      emailSent: false,
      inviteUrl: "https://althius.test/invite/inv-1",
    });
  });

  it("does not count a provider that only keeps a copy as delivered", async () => {
    const emailSend = vi.fn(async () => undefined);
    const { routes, actor } = createContext({ hasEmail: true, emailSend, emailId: "log" });

    const result = await routes.companiesAdmin.create({
      context: { actor },
      input: { name: "New Co", email: "lead@newco.test" },
    });

    expect(result.emailSent).toBe(false);
    expect(result.inviteUrl).toBe("https://althius.test/invite/inv-1");
  });
});

describe("companiesAdmin invitations", () => {
  it("lists a company's pending invitations for operators only", async () => {
    const { routes, actor } = createContext();
    await expect(
      routes.companiesAdmin.pendingInvitations({
        context: { actor },
        input: { organizationId: "org" },
      }),
    ).resolves.toEqual([
      {
        id: "inv-9",
        email: "late@newco.test",
        role: "member",
        expiresAt: "2026-12-01T00:00:00.000Z",
      },
    ]);

    const other = createContext({ isAdmin: false });
    await expect(
      other.routes.companiesAdmin.pendingInvitations({
        context: { actor: other.actor },
        input: { organizationId: "org" },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("sends a pending invitation again, renewed, in the inviter's name", async () => {
    const emailSend = vi.fn(async () => undefined);
    const { routes, actor, deps } = createContext({ hasEmail: true, emailSend });

    const result = await routes.companiesAdmin.resendInvitation({
      context: { actor },
      input: { invitationId: "inv-9" },
    });

    expect(result).toEqual({ emailSent: true, inviteUrl: "https://althius.test/invite/inv-9" });
    expect(deps.prisma.invitation.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "inv-9" } }),
    );
    expect(emailSend).toHaveBeenCalledWith(
      expect.objectContaining({ to: "late@newco.test", subject: expect.stringContaining("Admin") }),
    );
  });

  it("answers not found for an invitation that is gone or no longer pending", async () => {
    const { routes, actor } = createContext({ hasEmail: true });
    await expect(
      routes.companiesAdmin.resendInvitation({
        context: { actor },
        input: { invitationId: "nope" },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("emailAdmin", () => {
  it("says how e-mail is sent and whether it reaches people", async () => {
    const real = createContext({ hasEmail: true });
    await expect(
      real.routes.emailAdmin.status({ context: { actor: real.actor } }),
    ).resolves.toEqual({
      provider: "resend",
      delivers: true,
      from: "Althius <hello@mail.example.test>",
    });

    const none = createContext({ hasEmail: false });
    await expect(
      none.routes.emailAdmin.status({ context: { actor: none.actor } }),
    ).resolves.toMatchObject({ provider: "none", delivers: false });
  });

  it("sends the test e-mail to the operator and nobody else", async () => {
    const emailSend = vi.fn(async () => undefined);
    const { routes, actor } = createContext({ hasEmail: true, emailSend });

    await expect(routes.emailAdmin.sendTest({ context: { actor } })).resolves.toEqual({
      emailSent: true,
      to: "admin@example.test",
    });
    expect(emailSend).toHaveBeenCalledWith(expect.objectContaining({ to: "admin@example.test" }));
  });

  it("refuses non-operators", async () => {
    const { routes, actor } = createContext({ isAdmin: false, hasEmail: true });
    await expect(routes.emailAdmin.sendTest({ context: { actor } })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
