import * as z from "zod";
import { BRAZIL_STATES } from "./brazil-states-list.js";
import { CNAE_DIVISION_NAMES, searchCnaes } from "./cnae-catalog.js";
import { CompanySizeSchema } from "./discovery.js";

/** A north-south, west-east box in WGS84. Crossing the antimeridian is not accepted. */
export const BBoxSchema = z
  .object({
    south: z.number().min(-90).max(90),
    west: z.number().min(-180).max(180),
    north: z.number().min(-90).max(90),
    east: z.number().min(-180).max(180),
  })
  .refine((box) => box.south < box.north && box.west < box.east, {
    message: "south must be less than north, and west less than east.",
  });
export type BBox = z.infer<typeof BBoxSchema>;

const digitsCnpj = z
  .string()
  .trim()
  .transform((value) => value.replace(/\D/g, ""))
  .pipe(z.string().regex(/^\d{8}$|^\d{14}$/));

const digitsCep = z
  .string()
  .trim()
  .transform((value) => value.replace(/\D/g, ""))
  .pipe(z.string().regex(/^\d{8}$/));

/**
 * Filters the preloaded company base accepts. Every field is optional; an empty object is a valid search
 * (newest active establishments first). Live signals are not applied here — use discovery rounds for those.
 */
/**
 * How popular a company's domain is, from the open Tranco and Cloudflare Radar rankings (no real traffic is free):
 * the top 10 thousand, 100 thousand or one million, or not ranked at all, which is most small companies.
 */
export const TRAFFIC_BANDS = ["top10k", "top100k", "top1m", "unranked"] as const;
export const TrafficBandSchema = z.enum(TRAFFIC_BANDS);
export type TrafficBand = z.infer<typeof TrafficBandSchema>;

/** The technologies read from a company's homepage, a fixed catalog. */
export const WEB_TECHS = [
  "shopify",
  "wordpress",
  "wix",
  "nuvemshop",
  "rdstation",
  "metaPixel",
  "gtm",
  "ga",
  "whatsapp",
] as const;
export const WebTechSchema = z.enum(WEB_TECHS);
export type WebTech = z.infer<typeof WebTechSchema>;

