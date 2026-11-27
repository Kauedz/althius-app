import type { CompanySize, DiscoveryCriteria } from "@althius/contracts";
import { highReceitaMatch, segmentCnaes, splitCityPlace } from "@althius/contracts";
import { CNAE_SUBCLASSES, cnaeByCode } from "@althius/contracts/cnae-catalog";
import type { SignalDiscoveryRecipe } from "@althius/core/signal-catalog";
import { SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import type {
  CnpjBaseResult,
  CnpjCompanyRow,
  CnpjEstablishmentRow,
  PrismaClient,
} from "@althius/db";
import {
  cnpjBaseStates,
  cnpjCandidatesForPlaces,
  isCnpjPlaceholderName,
  knownCnpjRoots,
  searchCnpjBase,
} from "@althius/db";
import type { DiscoveryProvider, FoundCompany } from "./discovery-provider.js";

/** A field list from one line of the Federal Revenue's files: semicolons outside quotes, quotes taken off. */
export function csvFields(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ";") {
      fields.push(field);
      field = "";
    } else {
      field += char;
    }
  }
  fields.push(field);
  return fields;
}

/** A name for comparing: lower case, no accents, single spaces. */
export function foldKey(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const text = (value: string | undefined) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

const isoDate = (value: string | undefined) => {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(value?.trim() ?? "");
  return match && match[1] !== "0000" ? `${match[1]}-${match[2]}-${match[3]}` : null;
};

const cnae = (value: string | undefined) => {
  const digits = (value ?? "").replace(/\D/g, "");
  return /^\d{7}$/.test(digits) && Number(digits) > 0 ? digits : null;
};

/** Situação cadastral 02: active. */
const ACTIVE = "02";

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "hotmail.com",
  "hotmail.com.br",
  "outlook.com",
  "outlook.com.br",
  "live.com",
  "msn.com",
  "yahoo.com",
  "yahoo.com.br",
  "ymail.com",
  "uol.com.br",
  "bol.com.br",
  "terra.com.br",
  "ig.com.br",
  "globo.com",
  "globomail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "proton.me",
  "protonmail.com",
  "r7.com",
  "oi.com.br",
  "zipmail.com.br",
  "pop.com.br",
  "superig.com.br",
  "ibest.com.br",
  "folha.com.br",
]);

/**
 * Extracts only the corporate domain from Federal Revenue field 27, discarding the personal/local address part and
 * excluding consumer webmail providers so lookups remain company-level.
 */
export function extractCorporateEmailDomain(raw: string | undefined): string | null {
  const value = raw?.trim().toLowerCase();
  if (!value) return null;
  const at = value.lastIndexOf("@");
  if (at <= 0 || at === value.length - 1) return null;
  const host = value
    .slice(at + 1)
    .replace(/^www\./, "")
    .replace(/\.+$/, "");
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]+)+$/.test(host)) return null;
  if (FREE_EMAIL_DOMAINS.has(host)) return null;
  return host;
}

/**
 * One establishment of the Federal Revenue's layout, when it is active and in the states asked for: its CNPJ, head
 * office or branch, activities, address, phone, and corporate e-mail domain (never the full e-mail address).
 */
