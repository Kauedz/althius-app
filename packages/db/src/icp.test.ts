import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CADENCE_RULES_PATH,
  DEFAULT_CADENCE_RULES_PT,
  emptyIcpGrifo,
  ICP_GRIFO_PATH,
  writeCadenceRules,
  writeIcpGrifo,
} from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  activateIcpProfile,
  backfillIcpFromMemory,
  getIcpProfile,
  IcpValidationError,
  listIcpProfiles,
  listSignalDefinitions,
  upsertIcpProfile,
  upsertSignalDefinition,
} from "./icp.js";
import { IsolationError } from "./scope.js";

type StoredPersona = {
  id: string;
  icpId: string;
  name: string;
  role: string;
  titles: string[];
  forbiddenWords: string[];
  seniority: string[];
  departments: string[];
  maxPerAccount: number;
};

type StoredCadencePolicy = {
  id: string;
  icpId: string;
  maxSteps: number;
  minDaysBetween: number;
  businessDaysOnly: boolean;
  slots: string[];
  stopOnReply: boolean;
  maxCharsByChannel: unknown;
  noEmDash: boolean;
  noLinkFirstTouch: boolean;
  maxPeoplePerAccount: number;
  customRules: unknown;
};

type StoredIcp = {
  id: string;
  spaceId: string;
  name: string;
  status: string;
  isPrimary: boolean;
  version: number;
  firmographics: unknown;
  createdAt: Date;
  updatedAt: Date;
};