export const CompanyBaseFilterSchema = z.object({
  query: z.string().trim().max(300).optional(),
  cnaes: z
    .array(
      z
        .string()
        .trim()
        .transform((value) => value.replace(/\D/g, ""))
        .pipe(z.string().regex(/^\d{2,7}$/)),
    )
    .max(25)
    .optional(),
  cnaeScope: z.enum(["primary", "any"]).optional(),
  state: z.string().trim().length(2).toUpperCase().optional(),
  states: z.array(z.string().trim().length(2).toUpperCase()).max(27).optional(),
  city: z.string().trim().max(100).optional(),
  cities: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  districts: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  excludeCities: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  excludeDistricts: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  postalCodes: z.array(digitsCep).max(50).optional(),
  legalNatureKind: z.enum(["privada", "publica", "sem_fins_lucrativos"]).optional(),
  situations: z.array(z.string().trim().min(1).max(2)).max(6).optional(),
  cnpjs: z.array(digitsCnpj).max(200).optional(),
  names: z.array(z.string().trim().min(2).max(120)).max(50).optional(),
  partnerName: z.string().trim().min(2).max(120).optional(),
  partnerQualification: z.string().trim().min(1).max(4).optional(),
  /** Receita age bands ("1".."9") of at least one partner. */
  partnerAgeBands: z.array(z.string().regex(/^\d$/)).max(10).optional(),
  partnerCountMin: z.number().int().nonnegative().optional(),
  partnerCountMax: z.number().int().nonnegative().optional(),
  foreignPartner: z.boolean().optional(),
  branch: z.enum(["matriz", "filial"]).optional(),
  branchCountMin: z.number().int().nonnegative().optional(),
  branchCountMax: z.number().int().nonnegative().optional(),
  openedFrom: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  openedTo: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  capitalMin: z.number().nonnegative().optional(),
  capitalMax: z.number().nonnegative().optional(),
  sizes: z.array(CompanySizeSchema).max(4).optional(),
  simples: z.boolean().optional(),
  mei: z.boolean().optional(),
  employeesMin: z.number().int().nonnegative().optional(),
  employeesMax: z.number().int().nonnegative().optional(),
  simplesAnnex: z.array(z.coerce.number().int().min(1).max(5)).max(5).optional(),
  hasDebt: z.boolean().optional(),
  debtKind: z.enum(["fgts", "previdenciaria", "naoPrevidenciaria"]).optional(),
  debtMin: z.number().nonnegative().optional(),
  importer: z.boolean().optional(),
  exporter: z.boolean().optional(),
  tradeYear: z.number().int().min(1997).max(2100).optional(),
  hasWebsite: z.boolean().optional(),
  hasInstagram: z.boolean().optional(),
  hasLinkedin: z.boolean().optional(),
  hasFacebook: z.boolean().optional(),
  /** The domain's ranking band: any of these (OU). */
  trafficBand: z.array(TrafficBandSchema).min(1).max(TRAFFIC_BANDS.length).optional(),
  /** Technologies found on the homepage: companies using any of these (OU). */
  techs: z.array(WebTechSchema).min(1).max(WEB_TECHS.length).optional(),
  /** Only companies whose homepage has already been analyzed. */
  hasWebsiteSignals: z.boolean().optional(),
  /** At least one of these channels was found for the company (OU). */
  socialAny: z
    .array(z.enum(["website", "instagram", "linkedin", "facebook"]))
    .min(1)
    .max(4)
    .optional(),
  /** Fragment of the company's site or registry e-mail domain, e.g. "acme" or "acme.com.br". */
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .transform((value) =>
      value
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .replace(/\/.*$/, ""),
    )
    .pipe(z.string().min(2).max(120))
    .optional(),
  hasPhone: z.boolean().optional(),
  hasEmailDomain: z.boolean().optional(),
  radiusFromCnpj: z
    .string()
    .trim()
    .transform((value) => value.replace(/\D/g, ""))
    .pipe(z.string().regex(/^\d{14}$/))
    .optional(),
  radiusKm: z.number().positive().max(1000).optional(),
  /** When true, drop companies already in the workspace (candidates, accounts, exclusions). Default false. */
  excludeKnown: z.boolean().optional(),
  /** When true, drop companies already in the workspace's accounts (Minhas Contas). Default false. */
  hideAccounts: z.boolean().optional(),
});
export type CompanyBaseFilter = z.infer<typeof CompanyBaseFilterSchema>;

export const DescobertaSearchInput = z.object({
  filters: CompanyBaseFilterSchema.optional(),
  limit: z.number().int().min(1).max(200).default(50),
  /** Opaque cursor from the previous page's `nextCursor`. */
  cursor: z.string().trim().min(1).max(200).optional(),
});

export const GeoPrecisionSchema = z.enum(["none", "municipality", "cep", "address"]);
export type GeoPrecision = z.infer<typeof GeoPrecisionSchema>;