export function establishmentOfRow(
  fields: string[],
  states?: ReadonlySet<string>,
): CnpjEstablishmentRow | null {
  if (fields[5]?.trim() !== ACTIVE) return null;
  const state = fields[19]?.trim().toUpperCase() ?? "";
  if (!state || (states && states.size > 0 && !states.has(state))) return null;
  const cnpj = `${fields[0] ?? ""}${fields[1] ?? ""}${fields[2] ?? ""}`.replace(/\D/g, "");
  const mainCnae = cnae(fields[11]);
  if (!/^\d{14}$/.test(cnpj) || !mainCnae) return null;
  const district = text(fields[17]);
  const ddd = (fields[21] ?? "").replace(/\D/g, "");
  const number = (fields[22] ?? "").replace(/\D/g, "");
  return {
    cnpj,
    root: cnpj.slice(0, 8),
    headOffice: fields[3]?.trim() === "1",
    tradeName: text(fields[4]),
    openedAt: isoDate(fields[10]),
    mainCnae,
    secondaryCnaes: (fields[12] ?? "")
      .split(",")
      .map((code) => cnae(code))
      .filter((code): code is string => code !== null),
    state,
    cityCode: (fields[20] ?? "").trim(),
    street: text(
      [fields[13], fields[14]]
        .map((part) => part?.trim())
        .filter(Boolean)
        .join(" "),
    ),
    number: text(fields[15]),
    complement: text(fields[16]),
    district,
    districtKey: district ? foldKey(district) : null,
    postalCode: text((fields[18] ?? "").replace(/\D/g, "")),
    phone: ddd && number ? `${ddd}${number}` : null,
    emailDomain: extractCorporateEmailDomain(fields[27]),
  };
}

/** One company of the layout: its legal name, size code and share capital. Partners are another file, never read. */
export function companyOfRow(fields: string[]): CnpjCompanyRow | null {
  const root = (fields[0] ?? "").replace(/\D/g, "");
  const legalName = text(fields[1]);
  if (!/^\d{8}$/.test(root) || !legalName) return null;
  const capital = Number((fields[4] ?? "").replace(/\./g, "").replace(",", "."));
  const size = fields[5]?.trim();
  return {
    root,
    legalName,
    size: size && size !== "00" ? size : null,
    capital: Number.isFinite(capital) ? capital : null,
  };
}

/** Whether a company opted for Simples Nacional, and whether it is an MEI. */
export function simplesOfRow(fields: string[]) {
  const root = (fields[0] ?? "").replace(/\D/g, "");
  if (!/^\d{8}$/.test(root)) return null;
  return { root, simples: fields[1]?.trim() === "S", mei: fields[4]?.trim() === "S" };
}

export function cityOfRow(fields: string[]) {
  const code = fields[0]?.trim();
  const name = text(fields[1]);
  return code && name ? { code, name, nameKey: foldKey(name) } : null;
}

/** Natureza jurídica code (4 digits) from the Empresas file (field 2). */
export function legalNatureOfRow(fields: string[]): { root: string; code: string } | null {
  const root = (fields[0] ?? "").replace(/\D/g, "");
  const code = (fields[2] ?? "").replace(/\D/g, "").padStart(4, "0");
  if (!/^\d{8}$/.test(root) || !/^\d{4}$/.test(code) || code === "0000") return null;
  return { root, code };
}

/** A line of Naturezas.zip or Qualificacoes.zip: code and description. */
export function codeDescriptionOfRow(
  fields: string[],
): { code: string; description: string } | null {
  const code = (fields[0] ?? "").replace(/\D/g, "");
  const description = text(fields[1]);
  return code && description ? { code, description } : null;
}

export type CnpjPartnerRow = {
  root: string;
  kind: string;
  name: string;
  nameKey: string;
  qualification: string | null;
  country: string | null;
  foreign: boolean;
  enteredAt: string | null;
  /** CPF/CNPJ as Receita publishes it (CPF already masked, e.g. ***123456**). */
  document: string | null;
  /** Receita age band code: 1 (0–12) … 9 (80+), 0 when not given. */
  ageBand: string | null;
};

/**
 * A partner in Socios*.zip. Kind 1 is a person, 2 a company, 3 a foreign partner.
 * The country code, when present, also marks a partner as foreign.
 */
