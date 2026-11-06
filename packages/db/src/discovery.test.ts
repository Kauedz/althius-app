import { describe, expect, it } from "vitest";
import {
  addCandidate,
  dismissCandidate,
  excludeCandidate,
  hasAcceptedLgpd,
  recordLgpdAcceptance,
  restoreExclusion,
  sendCandidateToAccounts,
} from "./discovery.js";

type Row = Record<string, unknown>;

/** Matches the small subset of Prisma `where` the module uses: equality, `in`, `startsWith` and `OR`. */
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (key === "OR") return (want as Row[]).some((branch) => matches(row, branch));
    const have = row[key];
    if (want && typeof want === "object" && "in" in (want as Row)) {
      return ((want as { in: unknown[] }).in as unknown[]).includes(have);
    }
    if (want && typeof want === "object" && "startsWith" in (want as Row)) {
      return (
        typeof have === "string" && have.startsWith((want as { startsWith: string }).startsWith)
      );
    }
    return have === want;
  });
}

function table(name: string, uniques: string[][] = []) {
  const rows: Row[] = [];
  let counter = 0;
  const duplicate = (row: Row) =>
    uniques.some((keys) =>
      rows.some((other) => keys.every((key) => row[key] != null && other[key] === row[key])),
    );
  return {
    rows,
    findFirst: async ({ where }: { where: Row }) => rows.find((row) => matches(row, where)) ?? null,
    create: async ({ data }: { data: Row }) => {
      const row = {
        id: `${name}-${++counter}`,
        status: "new",
        createdAt: new Date("2026-11-06T12:00:00Z"),
        location: null,
        accountId: null,
        legalIdentifier: null,
        ...data,
      };
      if (duplicate(row)) throw Object.assign(new Error("unique"), { code: "P2002" });
      rows.push(row);
      return row;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = rows.filter((row) => matches(row, where));
      for (const row of found) Object.assign(row, data);
      return { count: found.length };
    },
    deleteMany: async ({ where }: { where: Row }) => {
      const kept = rows.filter((row) => !matches(row, where));
      const count = rows.length - kept.length;
      rows.splice(0, rows.length, ...kept);
      return { count };
    },
  };
}

function setup() {
  const discoveryCandidate = table("cand", [
    ["spaceId", "domain"],
    ["spaceId", "cnpjRoot"],
  ]);
  const discoveryExclusion = table("excl", [
    ["spaceId", "domain"],
    ["spaceId", "cnpjRoot"],
  ]);
  const targetAccount = table("acc", [["spaceId", "domain"]]);
  const accepted: Row[] = [];
  const lgpdAcceptance = {
    findFirst: async ({ where }: { where: Row }) =>
      accepted.find((row) => matches(row, where)) ?? null,
    upsert: async ({ create }: { create: Row }) => {
      if (!accepted.some((row) => matches(row, create))) accepted.push(create);
      return create;
    },
  };
  const prisma = { discoveryCandidate, discoveryExclusion, targetAccount, lgpdAcceptance };
  return {
    prisma: prisma as never,
    discoveryCandidate,
    discoveryExclusion,
    targetAccount,
    accepted,
  };
}

const bot = { source: "bot" as const, createdByBotId: "bot-1" };
const SPACE = "ws";
const CNPJ = "11222333000181";