export const DescobertaCompanySchema = z.object({
  cnpj: z.string(),
  root: z.string(),
  legalName: z.string().nullable(),
  tradeName: z.string().nullable(),
  headOffice: z.boolean(),
  cnae: z.string(),
  cnaeText: z.string().optional(),
  state: z.string(),
  city: z.string(),
  cityCode: z.string(),
  district: z.string().nullable(),
  postalCode: z.string().nullable(),
  street: z.string().nullable(),
  number: z.string().nullable(),
  openedAt: z.string().nullable(),
  capital: z.number().nullable(),
  size: z.string().nullable(),
  simples: z.boolean().nullable(),
  mei: z.boolean().nullable(),
  /**
   * The Receita phone. Masked by the server ("(11) 3456-••••") unless the company is already in the space's accounts;
   * the full number never reaches the browser before that.
   */
  phone: z.string().nullable().optional(),
  /** The corporate e-mail domain, sent only for companies already in the space's accounts. */
  emailDomain: z.string().nullable().optional(),
  /** A preview of the Receita e-mail ("••••@acme.com.br"), for companies not yet in the accounts. */
  emailPreview: z.string().nullable().optional(),
  /** True when phone/e-mail are masked previews. */
  contactMasked: z.boolean().optional(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  geoPrecision: GeoPrecisionSchema,
  employeeBand: z
    .object({
      min: z.number(),
      max: z.number(),
      label: z.string(),
      source: z.literal("estimate-porte"),
    })
    .optional(),
  simplesAnnex: z.number().int().min(1).max(5).optional(),
  debtTotal: z.number().optional(),
  debtFgts: z.number().optional(),
  debtPrevidenciaria: z.number().optional(),
  debtNaoPrevidenciaria: z.number().optional(),
  website: z.string().nullable().optional(),
  instagram: z.string().nullable().optional(),
  linkedin: z.string().nullable().optional(),
  facebook: z.string().nullable().optional(),
  /** The domain's ranking band; absent until the homepage has been analyzed. */
  trafficBand: TrafficBandSchema.nullable().optional(),
  /** The technologies found on the homepage; absent until it has been analyzed. */
  techs: z.array(WebTechSchema).optional(),
  /** True when the company (any branch of its CNPJ root) is already one of the workspace's accounts. */
  inAccounts: z.boolean().optional(),
});
export type DescobertaCompany = z.infer<typeof DescobertaCompanySchema>;

export const DescobertaSearchOutput = z.object({
  items: z.array(DescobertaCompanySchema),
  nextCursor: z.string().nullable(),
  /** Present when the count finished in time; omitted when it was too slow. */
  total: z.number().int().nonnegative().optional(),
  totalIsExact: z.boolean(),
  /** True when counting stopped at the cap: there are at least `total` companies ("10.000+"). */
  totalIsLowerBound: z.boolean().optional(),
});

export const DescobertaMapAggregatesInput = z.object({
  filters: CompanyBaseFilterSchema.optional(),
  level: z.enum(["uf", "municipality", "grid"]),
  bbox: BBoxSchema.optional(),
  /** Used when `level` is `grid`. Typical map zoom 2–16. */
  zoom: z.number().min(2).max(16).optional(),
});

export const DescobertaMapBucketSchema = z.object({
  count: z.number().int().nonnegative(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  state: z.string().optional(),
  cityCode: z.string().optional(),
  city: z.string().optional(),
});

export const DescobertaMapAggregatesOutput = z.object({
  level: z.enum(["uf", "municipality", "grid"]),
  cellDegrees: z.number().optional(),
  geoPrecision: GeoPrecisionSchema,
  buckets: z.array(DescobertaMapBucketSchema),
});

export const DescobertaMapPointsInput = z.object({
  filters: CompanyBaseFilterSchema.optional(),
  bbox: BBoxSchema,
  limit: z.number().int().min(1).max(2000).default(500),
});

export const DescobertaMapPointsOutput = z.object({
  items: z.array(DescobertaCompanySchema),
  truncated: z.boolean(),
  geoPrecision: GeoPrecisionSchema,
});

export const DescobertaRadarInput = z.object({
  filters: CompanyBaseFilterSchema.optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusKm: z.number().positive().max(1000),
  limit: z.number().int().min(1).max(100).default(20),
});

export const DescobertaRadarOutput = z.object({
  count: z.number().int().nonnegative(),
  countIsExact: z.boolean(),
  nearest: z.array(DescobertaCompanySchema.extend({ distanceKm: z.number().nonnegative() })),
  geoPrecision: GeoPrecisionSchema,
});

/** A driving route as `[longitude, latitude]` pairs, and how far from it a company may be. */
export const DescobertaCorridorInput = z.object({
  filters: CompanyBaseFilterSchema.optional(),
  path: z
    .array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]))
    .min(2)
    .max(5000),
  corridorKm: z.number().min(0.1).max(5).default(1.5),
  limit: z.number().int().min(1).max(500).default(200),
});

export const DescobertaCorridorOutput = z.object({
  /** Nearest to the route first. */
  items: z.array(DescobertaCompanySchema.extend({ distanceToRouteKm: z.number().nonnegative() })),
  /** More companies lie in the corridor than `limit`. */
  truncated: z.boolean(),
  geoPrecision: GeoPrecisionSchema,
});