export function partnerOfRow(fields: string[]): CnpjPartnerRow | null {
  const root = (fields[0] ?? "").replace(/\D/g, "");
  const kind = (fields[1] ?? "").trim();
  const name = text(fields[2]);
  if (!/^\d{8}$/.test(root) || !name || !/^[123]$/.test(kind)) return null;
  const qualification = text((fields[4] ?? "").replace(/\D/g, "")) ?? null;
  const country = text(fields[6] ?? "") ?? null;
  const foreign = kind === "3" || Boolean(country);
  return {
    root,
    kind,
    name,
    nameKey: foldKey(name),
    qualification,
    country,
    foreign,
    enteredAt: isoDate(fields[5]),
    document: text(fields[3] ?? "") ?? null,
    // Always set ("0" when the file gives none), so a row without it is one read before it was kept.
    ageBand: /^\d$/.test((fields[10] ?? "").trim()) ? (fields[10] ?? "").trim() : "0",
  };
}

/** A registry's capitals read as a name: "BELA VISTA" as "Bela Vista". */
const titled = (value: string | null | undefined) =>
  value
    ? value
        .toLocaleLowerCase("pt-BR")
        .replace(
          /(^|\s)(\p{L})/gu,
          (_, space: string, letter: string) => `${space}${letter.toLocaleUpperCase("pt-BR")}`,
        )
    : undefined;

const SIZES: Record<string, CompanySize> = { "01": "me", "03": "epp", "05": "demais" };

function registryName(...values: Array<string | null | undefined>): string | undefined {
  for (const value of values) {
    if (isCnpjPlaceholderName(value)) continue;
    return titled(value);
  }
  return undefined;
}

const described = (code: string) => ({ code, description: cnaeByCode(code)?.description ?? "" });

/** The registry recipe of a round's signal, when its signal is one the Federal Revenue's data records. */
function registryRecipe(
  criteria: DiscoveryCriteria,
): Extract<SignalDiscoveryRecipe, { source: "registry" }> | undefined {
  const recipe = criteria.signal ? SIGNAL_DISCOVERY_RECIPES[criteria.signal] : undefined;
  return recipe?.source === "registry" ? recipe : undefined;
}

const brazilianDate = (iso: string) => iso.split("-").reverse().join("/");

/** Why a company came, for a signal the registry records: what it opened, when and where, or its activity. */
function evidenceOf(row: CnpjBaseResult, signal: string, city: string | undefined) {
  const place = [city, row.state].filter(Boolean).join(" - ");
  const opened = row.openedAt ? brazilianDate(row.openedAt) : undefined;
  const phrase =
    signal === "grupo-a-e-cnae-eletrointensivo" || !opened
      ? (cnaeByCode(row.mainCnae)?.description ?? row.mainCnae)
      : `${row.headOffice ? "Empresa aberta" : "Filial aberta"} em ${opened} em ${place}`;
  return {
    typeId: signal,
    phrase,
    source: "Receita Federal",
    ...(row.openedAt
      ? { publishedAt: new Date(`${row.openedAt}T00:00:00.000Z`).toISOString() }
      : {}),
  };
}

/** An establishment of the base as a company found: every fact a filter asks for is the registry's own. */
export function companyOfBase(row: CnpjBaseResult, signal?: string): FoundCompany {
  const city = titled(row.cityName);
  const size = row.mei ? "mei" : row.size ? SIZES[row.size] : undefined;
  const activity = cnaeByCode(row.mainCnae)?.description;
  const location = {
    street: titled(row.street),
    number: row.number ?? undefined,
    complement: titled(row.complement),
    district: titled(row.district),
    city,
    state: row.state,
    postalCode: row.postalCode ?? undefined,
  };
  return {
    name: registryName(row.tradeName, row.legalName) ?? `CNPJ ${row.cnpj}`,
    ...(row.legalName ? { legalName: row.legalName } : {}),
    ...(row.tradeName ? { tradeName: row.tradeName } : {}),
    cnpj: row.cnpj,
    ...(row.emailDomain ? { domain: row.emailDomain } : {}),
    ...(activity ? { industry: activity } : {}),
    ...(city ? { city } : {}),
    state: row.state,
    country: "BR",
    ...(row.simples || row.mei ? { taxRegime: "simples" as const } : {}),
    ...(signal ? { evidence: evidenceOf(row, signal, city) } : {}),
    location: Object.fromEntries(
      Object.entries(location).filter(([, value]) => value !== undefined),
    ),
    profile: {
      ...(row.phone ? { phone: row.phone } : {}),
      cnae: described(row.mainCnae),
      ...(row.secondaryCnaes.length > 0
        ? { secondaryCnaes: row.secondaryCnaes.slice(0, 100).map(described) }
        : {}),
      ...(size ? { size } : {}),
      ...(row.simples !== null ? { simples: row.simples } : {}),
      ...(row.mei !== null ? { mei: row.mei } : {}),
      ...(row.capital !== null ? { capital: row.capital } : {}),
      ...(row.openedAt ? { openedAt: row.openedAt } : {}),
      branch: row.headOffice ? "matriz" : "filial",
      registryStatus: "ATIVA",
      match: highReceitaMatch(),
    },
  };
}

