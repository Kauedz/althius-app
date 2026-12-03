import type {
  CadencePolicy,
  IcpPersona,
  IcpProfile,
  ListIcpsInput,
  ListSignalDefinitionsInput,
  SignalDefinition,
  UpsertIcpInput,
  UpsertSignalDefinitionInput,
} from "@althius/contracts";
import {
  CADENCE_RULES_PATH,
  CadencePolicySchema,
  cadenceRulesToPolicy,
  grifoToIcpDraft,
  ICP_GRIFO_PATH,
  IcpFirmographicsSchema,
  IcpPersonaSchema,
  IcpProfileStatusSchema,
  parseCadenceRules,
  parseIcpGrifo,
  SignalDefinitionKindSchema,
  safeToDiscoveryCriteria,
  UpsertIcpInputSchema,
  UpsertSignalDefinitionInputSchema,
} from "@althius/contracts";
import type { PrismaClient } from "./client.js";
import type { Prisma } from "./generated/prisma/client.js";
import { IsolationError } from "./scope.js";

/** Domain validation failure raised when an ICP operation violates business invariants (e.g. incomplete firmographics on activate). */
export class IcpValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IcpValidationError";
  }
}

type IcpTx = Pick<
  PrismaClient,
  "icpProfile" | "icpPersona" | "cadencePolicy" | "signalDefinition" | "memoryDocument"
> &
  Partial<Pick<PrismaClient, "$queryRaw">>;

type IcpDb = IcpTx & Partial<Pick<PrismaClient, "$transaction">>;

type IcpProfileRow = {
  id: string;
  spaceId: string;
  name: string;
  status: string;
  isPrimary: boolean;
  version: number;
  firmographics: unknown;
  createdAt: Date;
  updatedAt: Date;
  personas: Array<{
    id: string;
    icpId: string;
    name: string;
    role: string;
    titles: string[];
    forbiddenWords: string[];
    seniority: string[];
    departments: string[];
    maxPerAccount: number;
  }>;
  cadencePolicy: {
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
  } | null;
};