/** The most companies one add to Minhas Contas takes. What it can afford is decided by the credits, not by this. */
export const DESCOBERTA_ADD_BATCH_MAX = 1000;

const cnpj14 = z
  .string()
  .trim()
  .transform((value) => value.replace(/\D/g, ""))
  .pipe(z.string().regex(/^\d{14}$/));

export const DescobertaAddToListSource = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("radar"),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    radiusKm: z.number().positive().max(50),
    filters: CompanyBaseFilterSchema.optional(),
  }),
  z.object({
    kind: z.literal("cnpjs"),
    cnpjs: z.array(cnpj14).min(1).max(DESCOBERTA_ADD_BATCH_MAX),
  }),
]);

export const DescobertaAddToListInput = z.object({
  source: DescobertaAddToListSource,
  /** At most this many companies; the server also stops when the credits run out. */
  max: z.number().int().min(1).max(DESCOBERTA_ADD_BATCH_MAX),
});

/** The credits a workspace has to bring companies into Minhas Contas (one credit each). */
export const DescobertaListQuotaOutput = z.object({
  /** The monthly allowance of credits, which renews and does not accumulate. */
  monthlyQuota: z.number().int().nonnegative(),
  /** Credits of the monthly allowance already spent this month. */
  used: z.number().int().nonnegative(),
  /** Credits left to spend now: the month's remainder plus top-ups. */
  remaining: z.number().int().nonnegative(),
  /** ISO instant when the monthly allowance starts again. */
  resetsAt: z.string(),
});

export const DescobertaAddToListOutput = z.object({
  /** Companies the source offered, up to `max`. */
  requested: z.number().int().nonnegative(),
  /** Companies that became accounts (Minhas Contas) now; each one cost a credit. */
  added: z.number().int().nonnegative(),
  /** Already in Minhas Contas: not added again and not counted. */
  alreadyInAccounts: z.number().int().nonnegative().default(0),
  /** Excluded, dismissed recently, not found, or failed. */
  skipped: z.number().int().nonnegative(),
  /** Left out because the credits ran out. */
  overQuota: z.number().int().nonnegative(),
  /** Credits left after this add. */
  remainingQuota: z.number().int().nonnegative(),
  /** The monthly allowance of credits. */
  monthlyQuota: z.number().int().nonnegative(),
  resetsAt: z.string(),
});

/** Receita age bands of a partner, as the Socios file codes them. */
export const RECEITA_AGE_BANDS: Readonly<Record<string, string>> = {
  "1": "0-12",
  "2": "13-20",
  "3": "21-30",
  "4": "31-40",
  "5": "41-50",
  "6": "51-60",
  "7": "61-70",
  "8": "71-80",
  "9": "80+",
};

export const DescobertaPeopleInput = z.object({
  /** The company filters; people are the partners of the companies they keep. */
  filters: CompanyBaseFilterSchema.optional(),
  qualifications: z.array(z.string().trim().min(1).max(4)).max(30).optional(),
  ageBands: z.array(z.string().regex(/^\d$/)).max(10).optional(),
  /** A person's name, words in any order ("maria silva" finds MARIA DA SILVA); the last word may be partial. */
  name: z.string().trim().max(120).optional(),
  /** Companies per page; each brings all its matching partners. */
  limit: z.number().int().min(1).max(100).default(25),
  cursor: z.string().max(400).optional(),
});

export const DescobertaPersonSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** 1 company, 2 person, 3 foreigner, as the Receita codes it. */
  kind: z.string(),
  qualification: z.string().nullable(),
  qualificationText: z.string().nullable(),
  ageBand: z.string().nullable(),
  enteredAt: z.string().nullable(),
  /** CPF/CNPJ exactly as the Receita publishes it (a CPF comes masked). */
  document: z.string().nullable(),
  company: z.object({
    cnpj: z.string(),
    root: z.string(),
    name: z.string(),
    city: z.string(),
    state: z.string(),
    inAccounts: z.boolean(),
  }),
});
export type DescobertaPerson = z.infer<typeof DescobertaPersonSchema>;