describe("proposing a company", () => {
  it("adds it with its site normalized, its CNPJ and the root every branch shares", async () => {
    const { prisma, discoveryCandidate } = setup();
    const result = await addCandidate(
      prisma,
      SPACE,
      {
        name: "Acme Cargas",
        domain: "https://www.Acme.example/pt",
        cnpj: "11.222.333/0001-81",
        reason: "Importa pelo porto de Santos",
      },
      bot,
    );
    expect(result).toMatchObject({
      result: "added",
      candidate: { name: "Acme Cargas", domain: "acme.example" },
    });
    expect(discoveryCandidate.rows[0]).toMatchObject({
      domain: "acme.example",
      legalIdentifier: CNPJ,
      cnpjRoot: "11222333",
      source: "bot",
      createdByBotId: "bot-1",
    });
  });

  it("keeps the address given, as typed, with the CEP as digits", async () => {
    const { prisma, discoveryCandidate } = setup();
    await addCandidate(
      prisma,
      SPACE,
      {
        name: "Acme",
        domain: "acme.example",
        location: { city: "Recife", state: "PE", postalCode: "50.000-000" },
      },
      bot,
    );
    expect(discoveryCandidate.rows[0]?.location).toMatchObject({
      city: "Recife",
      postalCode: "50000000",
      country: "BR",
    });
  });

  it("answers that it already exists when the same site or the same CNPJ root comes again", async () => {
    const { prisma } = setup();
    await addCandidate(prisma, SPACE, { name: "Acme", domain: "acme.example", cnpj: CNPJ }, bot);
    expect(
      await addCandidate(prisma, SPACE, { name: "Acme again", domain: "www.acme.example" }, bot),
    ).toMatchObject({ result: "exists" });
    // A branch of the same company: same root, other check digits, so only the root is compared.
    expect(
      await addCandidate(prisma, SPACE, { name: "Acme filial", cnpj: "11222333" }, bot),
    ).toMatchObject({ result: "exists" });
  });

  it("does not propose a company that is already an account", async () => {
    const { prisma, targetAccount } = setup();
    await targetAccount.create({ data: { spaceId: SPACE, name: "Acme", domain: "acme.example" } });
    expect(
      await addCandidate(prisma, SPACE, { name: "Acme", domain: "acme.example" }, bot),
    ).toEqual({
      result: "in_accounts",
      candidate: null,
    });
    await targetAccount.create({
      data: { spaceId: SPACE, name: "Beta", legalIdentifier: "99888777000155" },
    });
    expect(
      await addCandidate(prisma, SPACE, { name: "Beta filial", cnpj: "99.888.777/0002-36" }, bot),
    ).toMatchObject({ result: "in_accounts" });
  });

  it("does not propose what the workspace excluded", async () => {
    const { prisma, discoveryExclusion } = setup();
    await discoveryExclusion.create({
      data: { spaceId: SPACE, name: "Acme", cnpjRoot: "11222333" },
    });
    expect(await addCandidate(prisma, SPACE, { name: "Acme filial", cnpj: CNPJ }, bot)).toEqual({
      result: "excluded",
      candidate: null,
    });
  });

  it("keeps workspaces apart", async () => {
    const { prisma } = setup();
    await addCandidate(prisma, SPACE, { name: "Acme", domain: "acme.example" }, bot);
    expect(
      await addCandidate(prisma, "other", { name: "Acme", domain: "acme.example" }, bot),
    ).toMatchObject({ result: "added" });
  });

  it("refuses a site or a CNPJ that is not one, without storing anything", async () => {
    const { prisma, discoveryCandidate } = setup();
    expect(await addCandidate(prisma, SPACE, { name: "A", domain: "acme" }, bot)).toEqual({
      error: "domain must look like acme.com.",
    });
    expect(await addCandidate(prisma, SPACE, { name: "A", cnpj: "123" }, bot)).toEqual({
      error: "The CNPJ must have 14 digits.",
    });
    expect(discoveryCandidate.rows).toHaveLength(0);
  });
});