type SignalDefinitionRow = {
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

const ICP_INCLUDE = {
  personas: true,
  cadencePolicy: true,
} as const;

async function withTx<T>(prisma: IcpDb, fn: (tx: IcpTx) => Promise<T>): Promise<T> {
  if (typeof prisma.$transaction === "function") {
    return prisma.$transaction((tx) => fn(tx as unknown as IcpTx));
  }
  return fn(prisma);
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function toIcpPersonaDto(row: IcpProfileRow["personas"][number]): IcpPersona {
  return IcpPersonaSchema.parse({
    id: row.id,
    icpId: row.icpId,
    name: row.name,
    role: row.role,
    titles: row.titles,
    forbiddenWords: row.forbiddenWords,
    seniority: row.seniority,
    departments: row.departments,
    maxPerAccount: row.maxPerAccount,
  });
}

function toCadencePolicyDto(row: NonNullable<IcpProfileRow["cadencePolicy"]>): CadencePolicy {
  return CadencePolicySchema.parse({
    id: row.id,
    icpId: row.icpId,
    maxSteps: row.maxSteps,
    minDaysBetween: row.minDaysBetween,
    businessDaysOnly: row.businessDaysOnly,
    slots: row.slots,
    stopOnReply: row.stopOnReply,
    maxCharsByChannel: asRecord(row.maxCharsByChannel),
    noEmDash: row.noEmDash,
    noLinkFirstTouch: row.noLinkFirstTouch,
    maxPeoplePerAccount: row.maxPeoplePerAccount,
    customRules: asRecord(row.customRules),
  });
}

function toIcpProfileDto(row: IcpProfileRow): IcpProfile {
  const statusParsed = IcpProfileStatusSchema.safeParse(row.status);
  const firmographicsParsed = IcpFirmographicsSchema.safeParse(row.firmographics);
  return {
    id: row.id,
    spaceId: row.spaceId,
    name: row.name,
    status: statusParsed.success ? statusParsed.data : "draft",
    isPrimary: row.isPrimary,
    version: row.version,
    firmographics: firmographicsParsed.success ? firmographicsParsed.data : { country: "BR" },
    personas: row.personas.map(toIcpPersonaDto),
    cadencePolicy: row.cadencePolicy ? toCadencePolicyDto(row.cadencePolicy) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toSignalDefinitionDto(row: SignalDefinitionRow): SignalDefinition {
  const kindParsed = SignalDefinitionKindSchema.safeParse(row.kind);
  return {
    id: row.id,
    spaceId: row.spaceId,
    icpId: row.icpId,
    kind: kindParsed.success ? kindParsed.data : "custom",
    params: asRecord(row.params),
    weight: row.weight,
    windowDays: row.windowDays,
    topN: row.topN,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Reads a single ICP profile by id (scoped to `spaceId`) or the space's primary/latest ICP when id is omitted. */
export async function getIcpProfile(
  prisma: IcpDb,
  spaceId: string,
  input?: { id?: string },
): Promise<IcpProfile | null> {
  const row = input?.id
    ? await prisma.icpProfile.findFirst({
        where: { id: input.id, spaceId },
        include: ICP_INCLUDE,
      })
    : await prisma.icpProfile.findFirst({
        where: { spaceId, status: { not: "revision" } },
        orderBy: [{ isPrimary: "desc" }, { updatedAt: "desc" }],
        include: ICP_INCLUDE,
      });
  return row ? toIcpProfileDto(row as unknown as IcpProfileRow) : null;
}

/** Lists ICP profiles belonging to `spaceId` (excluding historical revisions by default). */
export async function listIcpProfiles(
  prisma: IcpDb,
  spaceId: string,
  input?: ListIcpsInput,
): Promise<IcpProfile[]> {
  const rows = await prisma.icpProfile.findMany({
    where: {
      spaceId,
      ...(input?.includeRevisions ? {} : { status: { not: "revision" } }),
    },
    orderBy: [{ isPrimary: "desc" }, { updatedAt: "desc" }],
    include: ICP_INCLUDE,
  });
  return rows.map((row) => toIcpProfileDto(row as unknown as IcpProfileRow));
}

/**
 * Creates a draft ICP profile (version 1) or updates an existing ICP profile in `spaceId`,
 * archiving the previous state as a `revision` snapshot and bumping `version + 1`.
 */
export async function upsertIcpProfile(
  prisma: IcpDb,
  spaceId: string,
  rawInput: UpsertIcpInput,
): Promise<IcpProfile> {
  const input = UpsertIcpInputSchema.parse(rawInput);

  if (!input.id) {
    const created = await prisma.icpProfile.create({
      data: {
        spaceId,
        name: input.name,
        status: "draft",
        isPrimary: false,
        version: 1,
        firmographics: input.firmographics as Prisma.InputJsonValue,
        ...(input.personas?.length
          ? {
              personas: {
                create: input.personas.map((persona) => ({
                  name: persona.name,
                  role: persona.role,
                  titles: persona.titles,
                  forbiddenWords: persona.forbiddenWords,
                  seniority: persona.seniority,
                  departments: persona.departments,
                  maxPerAccount: persona.maxPerAccount,
                })),
              },
            }
          : {}),
        ...(input.cadencePolicy
          ? {
              cadencePolicy: {
                create: {
                  maxSteps: input.cadencePolicy.maxSteps,
                  minDaysBetween: input.cadencePolicy.minDaysBetween,
                  businessDaysOnly: input.cadencePolicy.businessDaysOnly,
                  slots: input.cadencePolicy.slots,
                  stopOnReply: input.cadencePolicy.stopOnReply,
                  maxCharsByChannel: input.cadencePolicy.maxCharsByChannel as Prisma.InputJsonValue,
                  noEmDash: input.cadencePolicy.noEmDash,
                  noLinkFirstTouch: input.cadencePolicy.noLinkFirstTouch,
                  maxPeoplePerAccount: input.cadencePolicy.maxPeoplePerAccount,
                  customRules: input.cadencePolicy.customRules as Prisma.InputJsonValue,
                },
              },
            }
          : {}),
      },
      include: ICP_INCLUDE,
    });
    return toIcpProfileDto(created as unknown as IcpProfileRow);
  }

  const targetId = input.id;
  return withTx(prisma, async (tx) => {
    const existing = (await tx.icpProfile.findFirst({
      where: { id: targetId, spaceId, status: { not: "revision" } },
      include: ICP_INCLUDE,
    })) as unknown as IcpProfileRow | null;
    if (!existing) throw new IsolationError();

    if (existing.status === "active") {
      const check = safeToDiscoveryCriteria(input.firmographics);
      if (!check.success) {
        const reason = check.error.issues[0]?.message ?? "Firmographics inválidos para ICP ativo.";
        throw new IcpValidationError(reason);
      }
    }

    // Preserve the previous version as an immutable revision snapshot in the same space.
    await tx.icpProfile.create({
      data: {
        spaceId,
        name: existing.name,
        status: "revision",
        isPrimary: false,
        version: existing.version,
        firmographics: existing.firmographics as Prisma.InputJsonValue,
        ...(existing.personas.length > 0
          ? {
              personas: {
                create: existing.personas.map((persona) => ({
                  name: persona.name,
                  role: persona.role,
                  titles: persona.titles,
                  forbiddenWords: persona.forbiddenWords,
                  seniority: persona.seniority,
                  departments: persona.departments,
                  maxPerAccount: persona.maxPerAccount,
                })),
              },
            }
          : {}),
        ...(existing.cadencePolicy
          ? {
              cadencePolicy: {
                create: {
                  maxSteps: existing.cadencePolicy.maxSteps,
                  minDaysBetween: existing.cadencePolicy.minDaysBetween,
                  businessDaysOnly: existing.cadencePolicy.businessDaysOnly,
                  slots: existing.cadencePolicy.slots,
                  stopOnReply: existing.cadencePolicy.stopOnReply,
                  maxCharsByChannel: existing.cadencePolicy
                    .maxCharsByChannel as Prisma.InputJsonValue,
                  noEmDash: existing.cadencePolicy.noEmDash,
                  noLinkFirstTouch: existing.cadencePolicy.noLinkFirstTouch,
                  maxPeoplePerAccount: existing.cadencePolicy.maxPeoplePerAccount,
                  customRules: existing.cadencePolicy.customRules as Prisma.InputJsonValue,
                },
              },
            }
          : {}),
      },
    });

    if (input.personas !== undefined) {
      await tx.icpPersona.deleteMany({ where: { icpId: existing.id } });
    }

    const updated = await tx.icpProfile.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        version: existing.version + 1,
        firmographics: input.firmographics as Prisma.InputJsonValue,
        ...(input.personas?.length
          ? {
              personas: {
                create: input.personas.map((persona) => ({
                  name: persona.name,
                  role: persona.role,
                  titles: persona.titles,
                  forbiddenWords: persona.forbiddenWords,
                  seniority: persona.seniority,
                  departments: persona.departments,
                  maxPerAccount: persona.maxPerAccount,
                })),
              },
            }
          : {}),
        ...(input.cadencePolicy
          ? {
              cadencePolicy: {
                upsert: {
                  create: {
                    maxSteps: input.cadencePolicy.maxSteps,
                    minDaysBetween: input.cadencePolicy.minDaysBetween,
                    businessDaysOnly: input.cadencePolicy.businessDaysOnly,
                    slots: input.cadencePolicy.slots,
                    stopOnReply: input.cadencePolicy.stopOnReply,
                    maxCharsByChannel: input.cadencePolicy
                      .maxCharsByChannel as Prisma.InputJsonValue,
                    noEmDash: input.cadencePolicy.noEmDash,
                    noLinkFirstTouch: input.cadencePolicy.noLinkFirstTouch,
                    maxPeoplePerAccount: input.cadencePolicy.maxPeoplePerAccount,
                    customRules: input.cadencePolicy.customRules as Prisma.InputJsonValue,
                  },
                  update: {
                    maxSteps: input.cadencePolicy.maxSteps,
                    minDaysBetween: input.cadencePolicy.minDaysBetween,
                    businessDaysOnly: input.cadencePolicy.businessDaysOnly,
                    slots: input.cadencePolicy.slots,
                    stopOnReply: input.cadencePolicy.stopOnReply,
                    maxCharsByChannel: input.cadencePolicy
                      .maxCharsByChannel as Prisma.InputJsonValue,
                    noEmDash: input.cadencePolicy.noEmDash,
                    noLinkFirstTouch: input.cadencePolicy.noLinkFirstTouch,
                    maxPeoplePerAccount: input.cadencePolicy.maxPeoplePerAccount,
                    customRules: input.cadencePolicy.customRules as Prisma.InputJsonValue,
                  },
                },
              },
            }
          : {}),
      },
      include: ICP_INCLUDE,
    });
    return toIcpProfileDto(updated as unknown as IcpProfileRow);
  });
}

/**
 * Activates an ICP profile as the sole primary/active ICP in `spaceId`.
 * Rejects profiles whose firmographics cannot convert to `DiscoveryCriteria`.
 */
export async function activateIcpProfile(
  prisma: IcpDb,
  spaceId: string,
  id: string,
): Promise<IcpProfile> {
  return withTx(prisma, async (tx) => {
    // Serialize concurrent activations in the same space under READ COMMITTED so a second caller
    // waits for the lock instead of colliding with the partial unique indexes.
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`SELECT "id" FROM "icp_profiles" WHERE "spaceId" = ${spaceId} AND "status" <> 'revision' FOR UPDATE`;
    }

    const target = (await tx.icpProfile.findFirst({
      where: { id, spaceId, status: { not: "revision" } },
      include: ICP_INCLUDE,
    })) as unknown as IcpProfileRow | null;
    if (!target) throw new IsolationError();

    const check = safeToDiscoveryCriteria(target.firmographics);
    if (!check.success) {
      const reason =
        check.error.issues[0]?.message ??
        "Firmographics incompletos ou inválidos para ativar o ICP.";
      throw new IcpValidationError(reason);
    }

    await tx.icpProfile.updateMany({
      where: {
        spaceId,
        id: { not: target.id },
        OR: [{ isPrimary: true }, { status: "active" }],
      },
      data: { isPrimary: false, status: "archived" },
    });

    const activated = await tx.icpProfile.update({
      where: { id: target.id },
      data: { isPrimary: true, status: "active" },
      include: ICP_INCLUDE,
    });
    return toIcpProfileDto(activated as unknown as IcpProfileRow);
  });
}

/** Lists weighted signal definitions scoped to `spaceId`. */
export async function listSignalDefinitions(
  prisma: IcpDb,
  spaceId: string,
  input?: ListSignalDefinitionsInput,
): Promise<SignalDefinition[]> {
  const rows = await prisma.signalDefinition.findMany({
    where: {
      spaceId,
      ...(input?.icpId !== undefined ? { icpId: input.icpId } : {}),
      ...(input?.enabledOnly ? { enabled: true } : {}),
    },
    orderBy: [{ weight: "desc" }, { createdAt: "asc" }],
  });
  return rows.map((row) => toSignalDefinitionDto(row as unknown as SignalDefinitionRow));
}

/** Creates or updates a signal definition strictly scoped to `spaceId`. */
export async function upsertSignalDefinition(
  prisma: IcpDb,
  spaceId: string,
  rawInput: UpsertSignalDefinitionInput,
): Promise<SignalDefinition> {
  const input = UpsertSignalDefinitionInputSchema.parse(rawInput);

  if (input.icpId) {
    const icp = await prisma.icpProfile.findFirst({
      where: { id: input.icpId, spaceId, status: { not: "revision" } },
      select: { id: true },
    });
    if (!icp) throw new IsolationError();
  }

  if (input.id) {
    const existing = await prisma.signalDefinition.findFirst({
      where: { id: input.id, spaceId },
      select: { id: true },
    });
    if (!existing) throw new IsolationError();

    const updated = await prisma.signalDefinition.update({
      where: { id: existing.id },
      data: {
        icpId: input.icpId ?? null,
        kind: input.kind,
        params: input.params as Prisma.InputJsonValue,
        weight: input.weight,
        windowDays: input.windowDays,
        topN: input.topN,
        enabled: input.enabled,
      },
    });
    return toSignalDefinitionDto(updated as unknown as SignalDefinitionRow);
  }

  const created = await prisma.signalDefinition.create({
    data: {
      spaceId,
      icpId: input.icpId ?? null,
      kind: input.kind,
      params: input.params as Prisma.InputJsonValue,
      weight: input.weight,
      windowDays: input.windowDays,
      topN: input.topN,
      enabled: input.enabled,
    },
  });
  return toSignalDefinitionDto(created as unknown as SignalDefinitionRow);
}

export interface BackfillIcpResult {
  created: boolean;
  profile: IcpProfile | null;
}

/**
 * Idempotently creates a DRAFT IcpProfile (with personas and CadencePolicy) for a workspace from
 * its existing `vault/icp-grifo.md` and `vault/cadence-rules.md` memory documents.
 * Never alters or deletes the markdown documents. Running twice leaves exactly one ICP.
 */
export async function backfillIcpFromMemory(
  prisma: IcpDb,
  spaceId: string,
): Promise<BackfillIcpResult> {
  return withTx(prisma, async (tx) => {
    const existing = (await tx.icpProfile.findFirst({
      where: { spaceId, status: { not: "revision" } },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      include: ICP_INCLUDE,
    })) as unknown as IcpProfileRow | null;
    if (existing) {
      return { created: false, profile: toIcpProfileDto(existing) };
    }

    const docs = await tx.memoryDocument.findMany({
      where: {
        spaceId,
        scope: "user",
        path: { in: [ICP_GRIFO_PATH, CADENCE_RULES_PATH] },
      },
      orderBy: { updatedAt: "desc" },
      select: { path: true, content: true },
    });

    const icpDoc = docs.find((d) => d.path === ICP_GRIFO_PATH);
    const cadenceDoc = docs.find((d) => d.path === CADENCE_RULES_PATH);
    if (!icpDoc && !cadenceDoc) {
      return { created: false, profile: null };
    }

    const grifo = parseIcpGrifo(icpDoc?.content ?? "");
    const draft = grifoToIcpDraft(grifo);
    const cadenceRules = parseCadenceRules(cadenceDoc?.content ?? "");
    const cadencePolicy = cadenceRulesToPolicy(cadenceRules);

    const created = await tx.icpProfile.create({
      data: {
        spaceId,
        name: draft.name,
        status: "draft",
        isPrimary: false,
        version: 1,
        firmographics: draft.firmographics as Prisma.InputJsonValue,
        ...(draft.personas.length > 0
          ? {
              personas: {
                create: draft.personas.map((persona) => ({
                  name: persona.name,
                  role: persona.role,
                  titles: persona.titles,
                  forbiddenWords: persona.forbiddenWords,
                  seniority: persona.seniority,
                  departments: persona.departments,
                  maxPerAccount: persona.maxPerAccount,
                })),
              },
            }
          : {}),
        cadencePolicy: {
          create: {
            maxSteps: cadencePolicy.maxSteps,
            minDaysBetween: cadencePolicy.minDaysBetween,
            businessDaysOnly: cadencePolicy.businessDaysOnly,
            slots: cadencePolicy.slots,
            stopOnReply: cadencePolicy.stopOnReply,
            maxCharsByChannel: cadencePolicy.maxCharsByChannel as Prisma.InputJsonValue,
            noEmDash: cadencePolicy.noEmDash,
            noLinkFirstTouch: cadencePolicy.noLinkFirstTouch,
            maxPeoplePerAccount: cadencePolicy.maxPeoplePerAccount,
            customRules: cadencePolicy.customRules as Prisma.InputJsonValue,
          },
        },
      },
      include: ICP_INCLUDE,
    });

    return { created: true, profile: toIcpProfileDto(created as unknown as IcpProfileRow) };
  });
}