export const DescobertaPeopleOutput = z.object({
  items: z.array(DescobertaPersonSchema),
  /** Companies on this page (people are grouped by company). */
  companies: z.number().int().nonnegative(),
  nextCursor: z.string().nullable(),
});

export const DescobertaGeoCoverageOutput = z.object({
  establishments: z.number().int().nonnegative(),
  withCep: z.number().int().nonnegative(),
  missingCep: z.number().int().nonnegative(),
  distinctCep: z.number().int().nonnegative(),
  withCityGeo: z.number().int().nonnegative(),
  withCepCentroid: z.number().int().nonnegative(),
  placeable: z.number().int().nonnegative(),
  cityGeoRows: z.number().int().nonnegative(),
  cepGeoRows: z.number().int().nonnegative(),
  /** Best precision currently available for a typical row. */
  currentPrecision: GeoPrecisionSchema,
  /** False when a full table scan timed out and some counts are estimates. */
  exact: z.boolean(),
});

export const DescobertaFilterOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
  count: z.number().int().nonnegative().optional(),
});

export const DescobertaFilterFieldSchema = z.object({
  id: z.string(),
  type: z.enum([
    "enum",
    "boolean",
    "number",
    "number_range",
    "text",
    "text_list",
    "cnpj_list",
    "cnae_multi",
    "city_multi",
    "district_multi",
    "date",
    "date_range",
    "cep_list",
  ]),
  label: z.string(),
  description: z.string().optional(),
  source: z.string(),
  badge: z.enum(["estimado"]).optional(),
  options: z.array(DescobertaFilterOptionSchema).optional(),
  /** When options are large, load them from `descoberta/options`. */
  optionsField: z.enum(["cities", "cnaes", "legalNatures", "partnerQualifications"]).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  unavailable: z.boolean().optional(),
  reason: z.string().optional(),
});

export const DescobertaFilterGroupSchema = z.object({
  id: z.string(),
  label: z.string(),
  source: z.string(),
  badge: z.enum(["estimado"]).optional(),
  unavailable: z.boolean().optional(),
  reason: z.string().optional(),
  fields: z.array(DescobertaFilterFieldSchema),
});

export const DescobertaDatasetSchema = z.object({
  dataset: z.string(),
  period: z.string().nullable(),
  rows: z.number().int().nonnegative(),
  finishedAt: z.string().datetime().nullable(),
  notes: z.string().nullable().optional(),
});

export const DescobertaCatalogOutput = z.object({
  groups: z.array(DescobertaFilterGroupSchema),
  datasets: z.array(DescobertaDatasetSchema),
});

export const DescobertaOptionsInput = z.object({
  field: z.enum(["cities", "cnaes", "legalNatures", "partnerQualifications"]),
  state: z.string().trim().length(2).toUpperCase().optional(),
  query: z.string().trim().max(80).optional(),
  limit: z.number().int().min(1).max(500).default(50),
});

export const DescobertaOptionsOutput = z.object({
  field: z.enum(["cities", "cnaes", "legalNatures", "partnerQualifications"]),
  options: z.array(DescobertaFilterOptionSchema),
});

/**
 * Grid cell size in degrees for a map zoom. At zoom z the world is 2^z tiles; one cell is one tile of longitude.
 */
export function gridCellDegrees(zoom: number): number {
  const z = Math.max(2, Math.min(16, Math.round(zoom)));
  return 360 / 2 ** z;
}

/** Great-circle distance in kilometres (WGS84 sphere, 6371 km). */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const field = (
  id: string,
  type: z.infer<typeof DescobertaFilterFieldSchema>["type"],
  label: string,
  source: string,
  extra: Partial<z.infer<typeof DescobertaFilterFieldSchema>> = {},
): z.infer<typeof DescobertaFilterFieldSchema> => ({ id, type, label, source, ...extra });

