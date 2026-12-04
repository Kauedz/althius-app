import * as z from "zod";
import { BRAZIL_STATES } from "./brazil-states-list.js";
import type { CadenceRules } from "./cadence-rules.js";
import type { DiscoveryCriteria } from "./discovery-rounds.js";
import { DiscoveryCriteriaObjectSchema, DiscoveryCriteriaSchema } from "./discovery-rounds.js";
import type { GrifoPersonaKey, IcpGrifo } from "./icp-grifo.js";
import { Id } from "./ids.js";

export const ICP_PROFILE_STATUSES = ["draft", "active", "archived", "revision"] as const;
export const IcpProfileStatusSchema = z.enum(ICP_PROFILE_STATUSES);
export type IcpProfileStatus = z.infer<typeof IcpProfileStatusSchema>;

export const ICP_PERSONA_ROLES = ["decisor", "influenciador", "campeao"] as const;
export const IcpPersonaRoleSchema = z.enum(ICP_PERSONA_ROLES);
export type IcpPersonaRole = z.infer<typeof IcpPersonaRoleSchema>;

export const SIGNAL_DEFINITION_KINDS = [
  "hiring",
  "new_branch",
  "pncp",
  "bndes",
  "ads_pixel",
  "site_tech",
  "news",
  "reputation",
  "lawsuit",
  "tax_reform",
  "custom",
] as const;
export const SignalDefinitionKindSchema = z.enum(SIGNAL_DEFINITION_KINDS);
export type SignalDefinitionKind = z.infer<typeof SignalDefinitionKindSchema>;

export const CADENCE_SLOTS = ["morning", "afternoon"] as const;
export const CadenceSlotSchema = z.enum(CADENCE_SLOTS);
export type CadenceSlot = z.infer<typeof CadenceSlotSchema>;

/**
 * Firmographics stored on an ICP profile. Reuses the exact DiscoveryCriteria object shape so
 * draft ICPs may be saved incomplete while remaining directly convertible to DiscoveryCriteria.
 */
export const IcpFirmographicsSchema = DiscoveryCriteriaObjectSchema.superRefine((value, ctx) => {
  if (
    value.employeesMin !== undefined &&
    value.employeesMax !== undefined &&
    value.employeesMin > value.employeesMax
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "employeesMin must be less than or equal to employeesMax.",
      path: ["employeesMin"],
    });
  }
  if (
    value.capitalMin !== undefined &&
    value.capitalMax !== undefined &&
    value.capitalMin > value.capitalMax
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "capitalMin must be less than or equal to capitalMax.",
      path: ["capitalMin"],
    });
  }
});
export type IcpFirmographics = z.infer<typeof IcpFirmographicsSchema>;

/** Validates and converts ICP firmographics into executable DiscoveryCriteria. */
export function toDiscoveryCriteria(firmographics: IcpFirmographics): DiscoveryCriteria {
  const checked = IcpFirmographicsSchema.parse(firmographics);
  return DiscoveryCriteriaSchema.parse(checked);
}

/** Safe version of `toDiscoveryCriteria` used by activation checks. */
export function safeToDiscoveryCriteria(firmographics: unknown) {
  const base = IcpFirmographicsSchema.safeParse(firmographics);
  if (!base.success) return base;
  return DiscoveryCriteriaSchema.safeParse(base.data);
}

export const IcpPersonaInputSchema = z.object({
  id: Id.optional(),
  name: z.string().trim().min(1).max(120),
  role: IcpPersonaRoleSchema,
  titles: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  forbiddenWords: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  seniority: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  departments: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  maxPerAccount: z.number().int().min(1).max(20).default(1),
});
export type IcpPersonaInput = z.infer<typeof IcpPersonaInputSchema>;

export const IcpPersonaSchema = IcpPersonaInputSchema.extend({
  id: Id,
  icpId: Id,
});
export type IcpPersona = z.infer<typeof IcpPersonaSchema>;