type StoredSignalDef = {
  id: string;
  spaceId: string;
  icpId: string | null;
  kind: string;
  params: unknown;
  weight: number;
  windowDays: number;
  topN: number;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type StoredMemoryDoc = {
  id: string;
  spaceId: string;
  scope: string;
  path: string;
  content: string;
  updatedAt: Date;
};

function createFakeIcpDb(initialDocs: StoredMemoryDoc[] = []) {
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;
  const icps: StoredIcp[] = [];
  const personas: StoredPersona[] = [];
  const policies: StoredCadencePolicy[] = [];
  const signalDefs: StoredSignalDef[] = [];
  const memoryDocs: StoredMemoryDoc[] = initialDocs.map((d) => ({ ...d }));

  const hydrate = (row: StoredIcp) => ({
    ...row,
    personas: personas.filter((p) => p.icpId === row.id),
    cadencePolicy: policies.find((c) => c.icpId === row.id) ?? null,
  });

  const matchesIcpWhere = (row: StoredIcp, where: Record<string, unknown> = {}) => {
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
      const orHit = (where.OR as Array<Record<string, unknown>>).some((clause) =>
        matchesIcpWhere(row, clause),
      );
      if (!orHit) return false;
    }
    return true;
  };

  const sortIcps = (rows: StoredIcp[]) =>
    [...rows].sort((a, b) => {
      if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
      return b.updatedAt.getTime() - a.updatedAt.getTime();
    });

  const db = {
    icpProfile: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const hit = sortIcps(icps.filter((row) => matchesIcpWhere(row, where)))[0];
        return hit ? hydrate(hit) : null;
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        return sortIcps(icps.filter((row) => matchesIcpWhere(row, where))).map(hydrate);
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const now = new Date(Date.UTC(2026, 11, 3, 10, 0, seq));
        const row: StoredIcp = {
          id: nextId("icp"),
          spaceId: data.spaceId as string,
          name: data.name as string,
          status: (data.status as string) ?? "draft",
          isPrimary: (data.isPrimary as boolean) ?? false,
          version: (data.version as number) ?? 1,
          firmographics: data.firmographics,
          createdAt: now,
          updatedAt: now,
        };
        icps.push(row);
        const nestedPersonas = (
          data.personas as { create?: Array<Record<string, unknown>> } | undefined
        )?.create;
        if (nestedPersonas) {
          for (const p of nestedPersonas) {
            personas.push({
              id: nextId("persona"),
              icpId: row.id,
              name: p.name as string,
              role: p.role as string,
              titles: (p.titles as string[]) ?? [],
              forbiddenWords: (p.forbiddenWords as string[]) ?? [],
              seniority: (p.seniority as string[]) ?? [],
              departments: (p.departments as string[]) ?? [],
              maxPerAccount: (p.maxPerAccount as number) ?? 1,
            });
          }
        }
        const nestedPolicy = (
          data.cadencePolicy as { create?: Record<string, unknown> } | undefined
        )?.create;
        if (nestedPolicy) {
          policies.push({
            id: nextId("policy"),
            icpId: row.id,
            maxSteps: nestedPolicy.maxSteps as number,
            minDaysBetween: nestedPolicy.minDaysBetween as number,
            businessDaysOnly: nestedPolicy.businessDaysOnly as boolean,
            slots: nestedPolicy.slots as string[],
            stopOnReply: nestedPolicy.stopOnReply as boolean,
            maxCharsByChannel: nestedPolicy.maxCharsByChannel,
            noEmDash: nestedPolicy.noEmDash as boolean,
            noLinkFirstTouch: nestedPolicy.noLinkFirstTouch as boolean,
            maxPeoplePerAccount: nestedPolicy.maxPeoplePerAccount as number,
            customRules: nestedPolicy.customRules,
          });
        }
        return hydrate(row);
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = icps.find((item) => item.id === where.id);
        if (!row) throw new Error("Not found");
        if (data.name !== undefined) row.name = data.name as string;
        if (data.status !== undefined) row.status = data.status as string;
        if (data.isPrimary !== undefined) row.isPrimary = data.isPrimary as boolean;
        if (data.version !== undefined) row.version = data.version as number;
        if (data.firmographics !== undefined) row.firmographics = data.firmographics;
        row.updatedAt = new Date(Date.UTC(2026, 11, 3, 10, 0, ++seq));

        const nestedPersonas = (
          data.personas as { create?: Array<Record<string, unknown>> } | undefined
        )?.create;
        if (nestedPersonas) {
          for (const p of nestedPersonas) {
            personas.push({
              id: nextId("persona"),
              icpId: row.id,
              name: p.name as string,
              role: p.role as string,
              titles: (p.titles as string[]) ?? [],
              forbiddenWords: (p.forbiddenWords as string[]) ?? [],
              seniority: (p.seniority as string[]) ?? [],
              departments: (p.departments as string[]) ?? [],
              maxPerAccount: (p.maxPerAccount as number) ?? 1,
            });
          }
        }

        const nestedPolicy = (
          data.cadencePolicy as
            | { upsert?: { create: Record<string, unknown>; update: Record<string, unknown> } }
            | undefined
        )?.upsert;
        if (nestedPolicy) {
          const existingPolicy = policies.find((c) => c.icpId === row.id);
          const payload = existingPolicy ? nestedPolicy.update : nestedPolicy.create;
          if (existingPolicy) {
            Object.assign(existingPolicy, payload);
          } else {
            policies.push({
              id: nextId("policy"),
              icpId: row.id,
              maxSteps: payload.maxSteps as number,
              minDaysBetween: payload.minDaysBetween as number,
              businessDaysOnly: payload.businessDaysOnly as boolean,
              slots: payload.slots as string[],
              stopOnReply: payload.stopOnReply as boolean,
              maxCharsByChannel: payload.maxCharsByChannel,
              noEmDash: payload.noEmDash as boolean,
              noLinkFirstTouch: payload.noLinkFirstTouch as boolean,
              maxPeoplePerAccount: payload.maxPeoplePerAccount as number,
              customRules: payload.customRules,
            });
          }
        }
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
          if (matchesIcpWhere(row, where)) {
            if (data.isPrimary !== undefined) row.isPrimary = data.isPrimary as boolean;
            if (data.status !== undefined) row.status = data.status as string;
            count++;
          }
        }
        return { count };
      },
    },
    icpPersona: {
      deleteMany: async ({ where }: { where: { icpId: string } }) => {
        let count = 0;
        for (let i = personas.length - 1; i >= 0; i--) {
          if (personas[i]?.icpId === where.icpId) {
            personas.splice(i, 1);
            count++;
          }
        }
        return { count };
      },
    },
    cadencePolicy: {},
    signalDefinition: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        return signalDefs
          .filter((row) => {
            if (where.spaceId !== undefined && row.spaceId !== where.spaceId) return false;
            if (where.icpId !== undefined && row.icpId !== where.icpId) return false;
            if (where.enabled !== undefined && row.enabled !== where.enabled) return false;
            return true;
          })
          .sort((a, b) => b.weight - a.weight);
      },
      findFirst: async ({ where }: { where: { id: string; spaceId: string } }) => {
        return (
          signalDefs.find((row) => row.id === where.id && row.spaceId === where.spaceId) ?? null
        );
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const now = new Date(Date.UTC(2026, 11, 3, 10, 0, ++seq));
        const row: StoredSignalDef = {
          id: nextId("sig"),
          spaceId: data.spaceId as string,
          icpId: (data.icpId as string | null) ?? null,
          kind: data.kind as string,
          params: data.params,
          weight: data.weight as number,
          windowDays: data.windowDays as number,
          topN: data.topN as number,
          enabled: data.enabled as boolean,
          createdAt: now,
          updatedAt: now,
        };
        signalDefs.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = signalDefs.find((item) => item.id === where.id);
        if (!row) throw new Error("Not found");
        Object.assign(row, data, { updatedAt: new Date(Date.UTC(2026, 11, 3, 10, 0, ++seq)) });
        return row;
      },
    },
    memoryDocument: {
      findMany: async ({
        where,
      }: {
        where: { spaceId: string; scope: string; path: { in: string[] } };
      }) => {
        return memoryDocs
          .filter(
            (doc) =>
              doc.spaceId === where.spaceId &&
              doc.scope === where.scope &&
              where.path.in.includes(doc.path),
          )
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
      },
    },
    $queryRaw: vi.fn(async () => []),
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };

  return { db: db as never, icps, memoryDocs, queryRaw: db.$queryRaw };
}