/** The static filter catalog the Descoberta UI should render. Dataset freshness is filled in by the API. */
export function descobertaCatalog(
  datasets: z.infer<typeof DescobertaDatasetSchema>[] = [],
): z.infer<typeof DescobertaCatalogOutput> {
  const receita = "Receita Federal";
  const states = BRAZIL_STATES.map((item) => ({
    value: item.code,
    label: `${item.name} (${item.code})`,
  }));
  const divisions = Object.entries(CNAE_DIVISION_NAMES).map(([value, label]) => ({
    value,
    label: `${value} — ${label}`,
  }));
  return {
    datasets,
    groups: [
      {
        id: "activity",
        label: "Activity",
        source: receita,
        fields: [
          field("cnaes", "cnae_multi", "CNAE", receita, {
            description:
              "Subclass or a prefix (division/group/class). Expanded to subclasses on the server.",
            optionsField: "cnaes",
            options: divisions,
          }),
          field("cnaeScope", "enum", "CNAE scope", receita, {
            options: [
              { value: "primary", label: "Primary only" },
              { value: "any", label: "Primary or secondary" },
            ],
          }),
        ],
      },
      {
        id: "location",
        label: "Location",
        source: receita,
        fields: [
          field("states", "enum", "States", receita, { options: states }),
          field("cities", "city_multi", "Municipalities", receita, {
            description: "Name, or 'Name - UF'. Options load per state via descoberta/options.",
            optionsField: "cities",
          }),
          field("districts", "district_multi", "Neighborhoods", receita),
          field("excludeCities", "city_multi", "Exclude municipalities", receita),
          field("excludeDistricts", "district_multi", "Exclude neighborhoods", receita),
          field("postalCodes", "cep_list", "CEP", receita),
          field("radiusFromCnpj", "text", "Radius from a CNPJ", receita, {
            description:
              "14-digit CNPJ whose point (CEP centroid, else municipality) is the centre.",
          }),
          field("radiusKm", "number", "Radius (km)", receita, { min: 0, max: 1000 }),
        ],
      },
      {
        id: "cadastral",
        label: "Cadastral",
        source: receita,
        fields: [
          field("legalNatureKind", "enum", "Legal nature", receita, {
            options: [
              { value: "privada", label: "Private" },
              { value: "publica", label: "Public" },
              { value: "sem_fins_lucrativos", label: "Non-profit" },
            ],
          }),
          field("situations", "enum", "Situation", receita, {
            description: "The imported base holds active establishments (02) only.",
            options: [{ value: "02", label: "Active (02)" }],
          }),
          field("branch", "enum", "Office", receita, {
            options: [
              { value: "matriz", label: "Head office" },
              { value: "filial", label: "Branch" },
            ],
          }),
          field("branchCountMin", "number_range", "Number of branches", receita, { min: 0 }),
          field("openedFrom", "date_range", "Opened on", receita),
          field("cnpjs", "cnpj_list", "CNPJ or root", receita),
          field("names", "text_list", "Company name", receita),
          field("capitalMin", "number_range", "Share capital (R$)", receita, { min: 0 }),
          field("sizes", "enum", "Size (porte)", receita, {
            options: [
              { value: "mei", label: "MEI" },
              { value: "me", label: "Micro (ME)" },
              { value: "epp", label: "Small (EPP)" },
              { value: "demais", label: "Other" },
            ],
          }),
          field("simples", "boolean", "Simples Nacional", receita),
          field("mei", "boolean", "MEI", receita),
        ],
      },
      {
        id: "partners",
        label: "Partners",
        source: receita,
        fields: [
          field("partnerName", "text", "Partner name", receita),
          field("partnerQualification", "enum", "Partner qualification", receita, {
            optionsField: "partnerQualifications",
          }),
          field("partnerCountMin", "number_range", "Number of partners", receita, { min: 0 }),
          field("foreignPartner", "boolean", "Has a foreign partner", receita),
        ],
      },
      {
        id: "estimates",
        label: "Estimates",
        source: "estimate-porte / estimate-cnae",
        badge: "estimado",
        fields: [
          field("employeesMin", "number_range", "Employees (estimated band)", "estimate-porte", {
            badge: "estimado",
            description: "Inferred from porte and CNAE (IBGE size classes). Unknown porte is kept.",
          }),
          field("simplesAnnex", "enum", "Simples annex (estimated)", "estimate-cnae", {
            badge: "estimado",
            options: [
              { value: "1", label: "Annex I — trade" },
              { value: "2", label: "Annex II — industry" },
              { value: "3", label: "Annex III — services" },
              { value: "4", label: "Annex IV — construction, security, cleaning" },
              { value: "5", label: "Annex V — intellectual services" },
            ],
          }),
        ],
      },
      {
        id: "debts",
        label: "Active debt (PGFN)",
        source: "PGFN",
        fields: [
          field("hasDebt", "boolean", "Has open debt", "PGFN"),
          field("debtKind", "enum", "Debt kind", "PGFN", {
            options: [
              { value: "fgts", label: "FGTS" },
              { value: "previdenciaria", label: "Social security" },
              { value: "naoPrevidenciaria", label: "Non-social-security (SIDA)" },
            ],
          }),
          field("debtMin", "number", "Minimum debt (R$)", "PGFN", { min: 0 }),
        ],
      },
      {
        id: "trade",
        label: "Foreign trade",
        source: "MDIC / Siscomex",
        unavailable: true,
        reason:
          "The official MDIC importer/exporter list was discontinued in 2023 for tax secrecy. The filter is reserved; results stay empty until an official source exists.",
        fields: [
          field("importer", "boolean", "Importer", "MDIC", {
            unavailable: true,
            reason: "Official list discontinued in 2023.",
          }),
          field("exporter", "boolean", "Exporter", "MDIC", {
            unavailable: true,
            reason: "Official list discontinued in 2023.",
          }),
          field("tradeYear", "number", "Trade year", "MDIC", { min: 1997, unavailable: true }),
        ],
      },
      {
        id: "digital",
        label: "Digital presence",
        source: "enrichment (SearXNG / Firecrawl)",
        fields: [
          field("hasWebsite", "boolean", "Has a website", "enrichment"),
          field("hasInstagram", "boolean", "Has Instagram", "enrichment"),
          field("hasLinkedin", "boolean", "Has LinkedIn", "enrichment"),
          field("hasFacebook", "boolean", "Has Facebook", "enrichment"),
          field("trafficBand", "enum", "Site audience", "Tranco / Cloudflare Radar", {
            options: [
              { value: "top10k", label: "Top 10 thousand" },
              { value: "top100k", label: "Top 100 thousand" },
              { value: "top1m", label: "Top 1 million" },
              { value: "unranked", label: "Not ranked" },
            ],
          }),
          field("techs", "enum", "Site technologies", "Homepage", {
            options: [
              { value: "shopify", label: "Shopify" },
              { value: "wordpress", label: "WordPress" },
              { value: "wix", label: "Wix" },
              { value: "nuvemshop", label: "Nuvemshop" },
              { value: "rdstation", label: "RD Station" },
              { value: "metaPixel", label: "Meta Pixel" },
              { value: "gtm", label: "Google Tag Manager" },
              { value: "ga", label: "Google Analytics" },
              { value: "whatsapp", label: "WhatsApp" },
            ],
          }),
          field("hasWebsiteSignals", "boolean", "Site already analyzed", "Homepage"),
          field("hasPhone", "boolean", "Has a phone in the registry", receita),
          field("hasEmailDomain", "boolean", "Has a corporate e-mail domain", receita),
        ],
      },
    ],
  };
}