export const CadencePolicyInputSchema = z.object({
  maxSteps: z.number().int().min(1).max(20).default(6),
  minDaysBetween: z.number().int().min(0).max(60).default(2),
  businessDaysOnly: z.boolean().default(true),
  slots: z.array(CadenceSlotSchema).max(2).default(["morning", "afternoon"]),
  stopOnReply: z.boolean().default(true),
  maxCharsByChannel: z
    .record(z.string().trim().min(1).max(40), z.number().int().min(1).max(10_000))
    .default({}),
  noEmDash: z.boolean().default(true),
  noLinkFirstTouch: z.boolean().default(true),
  maxPeoplePerAccount: z.number().int().min(1).max(20).default(3),
  customRules: z.record(z.string(), z.unknown()).default({}),
});
export type CadencePolicyInput = z.infer<typeof CadencePolicyInputSchema>;

export const CadencePolicySchema = CadencePolicyInputSchema.extend({
  id: Id,
  icpId: Id,
});
export type CadencePolicy = z.infer<typeof CadencePolicySchema>;

export const IcpProfileSchema = z.object({
  id: Id,
  spaceId: Id,
  name: z.string().trim().min(1).max(120),
  status: IcpProfileStatusSchema,
  isPrimary: z.boolean(),
  version: z.number().int().min(1),
  firmographics: IcpFirmographicsSchema,
  personas: z.array(IcpPersonaSchema),
  cadencePolicy: CadencePolicySchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type IcpProfile = z.infer<typeof IcpProfileSchema>;

export const GetIcpInputSchema = z.object({
  id: Id.optional(),
});
export type GetIcpInput = z.infer<typeof GetIcpInputSchema>;

export const ListIcpsInputSchema = z.object({
  includeRevisions: z.boolean().optional(),
});
export type ListIcpsInput = z.infer<typeof ListIcpsInputSchema>;

export const UpsertIcpInputSchema = z.object({
  id: Id.optional(),
  name: z.string().trim().min(1).max(120),
  firmographics: IcpFirmographicsSchema.default({ country: "BR" }),
  personas: z.array(IcpPersonaInputSchema).max(20).optional(),
  cadencePolicy: CadencePolicyInputSchema.optional(),
});
export type UpsertIcpInput = z.infer<typeof UpsertIcpInputSchema>;

export const ActivateIcpInputSchema = z.object({
  id: Id,
});
export type ActivateIcpInput = z.infer<typeof ActivateIcpInputSchema>;

export const IcpPreviewSampleCompanySchema = z.object({
  cnpj: z.string(),
  root: z.string(),
  name: z.string(),
  state: z.string(),
  city: z.string(),
  cnae: z.string().optional(),
  size: z.string().nullable().optional(),
});
export type IcpPreviewSampleCompany = z.infer<typeof IcpPreviewSampleCompanySchema>;

export const IcpPreviewSampleListSchema = z.array(IcpPreviewSampleCompanySchema).max(20);

export const PreviewIcpInputSchema = z.object({
  id: Id.optional(),
  name: z.string().trim().min(1).max(120).optional(),
  firmographics: IcpFirmographicsSchema.optional(),
});
export type PreviewIcpInput = z.infer<typeof PreviewIcpInputSchema>;

export const PreviewIcpOutputSchema = z.object({
  tam: z.number().int().nonnegative(),
  icp: z.number().int().nonnegative(),
  excluded: z.number().int().nonnegative(),
  sample: IcpPreviewSampleListSchema,
  exact: z.boolean().optional(),
  tamExact: z.boolean().optional(),
  tamAtLeast: z.boolean().optional(),
  icpExact: z.boolean().optional(),
  icpAtLeast: z.boolean().optional(),
  cached: z.boolean().optional(),
  computedAt: z.string(),
});
export type PreviewIcpOutput = z.infer<typeof PreviewIcpOutputSchema>;

export const SignalDefinitionSchema = z.object({
  id: Id,
  spaceId: Id,
  icpId: Id.nullable(),
  kind: SignalDefinitionKindSchema,
  params: z.record(z.string(), z.unknown()),
  weight: z.number().int().min(1).max(100),
  windowDays: z.number().int().min(1).max(365),
  topN: z.number().int().min(1).max(1000),
  enabled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SignalDefinition = z.infer<typeof SignalDefinitionSchema>;

export const ListSignalDefinitionsInputSchema = z.object({
  icpId: Id.nullable().optional(),
  enabledOnly: z.boolean().optional(),
});
export type ListSignalDefinitionsInput = z.infer<typeof ListSignalDefinitionsInputSchema>;

export const UpsertSignalDefinitionInputSchema = z.object({
  id: Id.optional(),
  icpId: Id.nullable().optional(),
  kind: SignalDefinitionKindSchema,
  params: z.record(z.string(), z.unknown()).default({}),
  weight: z.number().int().min(1).max(100).default(50),
  windowDays: z.number().int().min(1).max(365).default(30),
  topN: z.number().int().min(1).max(1000).default(200),
  enabled: z.boolean().default(true),
});
export type UpsertSignalDefinitionInput = z.infer<typeof UpsertSignalDefinitionInputSchema>;

const GRIFO_PERSONA_ROLE_MAP: Record<GrifoPersonaKey, IcpPersonaRole> = {
  champion: "campeao",
  decision_maker: "decisor",
  influencer: "influenciador",
};

const GRIFO_PERSONA_DEFAULT_NAME: Record<GrifoPersonaKey, string> = {
  champion: "Buyer Champion",
  decision_maker: "Decisor",
  influencer: "Influenciador",
};

/** Maps legacy Grifo persona keys to the canonical ICP persona role enum. */
export function mapGrifoPersonaRole(key: GrifoPersonaKey): IcpPersonaRole {
  return GRIFO_PERSONA_ROLE_MAP[key];
}

function normalizeAscii(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function extractBrazilStateCode(region: string): string | undefined {
  const trimmed = region.trim();
  if (!trimmed) return undefined;
  const upperTokens = trimmed.toUpperCase().match(/\b[A-Z]{2}\b/g) ?? [];
  for (const token of upperTokens) {
    if (BRAZIL_STATES.some((s) => s.code === token)) return token;
  }
  const normalized = normalizeAscii(trimmed);
  for (const state of BRAZIL_STATES) {
    if (normalized.includes(normalizeAscii(state.name))) return state.code;
  }
  return undefined;
}

function extractEmployeeRange(raw: string): { employeesMin?: number; employeesMax?: number } {
  const cleaned = raw.replace(/\./g, "").trim();
  if (!cleaned) return {};
  const range = /(\d+)\s*(?:-|–|—|a|to)\s*(\d+)/i.exec(cleaned);
  if (range) {
    const first = Number.parseInt(range[1] ?? "", 10);
    const second = Number.parseInt(range[2] ?? "", 10);
    if (Number.isFinite(first) && Number.isFinite(second) && first >= 0 && second >= first) {
      return { employeesMin: first, employeesMax: second };
    }
  }
  const maxMatch = /(?:ate|até|up to|menos de|<|<=)\s*(\d+)/i.exec(cleaned);
  if (maxMatch) {
    const max = Number.parseInt(maxMatch[1] ?? "", 10);
    if (Number.isFinite(max) && max >= 0) return { employeesMax: max };
  }
  const minMatch = /(?:mais de|acima de|>=|>|a partir de)\s*(\d+)|(\d+)\s*\+/i.exec(cleaned);
  if (minMatch) {
    const min = Number.parseInt(minMatch[1] ?? minMatch[2] ?? "", 10);
    if (Number.isFinite(min) && min >= 0) return { employeesMin: min };
  }
  return {};
}

function splitTitles(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[,;/\n]+/)
        .map((part) => part.trim().slice(0, 120))
        .filter((part) => part.length > 0),
    ),
  ].slice(0, 50);
}

/** Converts a parsed `vault/icp-grifo.md` document into a draft ICP payload (firmographics + personas). */
export function grifoToIcpDraft(grifo: IcpGrifo): {
  name: string;
  firmographics: IcpFirmographics;
  personas: IcpPersonaInput[];
} {
  const org = grifo.organizacaoAlvo;
  const industry = org.segmentoIndustria.trim().slice(0, 120) || undefined;
  const technology = org.ferramentasUsadas.trim().slice(0, 120) || undefined;
  const queryParts = [org.oQueVendem.trim(), org.tipoEmpresa.trim()].filter(Boolean);
  const query = (queryParts.join(" — ") || org.doresEmpresa.trim()).slice(0, 300) || undefined;
  const state = extractBrazilStateCode(org.regiaoAtuacao);
  const { employeesMin, employeesMax } = extractEmployeeRange(org.numeroColaboradores);

  const firmographics = IcpFirmographicsSchema.parse({
    ...(industry ? { industry } : {}),
    ...(technology ? { technology } : {}),
    ...(query ? { query } : {}),
    ...(state ? { state } : {}),
    ...(employeesMin !== undefined ? { employeesMin } : {}),
    ...(employeesMax !== undefined ? { employeesMax } : {}),
    country: "BR",
  });

  const personas: IcpPersonaInput[] = [];
  for (const key of ["champion", "decision_maker", "influencer"] as const) {
    const entry = grifo.personas[key];
    const hasContent = Object.values(entry).some((value) => value.trim().length > 0);
    if (!hasContent) continue;
    const titles = splitTitles(entry.cargoFuncao);
    personas.push(
      IcpPersonaInputSchema.parse({
        name: (titles[0] ?? GRIFO_PERSONA_DEFAULT_NAME[key]).slice(0, 120),
        role: mapGrifoPersonaRole(key),
        titles,
        forbiddenWords: [],
        seniority: [],
        departments: [],
        maxPerAccount: 1,
      }),
    );
  }

  const name = (industry ? `ICP — ${industry}` : "ICP Principal").slice(0, 120);
  return { name, firmographics, personas };
}

/** Converts parsed `vault/cadence-rules.md` rules into a structured CadencePolicyInput. */
export function cadenceRulesToPolicy(rules: CadenceRules): CadencePolicyInput {
  const writingNorm = rules.writing.map(normalizeAscii);
  const flowNorm = rules.flow.map(normalizeAscii);

  const allowEmDash = writingNorm.some(
    (line) =>
      (line.includes("permit") || line.includes("allow")) &&
      (line.includes("travessao") || line.includes("em dash")),
  );
  const noEmDash = !allowEmDash;
  const allowLinkFirstTouch = writingNorm.some(
    (line) =>
      (line.includes("permit") || line.includes("allow")) &&
      line.includes("link") &&
      (line.includes("primeira") || line.includes("first")),
  );
  const noLinkFirstTouch = !allowLinkFirstTouch;

  let maxSteps = 6;
  let minDaysBetween = 2;
  let businessDaysOnly = true;
  let stopOnReply = true;
  const slots: CadenceSlot[] = ["morning", "afternoon"];

  for (const line of flowNorm) {
    if (line.includes("passo") || line.includes("step")) {
      const nums = line.match(/\d+/g)?.map((n) => Number.parseInt(n, 10)) ?? [];
      const candidate = nums.at(-1);
      if (candidate !== undefined && candidate >= 1 && candidate <= 20) {
        maxSteps = candidate;
      }
    }
    if (line.includes("dia") || line.includes("day")) {
      if (line.includes("intervalo") || line.includes("entre") || line.includes("between")) {
        const first = line.match(/\d+/)?.[0];
        if (first) {
          const parsed = Number.parseInt(first, 10);
          if (parsed >= 0 && parsed <= 60) minDaysBetween = parsed;
        }
      }
      if (line.includes("uteis") || line.includes("business days")) {
        businessDaysOnly = true;
      }
    }
    if (line.includes("parar") || line.includes("stop")) {
      if (line.includes("responder") || line.includes("repl")) {
        stopOnReply = true;
      }
    }
  }

  const maxCharsByChannel: Record<string, number> = {};
  for (const line of writingNorm) {
    if (line.includes("linkedin") && (line.includes("caracter") || line.includes("char"))) {
      const num = line.match(/\d+/)?.[0];
      if (num) {
        const parsed = Number.parseInt(num, 10);
        if (parsed >= 1 && parsed <= 10_000) maxCharsByChannel.linkedin = parsed;
      }
    }
  }

  return CadencePolicyInputSchema.parse({
    maxSteps,
    minDaysBetween,
    businessDaysOnly,
    slots,
    stopOnReply,
    maxCharsByChannel,
    noEmDash,
    noLinkFirstTouch,
    maxPeoplePerAccount: 3,
    customRules: {
      writing: rules.writing,
      flow: rules.flow,
    },
  });
}
