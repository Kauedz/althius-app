import { describe, expect, it, vi } from "vitest";
import {
  createAccountNote,
  deleteAccountNote,
  matchCrmCompany,
  toAccountNoteDto,
  updateAccountNote,
} from "./account-crm.js";

const company = (
  externalId: string,
  name: string,
  website: string | null = null,
  cnpj: string | null = null,
) => ({ externalId, name, website, cnpj });
const acme = {
  name: "Acme Cargas Ltda",
  domain: "acme.example",
  legalIdentifier: "11222333000181",
};

describe("matchCrmCompany", () => {
  it("trusts the CNPJ above all, written as the CRM wrote it", () => {
    const match = matchCrmCompany(acme, [
      company("1", "Acme Cargas", "acme.example"),
      company("2", "Acme Matriz", null, "11.222.333/0001-81"),
    ]);
    expect(match).toMatchObject({ sure: true, kind: "cnpj", company: { externalId: "2" } });
  });

  it("then the site, in any way it is written", () => {
    const match = matchCrmCompany({ ...acme, legalIdentifier: null }, [
      company("1", "Outra", "https://www.ACME.example/contato"),
      company("2", "Beta", "beta.example"),
    ]);
    expect(match).toMatchObject({ sure: true, kind: "domain", company: { externalId: "1" } });
  });

  it("only suggests by the name, without the words that make companies alike", () => {
    const match = matchCrmCompany({ name: "Acme Cargas", domain: null, legalIdentifier: null }, [
      company("1", "ACME CARGAS S.A.", "outro.example"),
    ]);
    expect(match).toMatchObject({ sure: false, kind: "name", company: { externalId: "1" } });
  });

  it("never picks between two companies that fit alike", () => {
    expect(
      matchCrmCompany({ ...acme, legalIdentifier: null }, [
        company("1", "A", "acme.example"),
        company("2", "B", "www.acme.example"),
      ]),
    ).toBeNull();
    expect(
      matchCrmCompany({ name: "Acme", domain: null, legalIdentifier: null }, [
        company("1", "Acme"),
        company("2", "ACME"),
      ]),
    ).toBeNull();
  });

  it("matches nothing for a name too short to mean anything, or a company that shares nothing", () => {
    expect(
      matchCrmCompany({ name: "Ab", domain: null, legalIdentifier: null }, [company("1", "Ab")]),
    ).toBeNull();
    expect(matchCrmCompany(acme, [company("1", "Zeta", "zeta.example")])).toBeNull();
  });

  it("returns the very company it was given, with whatever else the caller kept on it", () => {
    const given = { ...company("1", "Acme", "acme.example"), url: "https://crm.example/1" };
    expect(matchCrmCompany(acme, [given])?.company).toBe(given);
  });
});

const row = (overrides: Record<string, unknown> = {}) => ({
  id: "n-1",
  spaceId: "ws",
  accountId: "acc-1",
  body: "Falou com a diretoria",
  source: "manual",
  provider: null,
  externalId: null,
  authorUserId: "u1",
  authorName: "Ana",
  occurredAt: new Date("2026-11-01T10:00:00.000Z"),
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...overrides,
});

function notesDb(current: ReturnType<typeof row> | null, accountFound = true) {
  const update = vi.fn(async ({ data }: { data: { body: string } }) => ({
    ...(current as object),
    ...data,
  }));
  const remove = vi.fn(async () => current);
  const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "n-new",
    ...data,
  }));
  return {
    update,
    remove,
    create,
    prisma: {
      accountNote: { findFirst: vi.fn(async () => current), update, delete: remove, create },
      targetAccount: { findFirst: vi.fn(async () => (accountFound ? { id: "acc-1" } : null)) },
    } as never,
  };
}

describe("notes of an account", () => {
  const ana = { userId: "u1", admin: false };

  it("keeps a note with the author's name as it was then", async () => {
    const { prisma, create } = notesDb(null);
    const done = await createAccountNote(
      prisma,
      "ws",
      { accountId: "acc-1", body: "Oi" },
      { userId: "u1", name: "Ana" },
    );
    expect(done.ok).toBe(true);
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        source: "manual",
        authorUserId: "u1",
        authorName: "Ana",
        body: "Oi",
      }),
    });
  });

  it("refuses a note on an account the workspace does not have", async () => {
    const { prisma, create } = notesDb(null, false);
    const done = await createAccountNote(
      prisma,
      "ws",
      { accountId: "nope", body: "Oi" },
      { userId: "u1", name: "Ana" },
    );
    expect(done).toEqual({ ok: false, error: "Account not found." });
    expect(create).not.toHaveBeenCalled();
  });

  it("lets the author, and an admin, change and remove it, and nobody else", async () => {
    const mine = notesDb(row());
    expect((await updateAccountNote(mine.prisma, "ws", { id: "n-1", body: "Novo" }, ana)).ok).toBe(
      true,
    );
    expect((await deleteAccountNote(mine.prisma, "ws", "n-1", ana)).ok).toBe(true);

    const admin = notesDb(row());
    const byAdmin = await updateAccountNote(
      admin.prisma,
      "ws",
      { id: "n-1", body: "Novo" },
      { userId: "u9", admin: true },
    );
    expect(byAdmin.ok).toBe(true);

    const other = notesDb(row());
    const stranger = { userId: "u2", admin: false };
    expect(
      (await updateAccountNote(other.prisma, "ws", { id: "n-1", body: "Novo" }, stranger)).ok,
    ).toBe(false);
    expect((await deleteAccountNote(other.prisma, "ws", "n-1", stranger)).ok).toBe(false);
    expect(other.update).not.toHaveBeenCalled();
    expect(other.remove).not.toHaveBeenCalled();
  });

  it("keeps the CRM's own notes the CRM's: not even an admin changes them here", async () => {
    const crm = notesDb(
      row({ source: "crm", provider: "hubspot", externalId: "h1", authorUserId: null }),
    );
    const admin = { userId: "u1", admin: true };
    expect((await updateAccountNote(crm.prisma, "ws", { id: "n-1", body: "x" }, admin)).ok).toBe(
      false,
    );
    expect((await deleteAccountNote(crm.prisma, "ws", "n-1", admin)).ok).toBe(false);
    expect(crm.update).not.toHaveBeenCalled();
  });

  it("says who may change a note, and from which CRM a note came", () => {
    expect(toAccountNoteDto(row() as never, ana).editable).toBe(true);
    expect(toAccountNoteDto(row() as never, { userId: "u2", admin: false }).editable).toBe(false);
    const fromCrm = toAccountNoteDto(row({ source: "crm", provider: "pipedrive" }) as never, {
      userId: "u1",
      admin: true,
    });
    expect(fromCrm).toMatchObject({ source: "crm", crmLabel: "Pipedrive", editable: false });
  });
});