/** Search CNAE subclasses for the options endpoint. */
export function descobertaCnaeOptions(query: string | undefined, limit: number) {
  if (!query?.trim()) {
    return Object.entries(CNAE_DIVISION_NAMES)
      .slice(0, limit)
      .map(([value, label]) => ({ value, label: `${value} — ${label}` }));
  }
  return searchCnaes(query, limit).map((item) => ({
    value: item.code,
    label: `${item.code} — ${item.description}`,
  }));
}

/** Companies whose site and social profiles the server should look up (free search, no paid provider). */
export const DescobertaEnqueueEnrichmentInput = z.object({
  cnpjs: z
    .array(
      z
        .string()
        .trim()
        .regex(/^\d{14}$/),
    )
    .min(1)
    .max(200),
});

export const DescobertaEnqueueEnrichmentOutput = z.object({
  /** Newly queued or moved to the front of the queue. */
  queued: z.number().int().nonnegative(),
  /** Already in the queue, being looked up, or looked up in the last 7 days. */
  skipped: z.number().int().nonnegative(),
});

/** "(11) 3456-••••": the DDD and the first digits of a Receita phone, the rest hidden. */
export function maskReceitaPhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 8) return digits ? "••••" : null;
  const ddd = digits.length >= 10 ? digits.slice(0, 2) : "";
  const local = ddd ? digits.slice(2) : digits;
  const head = local.slice(0, local.length - 4);
  return `${ddd ? `(${ddd}) ` : ""}${head}-••••`;
}

