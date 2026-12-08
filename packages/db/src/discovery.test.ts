import { describe, expect, it } from "vitest";
import {
  addCandidate,
  dismissCandidate,
  excludeCandidate,
  hasRememberedLgpd,
  isLgpdCovered,
  locateCandidate,
  recordLgpdAcceptance,
  restoreExclusion,
  sendCandidateToAccounts,
} from "./discovery.js";

type Row = Record<string, unknown>;

/** Matches the small subset of Prisma `where` the module uses: equality, `in`, `startsWith` and `OR`. */
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (key === "OR") return (want as Row[]).some((branch) => matches(row, branch));
    if (key === "AND") return (want as Row[]).every((branch) => matches(row, branch));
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
    ["spaceId", "roundId", "domain"],
    ["spaceId", "roundId", "cnpjRoot"],
  ]);
  const discoveryExclusion = table("excl", [
    ["spaceId", "domain"],
    ["spaceId", "cnpjRoot"],
  ]);
  const targetAccount = table("acc", [["spaceId", "domain"]]);
  const targetAccountSignal = table("sig", [["accountId", "dedupeKey"]]);
  const accepted: Row[] = [];
  const lgpdAcceptance = {
    findFirst: async ({ where }: { where: Row }) =>
      accepted.find((row) => matches(row, where)) ?? null,
    upsert: async ({
      create,
      update,
    }: {
      where: unknown;
      create: Row;
      update: Row & { acceptCount?: { increment: number } };
    }) => {
      const same = {
        spaceId: create.spaceId,
        userId: create.userId,
        kind: create.kind,
        termVersion: create.termVersion,
      };
      const found = accepted.find((row) => matches(row, same));
      if (!found) {
        accepted.push({ acceptCount: 1, remember: false, ...create });
        return create;
      }
      const { acceptCount, ...rest } = update;
      Object.assign(found, rest, {
        acceptCount: (found.acceptCount as number) + (acceptCount?.increment ?? 0),
      });
      return found;
    },
  };
  const prisma = {
    discoveryCandidate,
    discoveryExclusion,
    targetAccount,
    targetAccountSignal,
    lgpdAcceptance,
  };
  return {
    prisma: prisma as never,
    discoveryCandidate,
    discoveryExclusion,
    targetAccount,
    targetAccountSignal,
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

  it("keeps an earlier search's row and adds a new row for this search", async () => {
    const { prisma, discoveryCandidate } = setup();
    const round = { source: "round" as const, createdByBotId: "bot-1" };
    await addCandidate(
      prisma,
      SPACE,
      { name: "Acme", domain: "acme.example", roundId: "round-old" },
      round,
    );
    const again = await addCandidate(
      prisma,
      SPACE,
      { name: "Acme", domain: "acme.example", roundId: "round-new" },
      round,
    );
    expect(again).toMatchObject({
      result: "added",
      candidate: { roundId: "round-new" },
    });
    expect(discoveryCandidate.rows).toHaveLength(2);
    expect(discoveryCandidate.rows.map((row) => row.roundId).sort()).toEqual([
      "round-new",
      "round-old",
    ]);
    expect(discoveryCandidate.rows.find((row) => row.roundId === "round-old")?.name).toBe("Acme");
  });

  it("still hides a recently dismissed company from a later search", async () => {
    const { prisma, discoveryCandidate } = setup();
    const round = { source: "round" as const, createdByBotId: "bot-1" };
    await addCandidate(
      prisma,
      SPACE,
      { name: "Acme", domain: "acme.example", roundId: "round-old" },
      round,
    );
    discoveryCandidate.rows[0]!.status = "dismissed";
    discoveryCandidate.rows[0]!.decidedAt = new Date();
    discoveryCandidate.rows[0]!.updatedAt = new Date();
    expect(
      await addCandidate(
        prisma,
        SPACE,
        { name: "Acme", domain: "acme.example", roundId: "round-new" },
        round,
      ),
    ).toMatchObject({ result: "dismissed_recent", candidate: null });
    expect(discoveryCandidate.rows).toHaveLength(1);
  });

  it("moves a sent or excluded company's row to the search too, without changing its status", async () => {
    const { prisma, discoveryCandidate, discoveryExclusion, targetAccount } = setup();
    await discoveryCandidate.create({
      data: {
        spaceId: SPACE,
        name: "Acme",
        domain: "acme.example",
        status: "sent",
        accountId: "acc-1",
        roundId: null,
      },
    });
    await targetAccount.create({ data: { spaceId: SPACE, name: "Acme", domain: "acme.example" } });
    expect(
      await addCandidate(
        prisma,
        SPACE,
        { name: "Acme", domain: "acme.example", roundId: "round-1" },
        bot,
      ),
    ).toMatchObject({ result: "in_accounts", inRound: true });
    expect(discoveryCandidate.rows[0]).toMatchObject({ roundId: "round-1", status: "sent" });

    await discoveryCandidate.create({
      data: {
        spaceId: SPACE,
        name: "Beta",
        domain: "beta.example",
        status: "excluded",
        roundId: null,
      },
    });
    await discoveryExclusion.create({
      data: { spaceId: SPACE, name: "Beta", domain: "beta.example" },
    });
    expect(
      await addCandidate(
        prisma,
        SPACE,
        { name: "Beta", domain: "beta.example", roundId: "round-1" },
        bot,
      ),
    ).toMatchObject({ result: "excluded", inRound: true });
    expect(discoveryCandidate.rows[1]).toMatchObject({ roundId: "round-1", status: "excluded" });
    expect(discoveryCandidate.rows).toHaveLength(2);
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

  it("copies domain, CNPJ, size (porte) and city/UF to the created account", async () => {
    const { prisma, id, targetAccount } = await candidate({
      domain: "acme.example",
      cnpj: CNPJ,
      profile: { size: "me" },
      location: { city: "São Paulo", state: "SP" },
    });
    const result = await sendCandidateToAccounts(prisma, SPACE, id, "user-1");
    expect(result.ok).toBe(true);
    expect(targetAccount.rows[0]).toMatchObject({
      domain: "acme.example",
      legalIdentifier: CNPJ,
      location: expect.objectContaining({ city: "São Paulo", state: "SP" }),
      registryData: expect.objectContaining({ size: "me" }),
    });
  });

  it("transfers all rich data (street, district, phone, rating, reviews, Simples, MEI, openedAt, signal) to the account", async () => {
    const { prisma, id, targetAccount, targetAccountSignal } = await candidate({
      name: "Empresa Exemplo LTDA",
      domain: "exemplo.com.br",
      cnpj: "11222333000181",
      segment: "Tecnologia",
      location: {
        street: "Avenida Paulista",
        number: "1000",
        complement: "Sala 50",
        district: "Bela Vista",
        city: "São Paulo",
        state: "SP",
        postalCode: "01310100",
      },
      profile: {
        phone: "11999998888",
        size: "epp",
        rating: 4.8,
        reviews: 42,
        openedAt: "2020-01-15",
        simples: true,
        mei: false,
        mapsUrl: "https://maps.example/acme",
        category: "Software",
        cnae: { code: "6201501", description: "Desenvolvimento de programas de computador" },
      },
      evidence: {
        typeId: "abertura-de-vagas",
        phrase: "Contratando SDR",
        source: "vagas",
      },
    });

    const result = await sendCandidateToAccounts(prisma, SPACE, id, "user-1");
    expect(result.ok).toBe(true);

    const account = targetAccount.rows[0];
    expect(account).toMatchObject({
      name: "Empresa Exemplo LTDA",
      domain: "exemplo.com.br",
      legalIdentifier: "11222333000181",
      segment: "Tecnologia",
      location: expect.objectContaining({
        street: "Avenida Paulista",
        number: "1000",
        complement: "Sala 50",
        district: "Bela Vista",
        city: "São Paulo",
        state: "SP",
        postalCode: "01310100",
      }),
      registryData: expect.objectContaining({
        phone: "11999998888",
        size: "epp",
        rating: 4.8,
        reviews: 42,
        openedAt: "2020-01-15",
        simples: true,
        mei: false,
        mapsUrl: "https://maps.example/acme",
        category: "Software",
        cnaeCode: "6201501",
        mainActivity: "Desenvolvimento de programas de computador",
        district: "Bela Vista",
        street: "Avenida Paulista",
      }),
    });

    expect(targetAccountSignal.rows[0]).toMatchObject({
      spaceId: SPACE,
      accountId: account?.id,
      typeId: "abertura-de-vagas",
      phrase: "Contratando SDR",
    });
  });

  it("reuses existing account with the same domain without creating a second account", async () => {
    const { prisma, id, targetAccount, discoveryCandidate } = await candidate({
      domain: "acme.example",
      cnpj: CNPJ,
      location: { city: "Recife", state: "PE" },
      profile: { size: "epp" },
    });
    const existing = await targetAccount.create({
      data: { spaceId: SPACE, name: "Acme Existente", domain: "acme.example" },
    });
    const result = await sendCandidateToAccounts(prisma, SPACE, id, "user-1");
    expect(result).toEqual({ ok: true, value: { accountId: existing.id } });
    expect(targetAccount.rows).toHaveLength(1);
    expect(targetAccount.rows[0]).toMatchObject({
      id: existing.id,
      legalIdentifier: CNPJ,
      location: expect.objectContaining({ city: "Recife", state: "PE" }),
      registryData: expect.objectContaining({ size: "epp" }),
    });
    expect(discoveryCandidate.rows[0]).toMatchObject({
      status: "sent",
      accountId: existing.id,
    });
  });

  it("reuses existing account with the same CNPJ without creating a second account", async () => {
    const { prisma, id, targetAccount, discoveryCandidate } = await candidate({
      domain: "acme.example",
      cnpj: CNPJ,
      profile: { size: "me" },
    });
    const existing = await targetAccount.create({
      data: { spaceId: SPACE, name: "Acme por CNPJ", legalIdentifier: CNPJ },
    });
    const result = await sendCandidateToAccounts(prisma, SPACE, id, "user-1");
    expect(result).toEqual({ ok: true, value: { accountId: existing.id } });
    expect(targetAccount.rows).toHaveLength(1);
    expect(targetAccount.rows[0]).toMatchObject({
      id: existing.id,
      domain: "acme.example",
      legalIdentifier: CNPJ,
      registryData: expect.objectContaining({ size: "me" }),
    });
    expect(discoveryCandidate.rows[0]).toMatchObject({
      status: "sent",
      accountId: existing.id,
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
  const key = { spaceId: SPACE, userId: "user-1", kind: "discovery_send" as const, version: "v1" };
  const at = (minutes: number) => new Date(Date.UTC(2026, 10, 6, 12, minutes));

  it("is kept as proof each time the person agrees, counting how many times", async () => {
    const { prisma, accepted } = setup();
    await recordLgpdAcceptance(prisma, { ...key, remember: false }, at(0));
    await recordLgpdAcceptance(prisma, { ...key, remember: false }, at(30));
    expect(accepted).toHaveLength(1);
    expect(accepted[0]).toMatchObject({ acceptCount: 2, remember: false, acceptedAt: at(30) });
  });

  it("covers the action it was given for, and only for a few minutes, unless the person asked not to be shown it again", async () => {
    const { prisma } = setup();
    expect(await isLgpdCovered(prisma, key, at(0))).toBe(false);
    await recordLgpdAcceptance(prisma, { ...key, remember: false }, at(0));
    expect(await isLgpdCovered(prisma, key, at(5))).toBe(true);
    expect(await isLgpdCovered(prisma, key, at(11))).toBe(false);
    expect(await hasRememberedLgpd(prisma, key)).toBe(false);
  });

  it("remembering skips the pop-up from then on, and a later plain agreement does not undo it", async () => {
    const { prisma } = setup();
    await recordLgpdAcceptance(prisma, { ...key, remember: true }, at(0));
    expect(await hasRememberedLgpd(prisma, key)).toBe(true);
    expect(await isLgpdCovered(prisma, key, at(600))).toBe(true);
    await recordLgpdAcceptance(prisma, { ...key, remember: false }, at(700));
    expect(await hasRememberedLgpd(prisma, key)).toBe(true);
  });

  it("does not carry over to another purpose, another person, another workspace or a new version", async () => {
    const { prisma } = setup();
    await recordLgpdAcceptance(prisma, { ...key, remember: true }, at(0));
    for (const other of [
      { ...key, kind: "committee_enrichment" as const },
      { ...key, userId: "user-2" },
      { ...key, spaceId: "other" },
      { ...key, version: "v2" },
    ]) {
      expect(await isLgpdCovered(prisma, other, at(1))).toBe(false);
      expect(await hasRememberedLgpd(prisma, other)).toBe(false);
    }
  });
});

describe("adding an address to a candidate", () => {
  it("fills only what the candidate lacks, so a typed part is never replaced", async () => {
    const ctx = setup();
    await addCandidate(
      ctx.prisma,
      SPACE,
      { name: "Acme", domain: "acme.example", location: { city: "Recife" } },
      bot,
    );
    const id = String(ctx.discoveryCandidate.rows[0]?.id);
    const row = await locateCandidate(ctx.prisma, SPACE, id, {
      city: "Olinda",
      state: "PE",
      street: "Rua A",
      postalCode: "53000000",
      country: "BR",
      source: "postal_code",
    });
    expect(row?.location).toMatchObject({
      city: "Recife",
      state: "PE",
      street: "Rua A",
      postalCode: "53000000",
    });
  });

  it("does nothing for a candidate of another workspace", async () => {
    const ctx = setup();
    await addCandidate(ctx.prisma, SPACE, { name: "Acme", domain: "acme.example" }, bot);
    const id = String(ctx.discoveryCandidate.rows[0]?.id);
    expect(await locateCandidate(ctx.prisma, "other", id, { city: "x" })).toBeNull();
  });
});

describe("a company found by a signal", () => {
  const evidence = {
    typeId: "abertura-de-vagas",
    phrase: "Analista de comércio exterior",
    source: "vagas",
    url: "https://jobs.example/1",
    publishedAt: "2026-11-05T12:00:00.000Z",
  };

  it("keeps the signal that brought it, as company data", async () => {
    const ctx = setup();
    const result = await addCandidate(
      ctx.prisma,
      SPACE,
      { name: "Acme", domain: "acme.example", evidence },
      bot,
    );
    expect(result).toMatchObject({ result: "added", candidate: { evidence } });
    expect(ctx.discoveryCandidate.rows[0]?.evidence).toEqual(evidence);
  });

  it("takes the signal to the account when the company is sent to Accounts", async () => {
    const ctx = setup();
    await addCandidate(ctx.prisma, SPACE, { name: "Acme", domain: "acme.example", evidence }, bot);
    const id = String(ctx.discoveryCandidate.rows[0]?.id);
    const sent = await sendCandidateToAccounts(ctx.prisma, SPACE, id, "user-1");
    expect(sent.ok).toBe(true);
    expect(ctx.targetAccountSignal.rows).toHaveLength(1);
    expect(ctx.targetAccountSignal.rows[0]).toMatchObject({
      accountId: ctx.targetAccount.rows[0]?.id,
      phrase: "Analista de comércio exterior",
      typeId: "abertura-de-vagas",
      evidenceUrl: "https://jobs.example/1",
      source: "vagas",
    });
  });

  it("sends a company with no signal without creating one", async () => {
    const ctx = setup();
    await addCandidate(ctx.prisma, SPACE, { name: "Acme", domain: "acme.example" }, bot);
    const id = String(ctx.discoveryCandidate.rows[0]?.id);
    await sendCandidateToAccounts(ctx.prisma, SPACE, id, "user-1");
    expect(ctx.targetAccountSignal.rows).toHaveLength(0);
  });

  it("adds the signal to an account the workspace already has, instead of proposing it again", async () => {
    const ctx = setup();
    await ctx.targetAccount.create({
      data: { spaceId: SPACE, name: "Acme", domain: "acme.example" },
    });
    const result = await addCandidate(
      ctx.prisma,
      SPACE,
      { name: "Acme", domain: "acme.example", evidence },
      bot,
    );
    expect(result).toEqual({ result: "in_accounts", candidate: null, signalAdded: true });
    expect(ctx.discoveryCandidate.rows).toHaveLength(0);
    expect(ctx.targetAccountSignal.rows).toHaveLength(1);
  });

  it("does not add the same signal to the account twice", async () => {
    const ctx = setup();
    await ctx.targetAccount.create({
      data: { spaceId: SPACE, name: "Acme", domain: "acme.example" },
    });
    const add = () =>
      addCandidate(ctx.prisma, SPACE, { name: "Acme", domain: "acme.example", evidence }, bot);
    await add();
    expect(await add()).toMatchObject({ result: "in_accounts", signalAdded: false });
    expect(ctx.targetAccountSignal.rows).toHaveLength(1);
  });

  it("does not say a signal was added for a company already in Accounts when it came with none", async () => {
    const ctx = setup();
    await ctx.targetAccount.create({
      data: { spaceId: SPACE, name: "Acme", domain: "acme.example" },
    });
    expect(
      await addCandidate(ctx.prisma, SPACE, { name: "Acme", domain: "acme.example" }, bot),
    ).toEqual({
      result: "in_accounts",
      candidate: null,
    });
  });

  it("deduplicates unconfirmed candidates lacking domain and CNPJ by exact name and normalizes city state suffix", async () => {
    const ctx = setup();
    const first = await addCandidate(
      ctx.prisma,
      SPACE,
      { name: "abler Vagas", location: { city: "Campinas - SP" } },
      bot,
    );
    expect(first).toMatchObject({ result: "added" });
    expect(ctx.discoveryCandidate.rows[0]?.location).toMatchObject({
      city: "Campinas",
      state: "SP",
    });
    const second = await addCandidate(ctx.prisma, SPACE, { name: "abler Vagas" }, bot);
    expect(second).toMatchObject({ result: "exists" });
    expect(ctx.discoveryCandidate.rows).toHaveLength(1);
  });
});
