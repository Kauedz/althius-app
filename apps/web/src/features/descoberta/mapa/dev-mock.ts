import { gridCellDegrees, haversineKm } from "@althius/contracts";
import { distancePointToPolylineKm } from "./geo";
import type {
  CompanyBaseFilter,
  DescobertaAddToListInput,
  DescobertaAddToListOutput,
  DescobertaCompany,
  DescobertaCorridorInput,
  DescobertaCorridorOutput,
  DescobertaGeoCoverageOutput,
  DescobertaListQuotaOutput,
  DescobertaMapAdapter,
  DescobertaMapAggregatesInput,
  DescobertaMapAggregatesOutput,
  DescobertaMapPointsInput,
  DescobertaMapPointsOutput,
  DescobertaRadarInput,
  DescobertaRadarOutput,
} from "./types";

const DEV_UF_COUNTS: ReadonlyArray<{
  state: string;
  count: number;
  lat: number;
  lng: number;
  city: string;
  cityCode: string;
}> = [
  { state: "SP", count: 88_840, lat: -23.5505, lng: -46.6333, city: "São Paulo", cityCode: "7107" },
  {
    state: "MG",
    count: 31_420,
    lat: -19.9167,
    lng: -43.9345,
    city: "Belo Horizonte",
    cityCode: "4123",
  },
  {
    state: "RJ",
    count: 27_910,
    lat: -22.9068,
    lng: -43.1729,
    city: "Rio de Janeiro",
    cityCode: "6001",
  },
  { state: "PR", count: 22_380, lat: -25.4284, lng: -49.2733, city: "Curitiba", cityCode: "7535" },
  {
    state: "RS",
    count: 20_150,
    lat: -30.0346,
    lng: -51.2177,
    city: "Porto Alegre",
    cityCode: "8801",
  },
  {
    state: "SC",
    count: 16_740,
    lat: -27.5954,
    lng: -48.548,
    city: "Florianópolis",
    cityCode: "8105",
  },
  { state: "BA", count: 14_290, lat: -12.9714, lng: -38.5014, city: "Salvador", cityCode: "3849" },
  { state: "GO", count: 10_650, lat: -16.6869, lng: -49.2648, city: "Goiânia", cityCode: "9373" },
  { state: "PE", count: 9_420, lat: -8.0476, lng: -34.877, city: "Recife", cityCode: "2531" },
  { state: "CE", count: 8_870, lat: -3.7319, lng: -38.5267, city: "Fortaleza", cityCode: "1389" },
  { state: "DF", count: 7_980, lat: -15.7975, lng: -47.8919, city: "Brasília", cityCode: "9701" },
  { state: "ES", count: 6_340, lat: -20.3155, lng: -40.3128, city: "Vitória", cityCode: "5705" },
  { state: "MT", count: 5_210, lat: -15.6014, lng: -56.0979, city: "Cuiabá", cityCode: "9067" },
  { state: "PA", count: 4_890, lat: -1.4558, lng: -48.4902, city: "Belém", cityCode: "0427" },
  {
    state: "MS",
    count: 4_120,
    lat: -20.4697,
    lng: -54.6201,
    city: "Campo Grande",
    cityCode: "9051",
  },
  { state: "MA", count: 3_210, lat: -2.5307, lng: -44.3068, city: "São Luís", cityCode: "0921" },
  { state: "RN", count: 2_980, lat: -5.7945, lng: -35.211, city: "Natal", cityCode: "1761" },
  { state: "PB", count: 2_610, lat: -7.1195, lng: -34.845, city: "João Pessoa", cityCode: "2051" },
  { state: "AM", count: 2_490, lat: -3.119, lng: -60.0217, city: "Manaus", cityCode: "0255" },
  { state: "AL", count: 1_940, lat: -9.6498, lng: -35.7089, city: "Maceió", cityCode: "2785" },
  { state: "PI", count: 1_680, lat: -5.0892, lng: -42.8019, city: "Teresina", cityCode: "1219" },
  { state: "SE", count: 1_450, lat: -10.9472, lng: -37.0731, city: "Aracaju", cityCode: "3105" },
  { state: "RO", count: 1_320, lat: -8.7612, lng: -63.9004, city: "Porto Velho", cityCode: "0003" },
  { state: "TO", count: 1_190, lat: -10.1689, lng: -48.3317, city: "Palmas", cityCode: "9733" },
  { state: "AC", count: 520, lat: -9.9754, lng: -67.8249, city: "Rio Branco", cityCode: "0139" },
  { state: "AP", count: 440, lat: 0.0349, lng: -51.0694, city: "Macapá", cityCode: "0605" },
  { state: "RR", count: 380, lat: 2.8235, lng: -60.6758, city: "Boa Vista", cityCode: "0301" },
];