/** "••••@acme.com.br": the base keeps only the corporate domain of a Receita e-mail, so the preview shows that. */
export function receitaEmailPreview(domain: string | null | undefined): string | null {
  const clean = (domain ?? "").trim().toLowerCase();
  return clean ? `••••@${clean}` : null;
}

/**
 * What a Descoberta company may show: Receita phone and e-mail masked unless the company is already in the space's
 * accounts. Applied on the server to every company sent to the browser.
 */
export function withReceitaContactMask<T extends DescobertaCompany>(
  company: T,
  inAccounts: boolean,
): T {
  if (inAccounts) return { ...company, inAccounts: true, contactMasked: false };
  return {
    ...company,
    inAccounts: false,
    phone: maskReceitaPhone(company.phone),
    emailDomain: null,
    emailPreview: receitaEmailPreview(company.emailDomain),
    contactMasked: true,
  };
}

export const DESCOBERTA_TAG_MAX_LENGTH = 60;
export const DESCOBERTA_TAG_BATCH_MAX = 200;

const companyTagSchema = z.string().trim().min(1).max(DESCOBERTA_TAG_MAX_LENGTH);

export const DescobertaTagListInput = z.object({
  cnpjs: z.array(cnpj14).max(500).optional(),
});
export type DescobertaTagListInput = z.input<typeof DescobertaTagListInput>;

export const DescobertaTagListOutput = z.object({
  tagsByCnpj: z.record(z.string(), z.array(z.string())),
  availableTags: z.array(z.string()),
});
export type DescobertaTagListOutput = z.infer<typeof DescobertaTagListOutput>;

export const DescobertaAddTagInput = z.object({
  cnpjs: z.array(cnpj14).min(1).max(DESCOBERTA_TAG_BATCH_MAX),
  tag: companyTagSchema,
});
export type DescobertaAddTagInput = z.input<typeof DescobertaAddTagInput>;

export const DescobertaAddTagOutput = z.object({
  added: z.number().int().nonnegative(),
});
export type DescobertaAddTagOutput = z.infer<typeof DescobertaAddTagOutput>;

export const DescobertaRemoveTagInput = z.object({
  cnpj: cnpj14,
  tag: companyTagSchema,
});
export type DescobertaRemoveTagInput = z.input<typeof DescobertaRemoveTagInput>;

export const DescobertaRemoveTagOutput = z.object({
  removed: z.number().int().nonnegative(),
});
export type DescobertaRemoveTagOutput = z.infer<typeof DescobertaRemoveTagOutput>;

/** The workspace's tags with how many companies each holds, and the companies under one tag (the first when none is asked for). */
export const DescobertaTaggedInput = z.object({
  tag: companyTagSchema.optional(),
});
export type DescobertaTaggedInput = z.input<typeof DescobertaTaggedInput>;

export const DescobertaTaggedOutput = z.object({
  tags: z.array(z.object({ tag: z.string(), count: z.number().int().nonnegative() })),
  companies: z.array(
    z.object({
      cnpj: z.string(),
      name: z.string(),
      city: z.string(),
      state: z.string(),
    }),
  ),
});
export type DescobertaTaggedOutput = z.infer<typeof DescobertaTaggedOutput>;