describe("deciding on a candidate", () => {
  async function candidate(extra: Record<string, unknown> = {}) {
    const ctx = setup();
    await addCandidate(
      ctx.prisma,
      SPACE,
      {
        name: "Acme",
        domain: "acme.example",
        cnpj: CNPJ,
        location: { city: "Recife", state: "PE" },
        segment: "Logística",
        ...extra,
      },
      bot,
    );
    return { ...ctx, id: String(ctx.discoveryCandidate.rows[0]?.id) };
  }

  it("sends it to Accounts with its site, CNPJ and address, and marks it sent", async () => {
    const { prisma, id, targetAccount, discoveryCandidate } = await candidate();
    const result = await sendCandidateToAccounts(prisma, SPACE, id, "user-1");
    expect(result.ok).toBe(true);
    expect(targetAccount.rows[0]).toMatchObject({
      name: "Acme",
      domain: "acme.example",
      segment: "Logística",
      legalIdentifier: CNPJ,
      createdByUserId: "user-1",
    });
    expect(targetAccount.rows[0]?.location).toMatchObject({ city: "Recife", state: "PE" });
    expect(discoveryCandidate.rows[0]).toMatchObject({
      status: "sent",
      accountId: targetAccount.rows[0]?.id,
      decidedByUserId: "user-1",
    });
  });

  it("decides only once: a second send finds nothing to claim and creates no second account", async () => {
    const { prisma, id, targetAccount } = await candidate();
    await sendCandidateToAccounts(prisma, SPACE, id, "user-1");
    expect(await sendCandidateToAccounts(prisma, SPACE, id, "user-2")).toEqual({
      ok: false,
      error: "This candidate was already decided.",
    });
    expect(targetAccount.rows).toHaveLength(1);
  });

  it("puts it back when the account could not be created", async () => {
    const { prisma, id, targetAccount, discoveryCandidate } = await candidate();
    targetAccount.create = async () => {
      throw new Error("db down");
    };
    await expect(sendCandidateToAccounts(prisma, SPACE, id, "user-1")).rejects.toThrow("db down");
    expect(discoveryCandidate.rows[0]).toMatchObject({ status: "new", decidedByUserId: null });
  });

  it("dismisses it without excluding it", async () => {
    const { prisma, id, discoveryCandidate, discoveryExclusion } = await candidate();
    expect(await dismissCandidate(prisma, SPACE, id, "user-1")).toEqual({ ok: true, value: true });
    expect(discoveryCandidate.rows[0]?.status).toBe("dismissed");
    expect(discoveryExclusion.rows).toHaveLength(0);
  });

  it("excludes the company and its branches", async () => {
    const { prisma, id, discoveryCandidate, discoveryExclusion } = await candidate();
    expect(await excludeCandidate(prisma, SPACE, id, "user-1")).toEqual({ ok: true, value: true });
    expect(discoveryCandidate.rows[0]?.status).toBe("excluded");
    expect(discoveryExclusion.rows[0]).toMatchObject({
      cnpjRoot: "11222333",
      domain: "acme.example",
    });
    expect(
      await addCandidate(prisma, SPACE, { name: "Acme filial", cnpj: "11222333000262" }, bot),
    ).toMatchObject({ result: "excluded" });
  });

  it("cannot exclude what it could not recognize later", async () => {
    const ctx = setup();
    await addCandidate(ctx.prisma, SPACE, { name: "No identifiers" }, bot);
    const id = String(ctx.discoveryCandidate.rows[0]?.id);
    expect(await excludeCandidate(ctx.prisma, SPACE, id, "user-1")).toEqual({
      ok: false,
      error: "Add the site or the CNPJ first, so it can be recognized.",
    });
    expect(ctx.discoveryCandidate.rows[0]?.status).toBe("new");
  });

  it("does not decide on a candidate of another workspace", async () => {
    const { prisma, id } = await candidate();
    expect(await sendCandidateToAccounts(prisma, "other", id, "user-1")).toEqual({
      ok: false,
      error: "Candidate not found.",
    });
    expect(await dismissCandidate(prisma, "other", id, "user-1")).toEqual({
      ok: false,
      error: "Candidate not found.",
    });
    expect(await excludeCandidate(prisma, "other", id, "user-1")).toEqual({
      ok: false,
      error: "Candidate not found.",
    });
  });

  it("lets an excluded company be proposed again when the exclusion is lifted", async () => {
    const { prisma, id, discoveryCandidate, discoveryExclusion } = await candidate();
    await excludeCandidate(prisma, SPACE, id, "user-1");
    const exclusionId = String(discoveryExclusion.rows[0]?.id);
    expect(await restoreExclusion(prisma, SPACE, exclusionId)).toEqual({ ok: true, value: true });
    expect(discoveryExclusion.rows).toHaveLength(0);
    expect(discoveryCandidate.rows[0]?.status).toBe("new");
    expect(await restoreExclusion(prisma, SPACE, exclusionId)).toEqual({
      ok: false,
      error: "Exclusion not found.",
    });
  });
});

describe("the acceptance of the data-responsibility term", () => {
  const input = {
    spaceId: SPACE,
    userId: "user-1",
    kind: "discovery_send" as const,
    version: "v1",
  };

  it("is kept as proof, once, and found again for the same person, place, purpose and version", async () => {
    const { prisma, accepted } = setup();
    expect(await hasAcceptedLgpd(prisma, input)).toBe(false);
    await recordLgpdAcceptance(prisma, input);
    await recordLgpdAcceptance(prisma, input);
    expect(accepted).toHaveLength(1);
    expect(await hasAcceptedLgpd(prisma, input)).toBe(true);
  });

  it("does not carry over to another purpose, another person, another workspace or a new version", async () => {
    const { prisma } = setup();
    await recordLgpdAcceptance(prisma, input);
    expect(await hasAcceptedLgpd(prisma, { ...input, kind: "committee_enrichment" })).toBe(false);
    expect(await hasAcceptedLgpd(prisma, { ...input, userId: "user-2" })).toBe(false);
    expect(await hasAcceptedLgpd(prisma, { ...input, spaceId: "other" })).toBe(false);
    expect(await hasAcceptedLgpd(prisma, { ...input, version: "v2" })).toBe(false);
  });
});