describe("ICP data access & idempotent backfill", () => {
  it("backfills a DRAFT ICP from Grifo + cadence markdown without modifying docs, and running twice leaves 1 ICP", async () => {
    const grifo = emptyIcpGrifo();
    grifo.organizacaoAlvo.segmentoIndustria = "Clínicas Odontológicas";
    grifo.organizacaoAlvo.regiaoAtuacao = "PR";
    grifo.organizacaoAlvo.numeroColaboradores = "20-100";
    grifo.personas.champion.cargoFuncao = "Gerente Administrativo";
    grifo.personas.decision_maker.cargoFuncao = "Sócio Diretor";
    grifo.personas.influencer.cargoFuncao = "Coordenador de Marketing";

    const icpMarkdown = writeIcpGrifo(grifo);
    const cadenceMarkdown = writeCadenceRules(DEFAULT_CADENCE_RULES_PT, "pt");

    const { db, icps, memoryDocs } = createFakeIcpDb([
      {
        id: "doc-1",
        spaceId: "space-a",
        scope: "user",
        path: ICP_GRIFO_PATH,
        content: icpMarkdown,
        updatedAt: new Date("2026-12-01T10:00:00.000Z"),
      },
      {
        id: "doc-2",
        spaceId: "space-a",
        scope: "user",
        path: CADENCE_RULES_PATH,
        content: cadenceMarkdown,
        updatedAt: new Date("2026-12-01T10:00:00.000Z"),
      },
    ]);

    const first = await backfillIcpFromMemory(db, "space-a");
    expect(first.created).toBe(true);
    expect(first.profile?.status).toBe("draft");
    expect(first.profile?.isPrimary).toBe(false);
    expect(first.profile?.version).toBe(1);
    expect(first.profile?.firmographics.industry).toBe("Clínicas Odontológicas");
    expect(first.profile?.firmographics.state).toBe("PR");
    expect(first.profile?.personas.map((p) => p.role)).toEqual([
      "campeao",
      "decisor",
      "influenciador",
    ]);
    expect(first.profile?.cadencePolicy?.maxSteps).toBe(7);
    expect(first.profile?.cadencePolicy?.noEmDash).toBe(true);

    // Second run is strictly idempotent: leaves exactly 1 ICP.
    const second = await backfillIcpFromMemory(db, "space-a");
    expect(second.created).toBe(false);
    expect(second.profile?.id).toBe(first.profile?.id);
    expect(icps).toHaveLength(1);

    // Original markdown documents were never modified or deleted.
    expect(memoryDocs).toHaveLength(2);
    expect(memoryDocs[0]?.content).toBe(icpMarkdown);
    expect(memoryDocs[1]?.content).toBe(cadenceMarkdown);
  });

  it("bumps version+1 on upsert while keeping an immutable revision snapshot", async () => {
    const { db } = createFakeIcpDb();
    const created = await upsertIcpProfile(db, "space-a", {
      name: "ICP v1",
      firmographics: { state: "SP", country: "BR" },
      personas: [
        {
          name: "Diretor",
          role: "decisor",
          titles: ["Diretor Comercial"],
          forbiddenWords: [],
          seniority: [],
          departments: [],
          maxPerAccount: 1,
        },
      ],
    });
    expect(created.version).toBe(1);

    const updated = await upsertIcpProfile(db, "space-a", {
      id: created.id,
      name: "ICP v2",
      firmographics: { industry: "SaaS B2B", state: "SP", country: "BR" },
      personas: [
        {
          name: "VP de Vendas",
          role: "decisor",
          titles: ["VP de Vendas"],
          forbiddenWords: [],
          seniority: [],
          departments: [],
          maxPerAccount: 1,
        },
      ],
    });
    expect(updated.id).toBe(created.id);
    expect(updated.version).toBe(2);
    expect(updated.name).toBe("ICP v2");

    const liveList = await listIcpProfiles(db, "space-a");
    expect(liveList).toHaveLength(1);
    expect(liveList[0]?.version).toBe(2);

    const withRevisions = await listIcpProfiles(db, "space-a", { includeRevisions: true });
    expect(withRevisions).toHaveLength(2);
    const revision = withRevisions.find((row) => row.status === "revision");
    expect(revision?.version).toBe(1);
    expect(revision?.name).toBe("ICP v1");
    expect(revision?.isPrimary).toBe(false);
  });

  it("rejects activation of incomplete firmographics and enforces exactly one active/primary ICP per space", async () => {
    const { db, queryRaw } = createFakeIcpDb();
    const incomplete = await upsertIcpProfile(db, "space-a", {
      name: "Rascunho incompleto",
      firmographics: { state: "RJ", country: "BR" },
    });
    await expect(activateIcpProfile(db, "space-a", incomplete.id)).rejects.toBeInstanceOf(
      IcpValidationError,
    );

    const icp1 = await upsertIcpProfile(db, "space-a", {
      name: "ICP Indústria",
      firmographics: { industry: "Indústria", state: "SP", country: "BR" },
    });
    const icp2 = await upsertIcpProfile(db, "space-a", {
      name: "ICP Agro",
      firmographics: { industry: "Agronegócio", state: "MT", country: "BR" },
    });

    const act1 = await activateIcpProfile(db, "space-a", icp1.id);
    expect(act1.status).toBe("active");
    expect(act1.isPrimary).toBe(true);

    const act2 = await activateIcpProfile(db, "space-a", icp2.id);
    expect(act2.status).toBe("active");
    expect(act2.isPrimary).toBe(true);

    expect(queryRaw).toHaveBeenCalledTimes(3);
    const [strings, lockedSpaceId] = queryRaw.mock.calls[0] as unknown as [
      TemplateStringsArray,
      string,
    ];
    expect(strings.join("?")).toContain("FOR UPDATE");
    expect(lockedSpaceId).toBe("space-a");

    const all = await listIcpProfiles(db, "space-a");
    const primaries = all.filter((p) => p.isPrimary);
    const actives = all.filter((p) => p.status === "active");
    expect(primaries).toHaveLength(1);
    expect(actives).toHaveLength(1);
    expect(primaries[0]?.id).toBe(icp2.id);

    const migrationSql = readFileSync(
      resolve(__dirname, "../prisma/migrations/20270117000000_funnel_v2_icp/migration.sql"),
      "utf8",
    );
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "icp_profiles_one_primary_per_space"',
    );
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "icp_profiles_one_active_per_space"',
    );
  });

  it("enforces strict isolation between spaces for ICPs and signal definitions", async () => {
    const { db } = createFakeIcpDb();
    const icpA = await upsertIcpProfile(db, "space-a", {
      name: "ICP A",
      firmographics: { industry: "Saúde", country: "BR" },
    });
    const sigA = await upsertSignalDefinition(db, "space-a", {
      icpId: icpA.id,
      kind: "hiring",
      params: { keyword: "vendas" },
      weight: 80,
      windowDays: 30,
      topN: 200,
      enabled: true,
    });

    // space-b cannot read or mutate space-a's ICP or signal definition.
    expect(await getIcpProfile(db, "space-b", { id: icpA.id })).toBeNull();
    expect(await listIcpProfiles(db, "space-b")).toEqual([]);
    expect(await listSignalDefinitions(db, "space-b")).toEqual([]);

    await expect(
      upsertIcpProfile(db, "space-b", {
        id: icpA.id,
        name: "Hijack",
        firmographics: { industry: "Saúde", country: "BR" },
      }),
    ).rejects.toBeInstanceOf(IsolationError);

    await expect(activateIcpProfile(db, "space-b", icpA.id)).rejects.toBeInstanceOf(IsolationError);

    await expect(
      upsertSignalDefinition(db, "space-b", {
        id: sigA.id,
        kind: "news",
        params: {},
        weight: 50,
        windowDays: 30,
        topN: 200,
        enabled: true,
      }),
    ).rejects.toBeInstanceOf(IsolationError);

    await expect(
      upsertSignalDefinition(db, "space-b", {
        icpId: icpA.id,
        kind: "pncp",
        params: {},
        weight: 60,
        windowDays: 30,
        topN: 200,
        enabled: true,
      }),
    ).rejects.toBeInstanceOf(IsolationError);
  });
});
