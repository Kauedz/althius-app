import type {
  Candidate,
  CompanySize,
  CreateRoundInput,
  DiscoverySegmentId,
  Round,
  TaxRegime,
} from "@althius/contracts";
import { criteriaForSegment, segmentById } from "@althius/contracts";

/**
 * What the person picked on the left of Discovery. The same choices describe the next search and narrow the companies
 * already found, wherever a company says enough to be judged; one that does not say is kept, never hidden.
 */
export type DiscoveryFilters = {
  segment: DiscoverySegmentId | "";
  signal: string;
  roles: string[];
  state: string;
  cities: string[];
  employeesMin?: number | undefined;
  employeesMax?: number | undefined;
  sizes: CompanySize[];
  regimes: TaxRegime[];
  cnaes: string[];
  minRating?: number | undefined;
  hasWebsite: boolean;
  hasPhone: boolean;
};

export const NO_FILTERS: DiscoveryFilters = {
  segment: "",
  signal: "",
  roles: [],
  state: "",
  cities: [],
  sizes: [],
  regimes: [],
  cnaes: [],
  hasWebsite: false,
  hasPhone: false,
};

/** Whether anything was picked. */
export function anyFilter(filters: DiscoveryFilters): boolean {
  return Object.values(filters).some((value) =>
    Array.isArray(value)
      ? value.length > 0
      : value !== undefined && value !== "" && value !== false,
  );
}

/** Whether the choices say what companies to look for: a segment, or a signal with the roles it looks for. */
export function describesSearch(filters: DiscoveryFilters): boolean {
  return (
    Boolean(segmentById(filters.segment)) || (filters.signal !== "" && filters.roles.length > 0)
  );
}

/** The choices as the criteria of a search. */
export function criteriaOf(
  filters: DiscoveryFilters,
  via: "data_service" | "apify" = "data_service",
): CreateRoundInput["criteria"] {
  const segment = segmentById(filters.segment);
  return {
    ...(segment ? criteriaForSegment(segment.id) : {}),
    ...(filters.signal ? { signal: filters.signal, jobRoles: filters.roles } : {}),
    ...(filters.state ? { state: filters.state } : {}),
    ...(filters.cities.length > 0 ? { cities: filters.cities } : {}),
    ...(filters.employeesMin !== undefined ? { employeesMin: filters.employeesMin } : {}),
    ...(filters.employeesMax !== undefined ? { employeesMax: filters.employeesMax } : {}),
    ...(filters.regimes.length > 0 ? { taxRegimes: filters.regimes } : {}),
    ...(filters.sizes.length > 0 ? { sizes: filters.sizes } : {}),
    ...(filters.cnaes.length > 0 ? { cnaes: filters.cnaes } : {}),
    ...(filters.minRating !== undefined ? { minRating: filters.minRating } : {}),
    ...(filters.hasWebsite ? { hasWebsite: true } : {}),
    ...(filters.hasPhone ? { hasPhone: true } : {}),
    ...(via === "apify" ? { via } : {}),
    country: "BR",
  };
}

/** A saved search's criteria back as choices, so opening it shows what it looks for. */
export function filtersOf(criteria: Round["criteria"]): DiscoveryFilters {
  return {
    segment: (segmentById(criteria.segment)?.id ?? "") as DiscoverySegmentId | "",
    signal: criteria.signal ?? "",
    roles: criteria.jobRoles ?? [],
    state: criteria.state ?? "",
    cities: [criteria.city, ...(criteria.cities ?? [])].filter((city): city is string =>
      Boolean(city),
    ),
    employeesMin: criteria.employeesMin,
    employeesMax: criteria.employeesMax,
    sizes: criteria.sizes ?? [],
    regimes: criteria.taxRegimes ?? [],
    cnaes: criteria.cnaes ?? [],
    minRating: criteria.minRating,
    hasWebsite: criteria.hasWebsite ?? false,
    hasPhone: criteria.hasPhone ?? false,
  };
}

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/**
 * Whether a company found fits the choices. What the company does not say keeps it: a lead is never hidden for lacking
 * a fact. A rating, a site and a phone are asked of it only when the person asked for them.
 */
export function fits(candidate: Candidate, filters: DiscoveryFilters): boolean {
  const location = candidate.location;
  const profile = candidate.profile ?? {};
  if (filters.state && location?.state && location.state.toUpperCase() !== filters.state) {
    return false;
  }
  if (
    filters.cities.length > 0 &&
    location?.city &&
    !filters.cities.some((city) => fold(city) === fold(location.city ?? ""))
  ) {
    return false;
  }
  const employees = candidate.employees;
  if (employees != null) {
    if (filters.employeesMin !== undefined && employees < filters.employeesMin) return false;
    if (filters.employeesMax !== undefined && employees > filters.employeesMax) return false;
  }
  if (filters.sizes.length > 0 && profile.size && !filters.sizes.includes(profile.size)) {
    return false;
  }
  if (
    filters.regimes.length > 0 &&
    candidate.taxRegime &&
    !filters.regimes.includes(candidate.taxRegime)
  ) {
    return false;
  }
  if (
    filters.cnaes.length > 0 &&
    profile.cnae &&
    !filters.cnaes.some((code) => profile.cnae?.code.startsWith(code))
  ) {
    return false;
  }
  if (filters.minRating !== undefined && (profile.rating ?? 0) < filters.minRating) return false;
  if (filters.hasWebsite && !candidate.domain) return false;
  if (filters.hasPhone && !profile.phone) return false;
  return true;
}