/** Synthetic companies used ONLY in local dev / offline unit tests — never in production builds. */
const DEV_COMPANIES: readonly DescobertaCompany[] = [
  {
    cnpj: "12345678000195",
    root: "12345678",
    legalName: "ALFA CONTABILIDADE E AUDITORIA LTDA",
    tradeName: "Alfa Contabilidade",
    headOffice: true,
    cnae: "6920601",
    cnaeText: "Atividades de contabilidade",
    state: "SP",
    city: "São Paulo",
    cityCode: "7107",
    district: "Bela Vista",
    postalCode: "01310100",
    street: "Avenida Paulista",
    number: "1578",
    openedAt: "2018-04-12",
    capital: 250_000,
    size: "epp",
    simples: true,
    mei: false,
    phone: "(11) 3040-1001",
    emailDomain: "alfacont.example",
    latitude: -23.5614,
    longitude: -46.6559,
    geoPrecision: "cep",
  },
  {
    cnpj: "22345678000196",
    root: "22345678",
    legalName: "BETA CONSULTORIA FISCAL S/S",
    tradeName: "Beta Fiscal",
    headOffice: true,
    cnae: "6920602",
    cnaeText: "Atividades de consultoria e auditoria contábil e tributária",
    state: "SP",
    city: "São Paulo",
    cityCode: "7107",
    district: "Bela Vista",
    postalCode: "01310100",
    street: "Avenida Paulista",
    number: "1578",
    openedAt: "2020-07-02",
    capital: 120_000,
    size: "me",
    simples: true,
    mei: false,
    phone: "(11) 3040-2002",
    emailDomain: "betafiscal.example",
    // Intentionally shares coordinates with Alfa to exercise the "N empresas neste ponto" popover.
    latitude: -23.5614,
    longitude: -46.6559,
    geoPrecision: "cep",
  },
  {
    cnpj: "32345678000197",
    root: "32345678",
    legalName: "GAMA TECNOLOGIA EM LOGISTICA LTDA",
    tradeName: "Gama Logística",
    headOffice: true,
    cnae: "6201501",
    cnaeText: "Desenvolvimento de programas de computador sob encomenda",
    state: "SP",
    city: "São Paulo",
    cityCode: "7107",
    district: "Itaim Bibi",
    postalCode: "04538132",
    street: "Avenida Brigadeiro Faria Lima",
    number: "3477",
    openedAt: "2019-11-15",
    capital: 850_000,
    size: "demais",
    simples: false,
    mei: false,
    phone: "(11) 3040-3003",
    emailDomain: "gamalog.example",
    latitude: -23.5868,
    longitude: -46.6822,
    geoPrecision: "cep",
  },
  {
    cnpj: "42345678000198",
    root: "42345678",
    legalName: "DELTA ENGENHARIA INDUSTRIAL LTDA",
    tradeName: "Delta Engenharia",
    headOffice: true,
    cnae: "7112000",
    cnaeText: "Serviços de engenharia",
    state: "SP",
    city: "São Paulo",
    cityCode: "7107",
    district: "Pinheiros",
    postalCode: "05422001",
    street: "Rua dos Pinheiros",
    number: "870",
    openedAt: "2015-03-20",
    capital: 1_500_000,
    size: "demais",
    simples: false,
    mei: false,
    phone: "(11) 3040-4004",
    emailDomain: "deltaeng.example",
    latitude: -23.5673,
    longitude: -46.6904,
    geoPrecision: "cep",
  },
  {
    cnpj: "52345678000199",
    root: "52345678",
    legalName: "EPSILON CLINICA ODONTOLOGICA LTDA",
    tradeName: "Clínica Epsilon",
    headOffice: true,
    cnae: "8630504",
    cnaeText: "Atividade odontológica",
    state: "SP",
    city: "São Paulo",
    cityCode: "7107",
    district: "Jardins",
    postalCode: "01415000",
    street: "Rua Bela Cintra",
    number: "1120",
    openedAt: "2021-02-10",
    capital: 90_000,
    size: "me",
    simples: true,
    mei: false,
    phone: "(11) 3040-5005",
    emailDomain: null,
    latitude: -23.5582,
    longitude: -46.6634,
    geoPrecision: "cep",
  },
  {
    cnpj: "62345678000100",
    root: "62345678",
    legalName: "ZETA DISTRIBUIDORA DE ALIMENTOS LTDA",
    tradeName: "Zeta Alimentos",
    headOffice: true,
    cnae: "4639701",
    cnaeText: "Comércio atacadista de produtos alimentícios em geral",
    state: "SP",
    city: "Campinas",
    cityCode: "6291",
    district: "Cambuí",
    postalCode: "13025001",
    street: "Avenida Coronel Silva Teles",
    number: "410",
    openedAt: "2017-09-05",
    capital: 600_000,
    size: "epp",
    simples: false,
    mei: false,
    phone: "(19) 3251-6006",
    emailDomain: "zeta.example",
    latitude: -22.8955,
    longitude: -47.0548,
    geoPrecision: "cep",
  },
];

