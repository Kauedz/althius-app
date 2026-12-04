import type { Actor } from "@althius/contracts";
import { IsolationError } from "@althius/db";
import { createRouterClient, ORPCError } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

function createInMemoryPrisma(memberRoles: Record<string, string>) {
  let seq = 1;
  const icps: Array<Record<string, unknown>> = [];
  const personas: Array<Record<string, unknown>> = [];
  const policies: Array<Record<string, unknown>> = [];
  const signalDefs: Array<Record<string, unknown>> = [];
  const countCaches: Array<Record<string, unknown>> = [];

  const hydrate = (row: Record<string, unknown>) => ({
    ...row,
    personas: personas.filter((p) => p.icpId === row.id),
    cadencePolicy: policies.find((c) => c.icpId === row.id) ?? null,
  });

  const matchesWhere = (row: Record<string, unknown>, where: Record<string, unknown> = {}) => {
    if (where.spaceId !== undefined && row.spaceId !== where.spaceId) return false;
    if (where.id !== undefined) {
      if (typeof where.id === "string" && row.id !== where.id) return false;
      if (
        typeof where.id === "object" &&
        where.id !== null &&
        "not" in where.id &&
        row.id === (where.id as { not: string }).not
      ) {
        return false;
      }
    }
    if (where.status !== undefined) {
      if (typeof where.status === "string" && row.status !== where.status) return false;
      if (
        typeof where.status === "object" &&
        where.status !== null &&
        "not" in where.status &&
        row.status === (where.status as { not: string }).not
      ) {
        return false;
      }
    }
    if (where.isPrimary !== undefined && row.isPrimary !== where.isPrimary) return false;
    if (Array.isArray(where.OR)) {
      const ok = (where.OR as Array<Record<string, unknown>>).some((clause) =>
        matchesWhere(row, clause),
      );
      if (!ok) return false;
    }
    return true;
  };

  const prisma = {
    spaceMember: {
      findFirst: vi.fn(async ({ where }: { where: { spaceId: string; userId: string } }) => {
        const role = memberRoles[`${where.spaceId}:${where.userId}`];
        return role ? { role } : null;
      }),
    },
    targetAccountSignal: {
      findMany: vi.fn(async () => []),
    },
    icpProfile: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const hit = icps.find((row) => matchesWhere(row, where));
        return hit ? hydrate(hit) : null;
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        return icps.filter((row) => matchesWhere(row, where)).map(hydrate);
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const now = new Date("2026-12-03T12:00:00.000Z");
        const row: Record<string, unknown> = {
          id: `icp-${seq++}`,
          spaceId: data.spaceId,
          name: data.name,
          status: data.status ?? "draft",
          isPrimary: data.isPrimary ?? false,
          version: data.version ?? 1,
          firmographics: data.firmographics,
          createdAt: now,
          updatedAt: now,
        };
        icps.push(row);
        return hydrate(row);
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = icps.find((item) => item.id === where.id);
        if (!row) throw new Error("Not found");
        if (data.name !== undefined) row.name = data.name;
        if (data.status !== undefined) row.status = data.status;
        if (data.isPrimary !== undefined) row.isPrimary = data.isPrimary;
        if (data.version !== undefined) row.version = data.version;
        if (data.firmographics !== undefined) row.firmographics = data.firmographics;
        row.updatedAt = new Date("2026-12-03T12:01:00.000Z");
        return hydrate(row);
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        let count = 0;
        for (const row of icps) {
          if (matchesWhere(row, where)) {
            if (data.isPrimary !== undefined) row.isPrimary = data.isPrimary;
            if (data.status !== undefined) row.status = data.status;
            count++;
          }
        }
        return { count };
      },
    },
    icpPersona: {
      deleteMany: async () => ({ count: 0 }),
    },
    cadencePolicy: {},
    signalDefinition: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        return signalDefs.filter((row) => {
          if (where.spaceId !== undefined && row.spaceId !== where.spaceId) return false;
          if (where.icpId !== undefined && row.icpId !== where.icpId) return false;
          if (where.enabled !== undefined && row.enabled !== where.enabled) return false;
          return true;
        });
      },
      findFirst: async ({ where }: { where: { id: string; spaceId: string } }) => {
        return signalDefs.find((r) => r.id === where.id && r.spaceId === where.spaceId) ?? null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const now = new Date("2026-12-03T12:00:00.000Z");
        const row: Record<string, unknown> = {
          id: `sig-${seq++}`,
          ...data,
          createdAt: now,
          updatedAt: now,
        };
        signalDefs.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = signalDefs.find((r) => r.id === where.id);
        if (!row) throw new Error("Not found");
        Object.assign(row, data, { updatedAt: new Date("2026-12-03T12:02:00.000Z") });
        return row;
      },
    },
    discoveryCandidate: {
      findMany: vi.fn(async () => []),
    },
    discoveryExclusion: {
      findMany: vi.fn(async () => []),
    },
    targetAccount: {
      findMany: vi.fn(async () => []),
    },
    icpCountCache: {
      findFirst: async ({
        where,
      }: {
        where: { spaceId: string; criteriaHash: string; expiresAt: { gt: Date } };
      }) => {
        return (
          countCaches.find(
            (row) =>
              row.spaceId === where.spaceId &&
              row.criteriaHash === where.criteriaHash &&
              (row.expiresAt as Date).getTime() > where.expiresAt.gt.getTime(),
          ) ?? null
        );
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { spaceId_criteriaHash: { spaceId: string; criteriaHash: string } };
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      }) => {
        const existing = countCaches.find(
          (row) =>
            row.spaceId === where.spaceId_criteriaHash.spaceId &&
            row.criteriaHash === where.spaceId_criteriaHash.criteriaHash,
        );
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const inserted = { id: `cache-${seq++}`, ...create };
        countCaches.push(inserted);
        return inserted;
      },
    },
    $queryRaw: vi.fn(async (query: unknown) => {
      const sqlText =
        typeof query === "object" && query !== null && "strings" in query
          ? ((query as { strings: readonly string[] }).strings ?? []).join(" ")
          : Array.isArray(query)
            ? query.join(" ")
            : String(query);
      if (sqlText.includes("set_config") || sqlText.includes("FOR UPDATE")) return [];
      if (sqlText.includes("AS ready")) {
        return [{ ready: true }];
      }
      if (sqlText.includes('SELECT DISTINCT "state" FROM "cnpj_map_cnae_counts"')) {
        return [{ state: "SP" }];
      }
      if (sqlText.includes('FROM "cnpj_map_')) {
        return [{ state: "SP", count: 400n }];
      }
      if (sqlText.includes("COUNT(*)::bigint AS total")) {
        return [{ total: 120n }];
      }
      if (sqlText.includes("WITH page AS MATERIALIZED")) {
        return [
          {
            cnpj: "33333333000101",
            root: "33333333",
            headOffice: true,
            tradeName: "Transportadora Alfa",
            openedAt: "2022-05-01",
            mainCnae: "4930202",
            state: "SP",
            cityCode: "3550308",
            street: "Av Brasil",
            number: "10",
            district: "Centro",
            postalCode: "01001000",
            phone: "11999990000",
            emailDomain: "alfa.com.br",
            cityName: "São Paulo",
            legalName: "TRANSPORTADORA ALFA LTDA",
            size: "03",
            capital: 250_000,
            simples: false,
            mei: false,
            latitude: null,
            longitude: null,
            geoPrecision: "none",
            website: null,
            instagram: null,
            linkedin: null,
            facebook: null,
            debtTotal: null,
            debtFgts: null,
            debtPrevidenciaria: null,
            debtNaoPrevidenciaria: null,
          },
        ];
      }
      return [];
    }),
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma),
  };

  return prisma;
}