/** Every seven-digit subclass a round's CNAE codes stand for: a code prefix stands for all the subclasses under it. */
function subclassesOf(codes: string[]): string[] {
  return [
    ...new Set(
      codes.flatMap((raw) => {
        const code = raw.replace(/\D/g, "");
        if (!code) return [];
        return code.length === 7
          ? [code]
          : CNAE_SUBCLASSES.filter((item) => item.code.startsWith(code)).map((item) => item.code);
      }),
    ),
  ];
}

const keys = (values: string[] | undefined) => (values ?? []).map(foldKey);

/** The cities of a search for the base: a name alone matches in any state asked, one with its state only there. */
function citiesOf(values: (string | undefined)[]) {
  const named = values.filter((value): value is string => Boolean(value)).map(splitCityPlace);
  return {
    cityKeys: named.filter((city) => !city.state).map((city) => foldKey(city.name)),
    cityPlaces: named.flatMap((city) =>
      city.state ? [{ key: foldKey(city.name), state: city.state }] : [],
    ),
  };
}

/**
 * The Federal Revenue's own open CNPJ data, imported into the database: a search by CNAE finds every active company of
 * that activity in the place asked, whether or not it is on a map, with every registry filter answered by the data.
 */
export class RegistryBaseDiscovery implements DiscoveryProvider {
  readonly name = "registry";
  private readonly prisma: PrismaClient;
  private readonly now: () => Date;

  constructor(options: { prisma: PrismaClient; now?: () => Date }) {
    this.prisma = options.prisma;
    this.now = options.now ?? (() => new Date());
  }