function matchesFilters(
  company: DescobertaCompany,
  filters?: Pick<CompanyBaseFilter, "state" | "states" | "cnaes">,
): boolean {
  if (!filters) return true;
  const states = new Set<string>([
    ...(filters.states ?? []),
    ...(filters.state ? [filters.state] : []),
  ]);
  if (states.size > 0 && !states.has(company.state)) return false;
  if (filters.cnaes && filters.cnaes.length > 0) {
    const ok = filters.cnaes.some((prefix) => company.cnae.startsWith(prefix));
    if (!ok) return false;
  }
  return true;
}

/**
 * Deterministic local dev/test mock adapter implementing `DescobertaMapAdapter`.
 * Guarded so production builds never instantiate or bundle synthetic data.
 */
export function createDevMockDescobertaMapAdapter(
  companies: readonly DescobertaCompany[] = DEV_COMPANIES,
): DescobertaMapAdapter {
  let quotaUsed = 0;
  return {
    async mapAggregates(
      input: DescobertaMapAggregatesInput,
    ): Promise<DescobertaMapAggregatesOutput> {
      const statesFilter = new Set<string>([
        ...(input.filters?.states ?? []),
        ...(input.filters?.state ? [input.filters.state] : []),
      ]);
      const filteredUfs =
        statesFilter.size > 0
          ? DEV_UF_COUNTS.filter((row) => statesFilter.has(row.state))
          : DEV_UF_COUNTS;

      if (input.level === "uf") {
        return {
          level: "uf",
          geoPrecision: "cep",
          buckets: filteredUfs.map((row) => ({ state: row.state, count: row.count })),
        };
      }
      if (input.level === "municipality") {
        return {
          level: "municipality",
          geoPrecision: "cep",
          buckets: filteredUfs
            .filter((row) => {
              if (!input.bbox) return true;
              return (
                row.lat >= input.bbox.south &&
                row.lat <= input.bbox.north &&
                row.lng >= input.bbox.west &&
                row.lng <= input.bbox.east
              );
            })
            .map((row) => ({
              state: row.state,
              city: row.city,
              cityCode: row.cityCode,
              latitude: row.lat,
              longitude: row.lng,
              count: Math.round(row.count * 0.42),
            })),
        };
      }

      const zoom = input.zoom ?? 8;
      const cellDegrees = gridCellDegrees(zoom);
      const buckets = filteredUfs
        .filter((row) => {
          if (!input.bbox) return true;
          return (
            row.lat >= input.bbox.south &&
            row.lat <= input.bbox.north &&
            row.lng >= input.bbox.west &&
            row.lng <= input.bbox.east
          );
        })
        .map((row) => ({
          latitude: row.lat,
          longitude: row.lng,
          count: row.count,
        }));
      return {
        level: "grid",
        cellDegrees,
        geoPrecision: "cep",
        buckets,
      };
    },

    async mapPoints(input: DescobertaMapPointsInput): Promise<DescobertaMapPointsOutput> {
      const items = companies
        .filter((company) => {
          if (company.latitude === null || company.longitude === null) return false;
          if (!matchesFilters(company, input.filters)) return false;
          return (
            company.latitude >= input.bbox.south &&
            company.latitude <= input.bbox.north &&
            company.longitude >= input.bbox.west &&
            company.longitude <= input.bbox.east
          );
        })
        .slice(0, input.limit ?? 500);
      return { items, truncated: false, geoPrecision: "cep" };
    },

    async radar(input: DescobertaRadarInput): Promise<DescobertaRadarOutput> {
      const nearest = companies
        .filter((company) => company.latitude !== null && company.longitude !== null)
        .filter((company) => matchesFilters(company, input.filters))
        .map((company) => ({
          ...company,
          distanceKm: haversineKm(
            input.latitude,
            input.longitude,
            company.latitude!,
            company.longitude!,
          ),
        }))
        .filter((company) => company.distanceKm <= input.radiusKm)
        .sort((a, b) => a.distanceKm - b.distanceKm);

      return {
        count: nearest.length,
        countIsExact: true,
        nearest: nearest.slice(0, input.limit ?? 20),
        geoPrecision: "cep",
      };
    },

    async geoCoverage(): Promise<DescobertaGeoCoverageOutput> {
      return {
        establishments: 28_654_370,
        withCep: 28_573_770,
        missingCep: 76_440,
        distinctCep: 1_158_188,
        withCityGeo: 28_600_000,
        withCepCentroid: 28_510_000,
        placeable: 28_600_000,
        cityGeoRows: 5_570,
        cepGeoRows: 1_158_188,
        currentPrecision: "cep",
        exact: true,
      };
    },

    async corridor(input: DescobertaCorridorInput): Promise<DescobertaCorridorOutput> {
      const corridorKm = input.corridorKm ?? 1.5;
      const limit = input.limit ?? 200;
      const matches = companies
        .filter((company) => company.latitude !== null && company.longitude !== null)
        .map((company) => ({
          ...company,
          distanceToRouteKm: distancePointToPolylineKm(
            company.latitude!,
            company.longitude!,
            input.path,
          ),
        }))
        .filter((company) => company.distanceToRouteKm <= corridorKm)
        .sort((a, b) => a.distanceToRouteKm - b.distanceToRouteKm);
      return {
        items: matches.slice(0, limit),
        truncated: matches.length > limit,
        geoPrecision: "cep",
      };
    },

    async listQuota(): Promise<DescobertaListQuotaOutput> {
      return {
        monthlyQuota: 1_000,
        used: quotaUsed,
        remaining: Math.max(0, 1_000 - quotaUsed),
        resetsAt: "2026-12-01T03:00:00.000Z",
      };
    },

    async addToList(input: DescobertaAddToListInput): Promise<DescobertaAddToListOutput> {
      const requested = input.max;
      const remaining = Math.max(0, 1_000 - quotaUsed);
      const added = Math.min(requested, remaining);
      quotaUsed += added;
      return {
        requested,
        added,
        alreadyInAccounts: 0,
        skipped: 0,
        overQuota: requested - added,
        remainingQuota: Math.max(0, 1_000 - quotaUsed),
        monthlyQuota: 1_000,
        resetsAt: "2026-12-01T03:00:00.000Z",
      };
    },
  };
}