function clientFor(prisma: Record<string, unknown>, actor: Actor) {
  return createRouterClient(
    createRouter({
      prisma,
      env: {},
      accountEvents: { notify: vi.fn(async () => {}), follow: vi.fn() },
    } as unknown as RouterDeps),
    { context: { actor } },
  );
}

const editorSpace1: Actor = {
  spaceId: "space-1",
  userId: "user-editor",
  email: "editor@althius.test",
  isDeploymentOwner: false,
};

const viewerSpace1: Actor = {
  spaceId: "space-1",
  userId: "user-viewer",
  email: "viewer@althius.test",
  isDeploymentOwner: false,
};

const editorSpace2: Actor = {
  spaceId: "space-2",
  userId: "user-space2",
  email: "other@althius.test",
  isDeploymentOwner: false,
};

describe("ICP & SignalDefinition oRPC routes", () => {
  it("allows Leitor (viewer) to read, but blocks Leitor from writing ICP or signal definitions", async () => {
    const prisma = createInMemoryPrisma({
      "space-1:user-editor": "member",
      "space-1:user-viewer": "viewer",
    });
    const editor = clientFor(prisma, editorSpace1);
    const viewer = clientFor(prisma, viewerSpace1);

    const created = await editor.icp.upsert({
      name: "ICP Principal",
      firmographics: { industry: "Logística", state: "SP", country: "BR" },
    });
    await editor.signals.definitions.upsert({
      icpId: created.id,
      kind: "hiring",
      weight: 80,
      windowDays: 30,
      topN: 200,
      enabled: true,
      params: {},
    });

    // Leitor can read ICP and signal definitions.
    expect((await viewer.icp.get({ id: created.id }))?.id).toBe(created.id);
    expect(await viewer.icp.list({})).toHaveLength(1);
    expect(await viewer.signals.definitions.list({})).toHaveLength(1);

    // Leitor cannot write ICP, activate ICP, or upsert signal definitions.
    await expect(
      viewer.icp.upsert({
        id: created.id,
        name: "Edição proibida",
        firmographics: { industry: "Logística", country: "BR" },
      }),
    ).rejects.toSatisfy((err: unknown) => err instanceof ORPCError && err.code === "FORBIDDEN");

    await expect(viewer.icp.activate({ id: created.id })).rejects.toSatisfy(
      (err: unknown) => err instanceof ORPCError && err.code === "FORBIDDEN",
    );

    await expect(
      viewer.signals.definitions.upsert({
        kind: "news",
        weight: 50,
        windowDays: 30,
        topN: 200,
        enabled: true,
        params: {},
      }),
    ).rejects.toSatisfy((err: unknown) => err instanceof ORPCError && err.code === "FORBIDDEN");
  });

  it("allows incomplete draft upsert, rejects activate with BAD_REQUEST until firmographics convert, and keeps signals.list working", async () => {
    const prisma = createInMemoryPrisma({
      "space-1:user-editor": "member",
    });
    const editor = clientFor(prisma, editorSpace1);

    const draft = await editor.icp.upsert({
      name: "Rascunho",
      firmographics: { state: "SP", country: "BR" },
    });
    expect(draft.status).toBe("draft");
    expect(draft.version).toBe(1);

    await expect(editor.icp.activate({ id: draft.id })).rejects.toSatisfy(
      (err: unknown) => err instanceof ORPCError && err.code === "BAD_REQUEST",
    );

    const updated = await editor.icp.upsert({
      id: draft.id,
      name: "ICP Pronto",
      firmographics: { industry: "Varejo", state: "SP", country: "BR" },
    });
    expect(updated.version).toBe(2);

    const active = await editor.icp.activate({ id: updated.id });
    expect(active.status).toBe("active");
    expect(active.isPrimary).toBe(true);

    // Existing signals.list route remains intact alongside signals.definitions.list.
    expect(await editor.signals.list({ accountId: "acc-1" })).toEqual([]);
    expect(await editor.signals.definitions.list({})).toEqual([]);
  });

  it("isolates ICPs and signal definitions between spaces", async () => {
    const prisma = createInMemoryPrisma({
      "space-1:user-editor": "owner",
      "space-2:user-space2": "owner",
    });
    const s1 = clientFor(prisma, editorSpace1);
    const s2 = clientFor(prisma, editorSpace2);

    const icp1 = await s1.icp.upsert({
      name: "ICP Space 1",
      firmographics: { industry: "Energia", country: "BR" },
    });
    await s1.signals.definitions.upsert({
      icpId: icp1.id,
      kind: "bndes",
      weight: 90,
      windowDays: 45,
      topN: 100,
      enabled: true,
      params: {},
    });

    expect(await s2.icp.get({ id: icp1.id })).toBeNull();
    expect(await s2.icp.list({})).toEqual([]);
    expect(await s2.signals.definitions.list({})).toEqual([]);

    await expect(
      s2.icp.upsert({
        id: icp1.id,
        name: "Cross-space edit",
        firmographics: { industry: "Energia", country: "BR" },
      }),
    ).rejects.toBeInstanceOf(IsolationError);

    await expect(s2.icp.activate({ id: icp1.id })).rejects.toBeInstanceOf(IsolationError);

    await expect(
      s2.signals.definitions.upsert({
        icpId: icp1.id,
        kind: "pncp",
        weight: 70,
        windowDays: 30,
        topN: 200,
        enabled: true,
        params: {},
      }),
    ).rejects.toBeInstanceOf(IsolationError);
  });

  it("allows Leitor (viewer) to call icp.preview on saved or draft firmographics, caches hits, and isolates cross-space ids", async () => {
    const prisma = createInMemoryPrisma({
      "space-1:user-editor": "member",
      "space-1:user-viewer": "viewer",
      "space-2:user-space2": "owner",
    });
    const editor = clientFor(prisma, editorSpace1);
    const viewer = clientFor(prisma, viewerSpace1);
    const otherSpace = clientFor(prisma, editorSpace2);

    const saved = await editor.icp.upsert({
      name: "ICP Transporte SP",
      firmographics: { state: "SP", cnaes: ["4930202"], cnaeScope: "primary", country: "BR" },
    });

    // Leitor can preview saved ICP (no Editor role required).
    const first = await viewer.icp.preview({ id: saved.id });
    expect(first.tam).toBe(400);
    expect(first.icp).toBe(120);
    expect(first.excluded).toBe(280);
    expect(first.cached).toBe(false);
    expect(first.sample).toHaveLength(1);
    expect(first.sample[0]?.name).toBe("Transportadora Alfa");

    // Second preview with identical saved profile hits cache.
    const second = await viewer.icp.preview({ id: saved.id });
    expect(second.cached).toBe(true);
    expect(second.tam).toBe(400);
    expect(second.icp).toBe(120);

    // Leitor can also preview unsaved draft firmographics directly.
    const draftPreview = await viewer.icp.preview({
      firmographics: { state: "SP", cnaes: ["4930202"], sizes: ["epp"], country: "BR" },
    });
    expect(draftPreview.cached).toBe(false);
    expect(draftPreview.icp).toBe(120);

    // Incomplete draft firmographics fail preview with BAD_REQUEST.
    await expect(
      viewer.icp.preview({
        firmographics: { state: "SP", country: "BR" },
      }),
    ).rejects.toSatisfy((err: unknown) => err instanceof ORPCError && err.code === "BAD_REQUEST");

    // Cross-space id is isolated.
    await expect(otherSpace.icp.preview({ id: saved.id })).rejects.toBeInstanceOf(IsolationError);
  });
});