  /**
   * Whether the base can answer a search: it names CNAEs, or a signal the registry records, in a state the base holds
   * (or the base holds all of Brazil).
   */
  async covers(criteria: DiscoveryCriteria): Promise<boolean> {
    const recipe = registryRecipe(criteria);
    const effectiveCnaes = criteria.cnaes?.length
      ? criteria.cnaes
      : [...segmentCnaes(criteria.segment)];
    if (criteria.signal ? !recipe : effectiveCnaes.length === 0 && !criteria.cnpjs?.length) {
      return false;
    }
    const states = await cnpjBaseStates(this.prisma);
    return states.includes("*") || Boolean(criteria.state && states.includes(criteria.state));
  }

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    _onCost?: unknown,
    onStats?: (stats: { returned: number; named: number; inPlace: number }) => void,
    scope?: { spaceId: string; hasEmailDomain?: boolean },
  ): Promise<FoundCompany[]> {
    const knownRoots = scope ? await knownCnpjRoots(this.prisma, scope.spaceId) : [];
    const recipe = registryRecipe(criteria);
    // A signal's recipe fills in what the round does not say: how recent, which office, which activities.
    const openedFrom =
      criteria.openedFrom ??
      (recipe?.openedWithinDays
        ? new Date(this.now().getTime() - recipe.openedWithinDays * 86_400_000)
            .toISOString()
            .slice(0, 10)
        : undefined);
    const branch = criteria.branch ?? recipe?.branch;
    const effectiveCnaes = criteria.cnaes?.length
      ? criteria.cnaes
      : (recipe?.cnaes ?? [...segmentCnaes(criteria.segment)]);
    // For new companies ("nova-empresa-aberta"), exclude MEI freelancers by default unless the user requested MEIs.
    const defaultNoMei =
      criteria.signal === "nova-empresa-aberta" &&
      criteria.mei === undefined &&
      !criteria.sizes?.includes("mei")
        ? false
        : criteria.mei;
    const rows = await searchCnpjBase(this.prisma, {
      cnaes: subclassesOf(effectiveCnaes),
      anyCnae: criteria.cnaeScope !== "primary",
      state: criteria.state,
      ...citiesOf([criteria.city, ...(criteria.cities ?? [])]),
      excludeCityKeys: keys(criteria.excludeCities?.map((city) => splitCityPlace(city).name)),
      districtKeys: keys(criteria.districts),
      excludeDistrictKeys: keys(criteria.excludeDistricts),
      sizes: criteria.sizes ?? [],
      ...(criteria.capitalMin !== undefined ? { capitalMin: criteria.capitalMin } : {}),
      ...(criteria.capitalMax !== undefined ? { capitalMax: criteria.capitalMax } : {}),
      mei: defaultNoMei,
      simples: criteria.simples,
      headOffice: branch === "matriz" ? true : branch === "filial" ? false : undefined,
      ...(criteria.hasPhone ? { hasPhone: true } : {}),
      ...((scope as { hasEmailDomain?: boolean } | undefined)?.hasEmailDomain
        ? { hasEmailDomain: true }
        : {}),
      openedFrom,
      otherStateThanHeadOffice: recipe?.otherStateThanHeadOffice,
      openedTo: criteria.openedTo,
      legalNatureKind: criteria.legalNatureKind,
      situations: criteria.situations,
      cnpjs: criteria.cnpjs,
      nameKeys: criteria.names?.map((name) => foldKey(name)).filter(Boolean),
      partnerNameKey: criteria.partnerName ? foldKey(criteria.partnerName) : undefined,
      partnerQualification: criteria.partnerQualification,
      partnerCountMin: criteria.partnerCountMin,
      partnerCountMax: criteria.partnerCountMax,
      foreignPartner: criteria.foreignPartner,
      branchCountMin: criteria.branchCountMin,
      branchCountMax: criteria.branchCountMax,
      radiusFromCnpj: criteria.radiusFromCnpj,
      radiusKm: criteria.radiusKm,
      employeesMin: criteria.employeesMin,
      employeesMax: criteria.employeesMax,
      simplesAnnex: criteria.simplesAnnex,
      hasDebt: criteria.hasDebt,
      debtKind: criteria.debtKind,
      debtMin: criteria.debtMin,
      importer: criteria.importer,
      exporter: criteria.exporter,
      tradeYear: criteria.tradeYear,
      hasWebsite: criteria.hasWebsite,
      knownRoots,
      limit,
    });
    onStats?.({ returned: rows.length, named: rows.length, inPlace: rows.length });
    return rows.map((row) => companyOfBase(row, recipe ? criteria.signal : undefined));
  }
}

/** Reverse lookup: Receita establishments whose fantasia or razão contains a distinctive brand token, in the CNAE family. */
export async function lookupReceitaByDistinctiveToken(
  prisma: PrismaClient,
  input: { token: string; cnaes: string[]; state?: string; limit?: number },
): Promise<FoundCompany[]> {
  const token = input.token.replace(/[^a-z0-9]/gi, "");
  if (token.length < 4) return [];
  const rows = await cnpjCandidatesForPlaces(prisma, {
    ...(input.state ? { state: input.state } : {}),
    cnaes: input.cnaes,
    anyCnae: true,
    phones: [],
    namePatterns: [`%${token}%`],
    nameIndexed: true,
    limit: input.limit ?? 8,
  });
  return rows.map((row) => companyOfBase(row));
}
