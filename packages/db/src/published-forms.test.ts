import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitPublishedForm } from "./published-forms.js";

const createAccount = vi.fn();
const addContactToAccount = vi.fn();
const emitFunnelEvent = vi.fn();

vi.mock("./accounts.js", () => ({
  createAccount: (...args: any[]) => createAccount(...args),
  addContactToAccount: (...args: any[]) => addContactToAccount(...args),
}));
vi.mock("./funnel-events.js", () => ({
  emitFunnelEvent: (...args: any[]) => emitFunnelEvent(...args),
}));
vi.mock("./reply-notices.js", () => ({
  createReplyNotices: vi.fn(async () => 1),
}));

function makePrisma(overrides: Record<string, any> = {}) {
  const form = {
    id: "f1",
    spaceId: "s1",
    title: "Form Teste",
    successMessage: "Ok",
    fields: [
      { id: "name", key: "name", label: "Nome", type: "text", required: true },
      { id: "email", key: "email", label: "E-mail", type: "email", required: true },
      { id: "company", key: "company", label: "Empresa", type: "text", required: true },
    ],
  };
  const calls: any[] = [];
  const prisma: any = {
    calls,
    publishedForm: { findFirst: vi.fn(async () => form) },
    publishedFormSubmission: {
      count: vi.fn(async () => 0),
      create: vi.fn(async ({ data }: any) => {
        calls.push(["submission", data]);
        return { id: data.status === "spam" ? "" : "sub1" };
      }),
    },
    targetAccount: { findFirst: vi.fn(async () => ({ stage: "discovery", archivedAt: null })) },
    targetContact: {
      findFirst: vi.fn(async () => null),
      update: vi.fn(async (...args: any[]) => {
        calls.push(["contact.update", ...args]);
        return {};
      }),
    },
    targetInteraction: {
      create: vi.fn(async ({ data }: any) => {
        calls.push(["interaction", data]);
        return { id: "i1" };
      }),
    },
    lgpdAcceptance: {
      upsert: vi.fn(async (args: any) => {
        calls.push(["lgpd", args]);
        return {};
      }),
    },
    ...overrides,
  };
  return prisma;
}

describe("submitPublishedForm", () => {
  beforeEach(() => {
    createAccount.mockReset().mockResolvedValue({ ok: true, value: { id: "a1" } });
    addContactToAccount.mockReset().mockResolvedValue({ id: "c1" });
    emitFunnelEvent.mockReset().mockResolvedValue({ emitted: true, eventId: "e1" });
  });

  it("rejects missing consent without creating account", async () => {
    const prisma = makePrisma();
    const res = await submitPublishedForm(prisma, {
      slug: "slugslugslugslug",
      values: { name: "A", email: "a@acme.com", company: "Acme" },
      consent: false,
    });
    expect(res.ok).toBe(false);
    expect(createAccount).not.toHaveBeenCalled();
    expect(emitFunnelEvent).not.toHaveBeenCalled();
  });

  it("rejects rate limit and does not create account", async () => {
    const prisma = makePrisma({
      publishedFormSubmission: {
        count: vi.fn(async () => 3),
        create: vi.fn(async ({ data }: any) => ({ id: data.status })),
      },
    });
    const res = await submitPublishedForm(prisma, {
      slug: "slugslugslugslug",
      values: { name: "A", email: "a@acme.com", company: "Acme" },
      consent: true,
      ip: "1.2.3.4",
    });
    expect(res).toMatchObject({ ok: false, status: 429 });
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("rejects honeypot payload without creating account", async () => {
    const prisma = makePrisma();
    const res = await submitPublishedForm(prisma, {
      slug: "slugslugslugslug",
      values: { name: "A", email: "a@acme.com", company: "Acme" },
      consent: true,
      honeypot: "bot",
    });
    expect(res.ok).toBe(true);
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("creates submission, interaction and emits form_submitted once", async () => {
    const prisma = makePrisma();
    const res = await submitPublishedForm(prisma, {
      slug: "slugslugslugslug",
      values: { name: "Ana", email: "ana@acme.com", company: "Acme" },
      consent: true,
    });
    expect(res).toMatchObject({ ok: true, submissionId: "sub1" });
    expect(createAccount).toHaveBeenCalledTimes(1);
    expect(addContactToAccount).toHaveBeenCalledTimes(1);
    expect(emitFunnelEvent).toHaveBeenCalledTimes(1);
    expect(emitFunnelEvent.mock.calls[0]?.[1]).toMatchObject({
      eventType: "form_submitted",
      factId: "sub1",
      accountId: "a1",
    });
    expect(prisma.targetInteraction.create).toHaveBeenCalled();
  });

  it("does not duplicate contact on same email and records new submission", async () => {
    const prisma = makePrisma({
      publishedFormSubmission: {
        count: vi.fn(async () => 0),
        create: vi.fn(async () => ({ id: "sub2" })),
      },
      targetContact: {
        findFirst: vi.fn(async () => ({ id: "existing-contact" })),
        update: vi.fn(async () => ({})),
      },
    });
    const res = await submitPublishedForm(prisma, {
      slug: "slugslugslugslug",
      values: { name: "Ana", email: "ana@acme.com", company: "Acme" },
      consent: true,
    });
    expect(res).toMatchObject({ ok: true, submissionId: "sub2" });
    expect(addContactToAccount).not.toHaveBeenCalled();
    expect(prisma.targetContact.update).toHaveBeenCalled();
  });

  it("does not reopen discarded account", async () => {
    const prisma = makePrisma({
      targetAccount: { findFirst: vi.fn(async () => ({ stage: "discarded", archivedAt: null })) },
      publishedFormSubmission: {
        count: vi.fn(async () => 0),
        create: vi.fn(async ({ data }: any) => ({
          id: data.status === "rejected" ? "subr" : "sub1",
        })),
      },
    });
    const res = await submitPublishedForm(prisma, {
      slug: "slugslugslugslug",
      values: { name: "Ana", email: "ana@acme.com", company: "Acme" },
      consent: true,
    });
    expect(res.ok).toBe(true);
    expect(emitFunnelEvent).not.toHaveBeenCalled();
    expect(prisma.publishedFormSubmission.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "rejected", reason: "account_discarded" }),
      }),
    );
  });
});
