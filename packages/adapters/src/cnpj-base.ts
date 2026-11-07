import type { CompanySize, DiscoveryCriteria } from "@althius/contracts";
import { CNAE_SUBCLASSES, cnaeByCode } from "@althius/contracts/cnae-catalog";
import type {
  CnpjBaseResult,
  CnpjCompanyRow,
  CnpjEstablishmentRow,
  PrismaClient,
} from "@althius/db";
import { cnpjBaseStates, knownCnpjRoots, searchCnpjBase } from "@althius/db";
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

/**
 * One establishment of the Federal Revenue's layout, when it is active and in the states asked for: its CNPJ, head
 * office or branch, activities, address and the company's own phone. Its email is left out.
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

const described = (code: string) => ({ code, description: cnaeByCode(code)?.description ?? "" });

/** An establishment of the base as a company found: every fact a filter asks for is the registry's own. */
export function companyOfBase(row: CnpjBaseResult): FoundCompany {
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
    name: titled(row.tradeName) ?? titled(row.legalName) ?? row.cnpj,
    cnpj: row.cnpj,
    ...(activity ? { industry: activity } : {}),
    ...(city ? { city } : {}),
    state: row.state,
    country: "BR",
    ...(row.simples || row.mei ? { taxRegime: "simples" as const } : {}),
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
    },
  };
}

/** Every seven-digit subclass a round's CNAE codes stand for: a code prefix stands for all the subclasses under it. */
function subclassesOf(codes: string[]): string[] {
  return [
    ...new Set(
      codes.flatMap((code) =>
        code.length === 7
          ? [code]
          : CNAE_SUBCLASSES.filter((item) => item.code.startsWith(code)).map((item) => item.code),
      ),
    ),
  ];
}

const keys = (values: string[] | undefined) => (values ?? []).map(foldKey);

/**
 * The Federal Revenue's own open CNPJ data, imported into the database: a search by CNAE finds every active company of
 * that activity in the place asked, whether or not it is on a map, with every registry filter answered by the data.
 */
export class RegistryBaseDiscovery implements DiscoveryProvider {
  private readonly prisma: PrismaClient;

  constructor(options: { prisma: PrismaClient }) {
    this.prisma = options.prisma;
  }

  /** Whether the base can answer a search: it names CNAEs, in a state the base holds (or the base holds Brazil). */
  async covers(criteria: DiscoveryCriteria): Promise<boolean> {
    if (!criteria.cnaes?.length || criteria.signal) return false;
    const states = await cnpjBaseStates(this.prisma);
    return states.includes("*") || Boolean(criteria.state && states.includes(criteria.state));
  }

  async search(
    criteria: DiscoveryCriteria,
    limit: number,
    _onCost?: unknown,
    onStats?: (stats: { returned: number; named: number; inPlace: number }) => void,
    scope?: { spaceId: string },
  ): Promise<FoundCompany[]> {
    const knownRoots = scope ? await knownCnpjRoots(this.prisma, scope.spaceId) : [];
    const rows = await searchCnpjBase(this.prisma, {
      cnaes: subclassesOf(criteria.cnaes ?? []),
      anyCnae: criteria.cnaeScope !== "primary",
      state: criteria.state,
      cityKeys: keys(
        [criteria.city, ...(criteria.cities ?? [])].filter((city): city is string => Boolean(city)),
      ),
      excludeCityKeys: keys(criteria.excludeCities),
      districtKeys: keys(criteria.districts),
      excludeDistrictKeys: keys(criteria.excludeDistricts),
      sizes: criteria.sizes ?? [],
      mei: criteria.mei,
      simples: criteria.simples,
      headOffice:
        criteria.branch === "matriz" ? true : criteria.branch === "filial" ? false : undefined,
      openedFrom: criteria.openedFrom,
      openedTo: criteria.openedTo,
      knownRoots,
      limit,
    });
    onStats?.({ returned: rows.length, named: rows.length, inPlace: rows.length });
    return rows.map(companyOfBase);
  }
}
