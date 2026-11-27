import { type CompanyBaseFilter, splitCityPlace } from "@althius/contracts";
import { CNAE_SUBCLASSES } from "@althius/contracts/cnae-catalog";
import type { CnpjBaseQuery } from "@althius/db";
import { foldKey } from "./cnpj-base.js";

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

function citiesOf(values: (string | undefined)[]) {
  const named = values.filter((value): value is string => Boolean(value)).map(splitCityPlace);
  return {
    cityKeys: named.filter((city) => !city.state).map((city) => foldKey(city.name)),
    cityPlaces: named.flatMap((city) =>
      city.state ? [{ key: foldKey(city.name), state: city.state }] : [],
    ),
  };
}

/** Turns a Descoberta filter body into the shared company-base query. */
export function companyBaseQueryOf(
  filters: CompanyBaseFilter | undefined,
  options: { knownRoots: string[]; limit: number },
): CnpjBaseQuery {
  const criteria = filters ?? {};
  const branch = criteria.branch;
  return {
    cnaes: subclassesOf(criteria.cnaes ?? []),
    anyCnae: criteria.cnaeScope !== "primary",
    state: criteria.state,
    states: criteria.states,
    ...citiesOf([criteria.city, ...(criteria.cities ?? [])]),
    excludeCityKeys: keys(criteria.excludeCities?.map((city) => splitCityPlace(city).name)),
    districtKeys: keys(criteria.districts),
    excludeDistrictKeys: keys(criteria.excludeDistricts),
    postalCodes: criteria.postalCodes,
    sizes: criteria.sizes ?? [],
    ...(criteria.capitalMin !== undefined ? { capitalMin: criteria.capitalMin } : {}),
    ...(criteria.capitalMax !== undefined ? { capitalMax: criteria.capitalMax } : {}),
    mei: criteria.mei,
    simples: criteria.simples,
    headOffice: branch === "matriz" ? true : branch === "filial" ? false : undefined,
    ...(criteria.hasPhone ? { hasPhone: true } : {}),
    ...(criteria.hasEmailDomain ? { hasEmailDomain: true } : {}),
    openedFrom: criteria.openedFrom,
    openedTo: criteria.openedTo,
    legalNatureKind: criteria.legalNatureKind,
    situations: criteria.situations,
    cnpjs: criteria.cnpjs,
    nameKeys: criteria.names?.map((name) => foldKey(name)).filter(Boolean),
    partnerNameKey: criteria.partnerName ? foldKey(criteria.partnerName) : undefined,
    partnerQualification: criteria.partnerQualification,
    ...(criteria.partnerAgeBands && criteria.partnerAgeBands.length > 0
      ? { partnerAgeBands: criteria.partnerAgeBands }
      : {}),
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
    hasInstagram: criteria.hasInstagram,
    hasLinkedin: criteria.hasLinkedin,
    hasFacebook: criteria.hasFacebook,
    ...(criteria.socialAny && criteria.socialAny.length > 0
      ? { socialAny: criteria.socialAny }
      : {}),
    ...(criteria.domain ? { domainKey: criteria.domain.toLowerCase() } : {}),
    knownRoots: options.knownRoots,
    limit: options.limit,
  };
}
