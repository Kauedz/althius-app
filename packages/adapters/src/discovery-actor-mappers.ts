import type { AccountLocation, CandidateProfile, Evidence, PostedWithin } from "@althius/contracts";
import {
  BRAZIL_STATES,
  DEFAULT_POSTED_WITHIN,
  normalizeDomain,
  POSTED_WITHIN_DAYS,
} from "@althius/contracts";
import { isoOf } from "./discovery-provider.js";

type Row = Record<string, unknown>;
const FALLBACK_AD_PHRASE = "Anúncio ativo na Meta";

const record = (value: unknown): Row | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;
const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;
const first = (...values: unknown[]) => values.map(text).find((value) => value !== undefined);

/**
 * Domains that never identify the advertiser's or employer's own corporate CNPJ: social networks, chat links,
 * URL shorteners, app stores, link-in-bio services, page builders, marketplaces, and scheduling tools.
 */
export const NOT_OWN_SITE =
  /(^|\.)(facebook|instagram|fb|wa|whatsapp|linktr|linktree|bit|t|lnkd|tinyurl|rebrand|cutt|ow|goo|youtube|youtu|tiktok|t\.me|telegram|api\.whatsapp|l\.instagram|l\.facebook|play\.google|apps\.apple|rds|rdstation|clickpages|leadlovers|hubspotpagebuilder|webflow|wixsite|myshopify|hotmart|kiwify|eduzz|sympla|calendly|typeform|forms\.gle|docs\.google|mercadolivre|shopee|amazon|ifood|bio\.site|beacons|campsite\.bio|carrd|notion)\.(com|me|ee|ly|co|in|gl|gd|is|st|land|io|ai|site)(\.br)?$|(?:^|\.)(?:t\.me|wa\.me|bit\.ly|t\.co|lnkd\.in|youtu\.be|forms\.gle|bio\.site|rds\.land)$/i;

/** Official second-level Registro.br categories that are NOT company names when truncated (e.g. `inf.br`). */
const BR_PUBLIC_SLDS = new Set([
  "adm.br",
  "adv.br",
  "agr.br",
  "am.br",
  "app.br",
  "arq.br",
  "art.br",
  "ato.br",
  "b.br",
  "bio.br",
  "blog.br",
  "bmd.br",
  "cim.br",
  "cng.br",
  "cnt.br",
  "com.br",
  "coop.br",
  "dev.br",
  "ecn.br",
  "eco.br",
  "edu.br",
  "emp.br",
  "eng.br",
  "esp.br",
  "etc.br",
  "eti.br",
  "far.br",
  "flog.br",
  "fm.br",
  "fnd.br",
  "fot.br",
  "fst.br",
  "g12.br",
  "geo.br",
  "ggf.br",
  "gov.br",
  "imb.br",
  "ind.br",
  "inf.br",
  "jor.br",
  "jus.br",
  "leg.br",
  "lel.br",
  "mat.br",
  "med.br",
  "mil.br",
  "mp.br",
  "mus.br",
  "net.br",
  "nom.br",
  "not.br",
  "ntr.br",
  "odo.br",
  "org.br",
  "ppg.br",
  "pro.br",
  "psc.br",
  "psi.br",
  "qsl.br",
  "radio.br",
  "rec.br",
  "slg.br",
  "srv.br",
  "taxi.br",
  "teo.br",
  "tmp.br",
  "trd.br",
  "tur.br",
  "tv.br",
  "vet.br",
  "vlog.br",
  "wiki.br",
  "zlg.br",
]);

/** Validates whether a URL or hostname represents a real corporate domain owned by the company itself. */
export function isOwnCompanyDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const domain = normalizeDomain(raw);
  if (!domain) return null;
  if (BR_PUBLIC_SLDS.has(domain)) return null;
  if (NOT_OWN_SITE.test(domain)) return null;
  if (!domain.includes(".")) return null;
  return domain;
}

const URL_OR_DOMAIN_RE =
  /(?:https?:\/\/[^\s"'<>]+|(?:[a-z0-9-]+\.)+(?:com\.br|net\.br|org\.br|ind\.br|inf\.br|srv\.br|edu\.br|com|io|ai|app|me))/gi;

function extractDomainFromText(value: unknown): string | null {
  const s = text(value);
  if (!s) return null;
  const direct = isOwnCompanyDomain(s);
  if (direct) return direct;
  const matches = s.match(URL_OR_DOMAIN_RE) ?? [];
  for (const token of matches) {
    const own = isOwnCompanyDomain(token);
    if (own) return own;
  }
  return null;
}

export type ScrapedCompanyItem = {
  name: string;
  advertiserKey: string;
  domain?: string;
  domainOrigin: "scraped" | "none";
  country: string;
  phone?: string;
  postalCode?: string;
  city?: string;
  state?: string;
  linkedinUrl?: string;
  cnpjHint?: string;
  employees?: number;
  industry?: string;
  location?: Partial<AccountLocation>;
  profile?: CandidateProfile;
  evidence: Evidence;
};

/** Converts normalized scraped entity back into `FoundCompany` shape for downstream cascade/runners. */
export function scrapedItemToFoundCompany(item: ScrapedCompanyItem) {
  return {
    name: item.name,
    ...(item.domain ? { domain: item.domain } : {}),
    ...(item.industry ? { industry: item.industry } : {}),
    ...(item.city ? { city: item.city } : {}),
    ...(item.state ? { state: item.state } : {}),
    country: item.country,
    ...(item.employees !== undefined ? { employees: item.employees } : {}),
    ...(item.location ? { location: item.location } : {}),
    ...(item.profile || item.phone
      ? {
          profile: {
            ...(item.profile ?? {}),
            ...(item.phone ? { phone: item.phone } : {}),
          },
        }
      : {}),
    evidence: item.evidence,
  };
}

/** Meta Ads mapper handling both `curious_coder` (snake_case) and `apify` (camelCase) schemas. */
export function mapMetaAdsRows(rows: unknown[], signalId: string): ScrapedCompanyItem[] {
  const items: ScrapedCompanyItem[] = [];
  for (const row of rows) {
    const item = record(row);
    if (!item) continue;
    const snapshot = record(item.snapshot);
    const card = record(Array.isArray(snapshot?.cards) ? snapshot.cards[0] : undefined);
    const name = first(snapshot?.page_name, snapshot?.pageName, item.page_name, item.pageName);
    if (!name) continue;
    const headline = first(snapshot?.title, card?.title);
    const archiveId = first(
      item.ad_archive_id,
      item.adArchiveID,
      item.adArchiveId,
      item.archive_id,
    );
    const publishedAt = isoOf(
      item.start_date_formatted ??
        item.startDateFormatted ??
        (typeof item.start_date === "number"
          ? new Date(item.start_date * 1000).toISOString()
          : undefined),
    );
    let domain: string | undefined;
    for (const candidate of [
      snapshot?.link_url,
      snapshot?.linkUrl,
      card?.link_url,
      card?.linkUrl,
      snapshot?.caption,
    ]) {
      const own = extractDomainFromText(candidate);
      if (own) {
        domain = own;
        break;
      }
    }
    const rawTax = first(snapshot?.brazil_tax_id, snapshot?.brazilTaxId, item.brazil_tax_id);
    const taxDigits = rawTax?.replace(/\D/g, "");
    const cnpjHint = taxDigits?.length === 14 ? taxDigits : undefined;
    const pageId = first(
      item.page_id,
      item.pageID,
      item.pageId,
      snapshot?.page_id,
      snapshot?.pageId,
    );

    items.push({
      name,
      advertiserKey: pageId ?? name.toLowerCase(),
      ...(domain ? { domain } : {}),
      domainOrigin: domain ? "scraped" : "none",
      country: "BR",
      ...(cnpjHint ? { cnpjHint } : {}),
      evidence: {
        typeId: signalId,
        phrase: (headline ?? FALLBACK_AD_PHRASE).slice(0, 300),
        source: "anuncios",
        ...(archiveId ? { url: `https://www.facebook.com/ads/library/?id=${archiveId}` } : {}),
        ...(publishedAt ? { publishedAt } : {}),
      },
    });
  }
  return items;
}

/** Generates Brazilian LinkedIn Jobs search URLs pinned to Brazil geoId (`106057199`), never bare `location=Brasil`. */
/** LinkedIn's `f_TPR` for the window: the exact span in seconds, which its search URL takes as is. */
export function linkedinPostedWithin(postedWithin: PostedWithin = DEFAULT_POSTED_WITHIN): string {
  return `r${POSTED_WITHIN_DAYS[postedWithin] * 86_400}`;
}

/**
 * The window for LinkedIn job actors whose date field takes only a day, a week or a month: the narrowest one that
 * still holds the asked window, so no fresh posting is missed and the date cut trims the rest.
 */
export function linkedinActorPostedWithin(
  postedWithin: PostedWithin = DEFAULT_POSTED_WITHIN,
): string {
  const days = POSTED_WITHIN_DAYS[postedWithin];
  if (days <= 1) return "r86400";
  if (days <= 7) return "r604800";
  return "r2592000";
}

export function linkedinJobsSearchUrls(
  roles: readonly string[],
  state?: string,
  postedWithin?: PostedWithin,
): string[] {
  const cleanRoles = roles.map((r) => r.trim()).filter(Boolean);
  if (cleanRoles.length === 0) return [];
  const stateLabel = state ? ` ${state}` : "";
  return cleanRoles.map((role) => {
    const query = new URLSearchParams({
      keywords: `${role}${stateLabel}`.trim(),
      location: "Brazil",
      geoId: "106057199",
      f_TPR: linkedinPostedWithin(postedWithin),
    });
    return `https://www.linkedin.com/jobs/search/?${query.toString()}`;
  });
}

function parseBrStateCode(raw: string | undefined): string | undefined {
  const s = text(raw);
  if (!s) return undefined;
  const upper = s.toUpperCase();
  if (upper.length === 2 && BRAZIL_STATES.some((b) => b.code === upper)) return upper;
  const folded = s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return BRAZIL_STATES.find(
    (b) => b.name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase() === folded,
  )?.code;
}

function parseLinkedinLocation(raw: string | undefined): { city?: string; state?: string } {
  if (!raw) return {};
  const parts = raw
    .split(/[,|-]+/)
    .map((p) => p.trim())
    .filter((p) => p && !/^(brasil|brazil|br|area|region|metropolitan)$/i.test(p));
  let city: string | undefined;
  let state: string | undefined;
  for (const part of parts) {
    const code = parseBrStateCode(part);
    if (code && !state) {
      state = code;
    } else if (!city) {
      city = part;
    }
  }
  return { ...(city ? { city } : {}), ...(state ? { state } : {}) };
}

const FOREIGN_COUNTRY =
  /\b(united states|usa|u\.s\.|estados unidos|eua|canada|mexico|méxico|argentina|chile|colombia|peru|uruguay|paraguay|portugal|spain|españa|espanha|united kingdom|england|uk|germany|deutschland|france|italy|india|ireland|netherlands|australia)\b/i;
const BRAZIL_WORD = /\b(brasil|brazil)\b/i;

/**
 * Whether a job's location is plainly outside Brazil: it names another country, or ends with a two-letter region code
 * that is not a Brazilian state ("Deer Park, TX"). A location that says nothing either way is kept: the search was
 * pinned to Brazil and the registry match drops what has no CNPJ.
 */
export function isForeignJobLocation(raw: string | undefined, countryCode?: string): boolean {
  const code = text(countryCode)?.toUpperCase();
  if (code && code.length === 2 && code !== "BR") return true;
  const location = text(raw);
  if (!location) return false;
  if (BRAZIL_WORD.test(location)) return false;
  if (FOREIGN_COUNTRY.test(location)) return true;
  const tail = location.match(/,\s*([A-Z]{2})\s*$/)?.[1];
  return Boolean(tail && !BRAZIL_STATES.some((b) => b.code === tail));
}

/** LinkedIn Jobs mapper covering `curious_coder`, `valig`, and `bebity` job schemas. */
export function mapLinkedinJobRows(rows: unknown[], signalId: string): ScrapedCompanyItem[] {
  const items: ScrapedCompanyItem[] = [];
  for (const row of rows) {
    const item = record(row);
    if (!item) continue;
    const companyObj = record(item.company);
    const name = first(
      item.companyName,
      item.company_name,
      companyObj?.name,
      typeof item.company === "string" ? item.company : undefined,
    );
    if (!name) continue;
    if (
      isForeignJobLocation(
        first(item.location, item.jobLocation, item.formattedLocation),
        first(item.countryCode, item.country_code),
      )
    )
      continue;
    const title = first(item.title, item.jobTitle, item.name, item.position) ?? "Vaga aberta";
    const domain =
      extractDomainFromText(
        first(item.companyWebsite, item.company_website, companyObj?.website, item.website),
      ) ?? undefined;
    const linkedinUrl = first(
      item.companyLinkedinUrl,
      item.company_linkedin_url,
      companyObj?.linkedinUrl,
      item.companyUrl,
    );
    const parsedLoc = parseLinkedinLocation(first(item.location, item.jobLocation));
    const explicitCity = first(item.city, parsedLoc.city);
    const explicitState = parseBrStateCode(first(item.state)) ?? parsedLoc.state;
    const employeesRaw = item.companyEmployeesCount ?? companyObj?.employeeCount;
    const employees =
      typeof employeesRaw === "number" && Number.isFinite(employeesRaw) && employeesRaw > 0
        ? Math.round(employeesRaw)
        : undefined;
    const industries = Array.isArray(item.industries)
      ? text(item.industries[0])
      : first(item.industries, item.industry);
    const jobUrl = first(item.link, item.jobUrl, item.url, item.applyUrl);
    const publishedAt = isoOf(item.postedAt ?? item.publishedAt ?? item.postedDate);

    items.push({
      name,
      advertiserKey: name.toLowerCase(),
      ...(domain ? { domain } : {}),
      domainOrigin: domain ? "scraped" : "none",
      country: "BR",
      ...(explicitCity ? { city: explicitCity } : {}),
      ...(explicitState ? { state: explicitState } : {}),
      ...(linkedinUrl ? { linkedinUrl } : {}),
      ...(employees !== undefined ? { employees } : {}),
      ...(industries ? { industry: industries } : {}),
      ...(explicitCity || explicitState
        ? {
            location: {
              ...(explicitCity ? { city: explicitCity } : {}),
              ...(explicitState ? { state: explicitState } : {}),
            },
          }
        : {}),
      evidence: {
        typeId: signalId,
        phrase: title.slice(0, 300),
        source: "vagas",
        ...(jobUrl ? { url: jobUrl } : {}),
        ...(publishedAt ? { publishedAt } : {}),
      },
    });
  }
  return items;
}

/** Gupy job boards mapper (`zen-studio~gupy-jobs-scraper` & `latinamericadata~gupy-vagas-brasil`). */
export function mapGupyJobRows(rows: unknown[], signalId: string): ScrapedCompanyItem[] {
  const items: ScrapedCompanyItem[] = [];
  for (const row of rows) {
    const item = record(row);
    if (!item) continue;
    const companyObj = record(item.company);
    const name = first(
      item.companyName,
      item.careerPageName,
      companyObj?.name,
      typeof item.company === "string" ? item.company : undefined,
    );
    if (!name) continue;
    const title = first(item.name, item.title, item.jobTitle) ?? "Vaga aberta";
    const domain =
      extractDomainFromText(
        first(item.companyWebsite, item.careerPageWebsite, item.website, item.domain),
      ) ?? undefined;
    const city = first(item.city, record(item.address)?.city);
    const state =
      parseBrStateCode(first(item.state, record(item.address)?.state)) ?? first(item.state);
    const url = first(item.jobUrl, item.url, item.careerPageUrl);
    const publishedAt = isoOf(item.publishedDate ?? item.publishedAt ?? item.createdAt);

    items.push({
      name,
      advertiserKey: name.toLowerCase(),
      ...(domain ? { domain } : {}),
      domainOrigin: domain ? "scraped" : "none",
      country: "BR",
      ...(city ? { city } : {}),
      ...(state ? { state } : {}),
      ...(city || state
        ? { location: { ...(city ? { city } : {}), ...(state ? { state } : {}) } }
        : {}),
      evidence: {
        typeId: signalId,
        phrase: title.slice(0, 300),
        source: "vagas",
        ...(url ? { url } : {}),
        ...(publishedAt ? { publishedAt } : {}),
      },
    });
  }
  return items;
}

/** Google Maps / Places mapper for `compass~crawler-google-places` & fallback Maps actors. */
export function mapMapsRows(rows: unknown[], signalId = "maps"): ScrapedCompanyItem[] {
  const items: ScrapedCompanyItem[] = [];
  for (const row of rows) {
    const item = record(row);
    if (!item) continue;
    const name = first(item.title, item.name);
    if (!name) continue;
    const domain = extractDomainFromText(first(item.website, item.domain)) ?? undefined;
    const phone = first(item.phoneUnformatted, item.phone);
    const postalCode = first(item.postalCode)?.replace(/\D/g, "");
    const city = first(item.city);
    const state = parseBrStateCode(first(item.state)) ?? first(item.state);
    const street = first(item.street, item.address);
    const category = first(item.categoryName, item.category);
    const mapsUrl = first(item.url);
    const rating = typeof item.totalScore === "number" ? item.totalScore : undefined;
    const reviews =
      typeof item.reviewsCount === "number" ? Math.round(item.reviewsCount) : undefined;

    items.push({
      name,
      advertiserKey: mapsUrl ?? name.toLowerCase(),
      ...(domain ? { domain } : {}),
      domainOrigin: domain ? "scraped" : "none",
      country: "BR",
      ...(phone ? { phone } : {}),
      ...(postalCode?.length === 8 ? { postalCode } : {}),
      ...(city ? { city } : {}),
      ...(state ? { state } : {}),
      location: {
        ...(street ? { street } : {}),
        ...(city ? { city } : {}),
        ...(state ? { state } : {}),
        ...(postalCode?.length === 8 ? { postalCode } : {}),
      },
      profile: {
        ...(phone ? { phone } : {}),
        ...(rating !== undefined ? { rating } : {}),
        ...(reviews !== undefined ? { reviews } : {}),
        ...(category ? { category } : {}),
        ...(mapsUrl ? { mapsUrl } : {}),
      },
      evidence: {
        typeId: signalId,
        phrase: category ? `${name} (${category})` : name,
        source: "maps",
        ...(mapsUrl ? { url: mapsUrl } : {}),
      },
    });
  }
  return items;
}

export type DiscoveryActorMapper = (rows: unknown[], signalId: string) => ScrapedCompanyItem[];

export const DISCOVERY_ACTOR_MAPPERS: Record<string, DiscoveryActorMapper> = {
  meta_ads_curious: mapMetaAdsRows,
  meta_ads_apify: mapMetaAdsRows,
  jobs_linkedin_curious: mapLinkedinJobRows,
  jobs_linkedin_fallback: mapLinkedinJobRows,
  jobs_gupy: mapGupyJobRows,
  maps_compass: mapMapsRows,
};
