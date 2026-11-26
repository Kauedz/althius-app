import { POSTED_WITHIN_DAYS, type PostedWithin } from "@althius/contracts";
import type { FoundCompany } from "./discovery-provider.js";
import { formatCnpj, isBoardTemplateCnpj, stripRepeatedTemplateCnpjs } from "./hiring-company-cnpj.js";
import { extractJobPostingsFromText, isRejectedCompanyName } from "./job-posting-extract.js";
import { fetchSafeWebText } from "./web-ssrf.js";

/** Browser-like UA: Catho and InfoJobs block or thin-out the default Althius UA. */
export const JOB_BOARD_LISTING_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

export type JobBoardListingSource = "catho" | "infojobs";

export type JobBoardListing = {
  url: string;
  title: string;
  company: string;
  city?: string;
  state?: string;
  publishedAt?: string;
  cnpj?: string;
  source: JobBoardListingSource;
};

export type ListingPlace = {
  city?: string;
  state?: string;
  stateName?: string;
};

export type ListingFetch = (
  url: string,
  options: { signal?: AbortSignal },
) => Promise<{ status: number; body: string } | null>;

const CONFIDENTIAL_COMPANY = /confidencial|\*{3,}|n[aã]o informad|sigilosa/i;
const PT_MONTHS: Record<string, number> = {
  jan: 1,
  janeiro: 1,
  fev: 2,
  fevereiro: 2,
  mar: 3,
  marco: 3,
  "março": 3,
  abr: 4,
  abril: 4,
  mai: 5,
  maio: 5,
  jun: 6,
  junho: 6,
  jul: 7,
  julho: 7,
  ago: 8,
  agosto: 8,
  set: 9,
  setembro: 9,
  out: 10,
  outubro: 10,
  nov: 11,
  novembro: 11,
  dez: 12,
  dezembro: 12,
};

export function slugJobBoardPath(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function cathoPlaceSlug(place: ListingPlace): string | undefined {
  const state = place.state?.trim().toUpperCase();
  const city = place.city?.trim() || place.stateName?.trim();
  if (city && state) return `${slugJobBoardPath(city)}-${state.toLowerCase()}`;
  if (city) return slugJobBoardPath(city);
  if (state === "SP") return "sao-paulo-sp";
  if (state === "RJ") return "rio-de-janeiro-rj";
  if (state === "MG") return "belo-horizonte-mg";
  if (state) return state.toLowerCase();
  return undefined;
}

export function infoJobsPlaceSlug(place: ListingPlace): string | undefined {
  const city = place.city?.trim() || place.stateName?.trim();
  if (city) return slugJobBoardPath(city);
  const state = place.state?.trim().toUpperCase();
  if (state === "SP") return "sao-paulo";
  if (state === "RJ") return "rio-de-janeiro";
  if (state === "MG") return "belo-horizonte";
  return undefined;
}

export function cathoListingUrls(role: string, place: ListingPlace, pages = 2): string[] {
  const roleSlug = slugJobBoardPath(role);
  const placeSlug = cathoPlaceSlug(place);
  if (!roleSlug || !placeSlug) return [];
  const urls: string[] = [];
  for (let page = 1; page <= Math.max(1, pages); page += 1) {
    const query = new URLSearchParams({ order: "dataAtualizacao" });
    if (page > 1) query.set("page", String(page));
    urls.push(`https://www.catho.com.br/vagas/${roleSlug}/${placeSlug}/?${query.toString()}`);
  }
  return urls;
}

export function infoJobsListingUrls(role: string, place: ListingPlace, pages = 1): string[] {
  const roleSlug = slugJobBoardPath(role);
  const placeSlug = infoJobsPlaceSlug(place);
  if (!roleSlug || !placeSlug) return [];
  const urls: string[] = [];
  for (let page = 1; page <= Math.max(1, pages); page += 1) {
    const query = new URLSearchParams({ campo: "griddate", orden: "desc" });
    if (page > 1) query.set("pagina", String(page));
    urls.push(`https://www.infojobs.com.br/vagas-de-${roleSlug}-em-${placeSlug}.aspx?${query.toString()}`);
  }
  return urls;
}

export function parseRelativeJobDate(text: string, now: Date): Date | undefined {
  const folded = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!folded) return undefined;
  const today = calendarDay(now);
  if (/\bhoje\b/.test(folded) || folded === "publicada hoje") {
    return atUtcDay(today.year, today.month, today.day);
  }
  if (/\bontem\b/.test(folded)) {
    const y = atUtcDay(today.year, today.month, today.day);
    if (!y) return undefined;
    const previous = new Date(y.getTime() - 86_400_000);
    return atUtcDay(previous.getUTCFullYear(), previous.getUTCMonth() + 1, previous.getUTCDate());
  }
  const iso = folded.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[ t].*)?$/);
  if (iso) return atUtcDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const dmy = folded.match(/\b(?:publicada em\s*)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const yearRaw = dmy[3];
    const year = yearRaw ? (yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw)) : today.year;
    let date = atUtcDay(year, month, day);
    if (date && date.getTime() > now.getTime() + 12 * 86_400_000) {
      date = atUtcDay(year - 1, month, day);
    }
    return date;
  }
  const mon = folded.match(/\b(\d{1,2})\s+(de\s+)?(jan(?:eiro)?|fev(?:ereiro)?|mar(?:co|ço)?|abr(?:il)?|mai(?:o)?|jun(?:ho)?|jul(?:ho)?|ago(?:sto)?|set(?:embro)?|out(?:ubro)?|nov(?:embro)?|dez(?:embro)?)\b/);
  if (mon) {
    const month = PT_MONTHS[mon[3]!.normalize("NFD").replace(/\p{M}/gu, "").slice(0, 3)] ?? PT_MONTHS[mon[3]!];
    if (!month) return undefined;
    let date = atUtcDay(today.year, month, Number(mon[1]));
    if (date && date.getTime() > now.getTime() + 12 * 86_400_000) {
      date = atUtcDay(today.year - 1, month, Number(mon[1]));
    }
    return date;
  }
  return undefined;
}

function calendarDay(now: Date, timeZone = "America/Sao_Paulo"): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const num = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return { year: num("year"), month: num("month"), day: num("day") };
}

function atUtcDay(year: number, month: number, day: number): Date | undefined {
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }
  return date;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16)))
    .replace(/&apos;/gi, "'");
}

function stripTags(value: string): string {
  return decodeEntities(value.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function firstMatch(html: string, pattern: RegExp): string | undefined {
  const match = pattern.exec(html);
  const value = match?.[1]?.trim();
  return value ? decodeEntities(value) : undefined;
}

function cleanCompany(name: string): string | undefined {
  const trimmed = name.replace(/\s+/g, " ").trim();
  if (!trimmed || CONFIDENTIAL_COMPANY.test(trimmed) || isRejectedCompanyName(trimmed)) return undefined;
  return trimmed;
}

export function parseCathoListing(html: string, options: { now?: Date; origin?: string; defaultState?: string } = {}): JobBoardListing[] {
  const now = options.now ?? new Date();
  const origin = options.origin ?? "https://www.catho.com.br";
  const listings: JobBoardListing[] = [];
  const cardRe = /<li\b[^>]*data-offer-item="(\d+)"[^>]*>([\s\S]*?)<\/li>/gi;
  for (const match of html.matchAll(cardRe)) {
    const card = match[2] ?? "";
    const href = firstMatch(card, /href="(\/vagas\/[^"]+\/\d+)"/i);
    if (!href) continue;
    const title =
      firstMatch(card, /<a\b[^>]*title="([^"]+)"[^>]*data-navigation-offer/i) ||
      firstMatch(card, /<h2[^>]*class="title_offer"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
    const companyRaw = firstMatch(card, /<p class="mb-2">\s*<span class="text-12">([\s\S]*?)<\/span>/i);
    const company = companyRaw ? cleanCompany(stripTags(companyRaw)) : undefined;
    if (!title || !company) continue;
    const dateText =
      firstMatch(card, /<span class="tag[^"]*">\s*(Publicada [^<]+)<\/span>/i) ||
      firstMatch(card, />(Publicada (?:Hoje|Ontem|em [^<]+))</i);
    const published = dateText ? parseRelativeJobDate(dateText, now) : undefined;
    const locationText = stripTags(
      firstMatch(card, /(<span class="icon i_job_location"[\s\S]*?<\/p>)/i) ?? "",
    );
    const place = parsePlace(locationText);
    listings.push({
      url: new URL(href, origin).href,
      title: stripTags(title),
      company,
      ...(place.city ? { city: place.city } : {}),
      ...(place.state || options.defaultState ? { state: place.state || options.defaultState } : {}),
      ...(published ? { publishedAt: published.toISOString() } : {}),
      source: "catho",
    });
  }
  return listings;
}

export function parseInfoJobsListing(html: string, options: { now?: Date; origin?: string; defaultState?: string } = {}): JobBoardListing[] {
  const now = options.now ?? new Date();
  const origin = options.origin ?? "https://www.infojobs.com.br";
  const listings: JobBoardListing[] = [];
  const nodeRe = /id="vacancy(\d+)"([^>]*)>([\s\S]*?)(?=id="vacancy\d+"|$)/gi;
  for (const match of html.matchAll(nodeRe)) {
    const card = `${match[2] ?? ""} ${match[3] ?? ""}`;
    const href =
      firstMatch(card, /data-href="(\/vaga-de-[^"]+)"/i) ||
      firstMatch(card, /href="(\/vaga-de-[^"]+)"/i);
    if (!href) continue;
    const title = firstMatch(card, /js_vacancyTitle[^>]*>\s*([\s\S]*?)\s*<\/h2>/i);
    const companyRaw =
      firstMatch(card, /href="[^"]*\/empresa-[^"]+"[^>]*>\s*([\s\S]*?)\s*<\/a>/i) ||
      firstMatch(card, /href="https?:\/\/www\.infojobs\.com\.br\/empresa-[^"]+"[^>]*>\s*([\s\S]*?)\s*<\/a>/i);
    const company = companyRaw ? cleanCompany(stripTags(companyRaw)) : undefined;
    if (!title || !company) continue;
    const dateValue = firstMatch(card, /data-value="(\d{4}[/-]\d{1,2}[/-]\d{1,2}[^"]*)"/i);
    const dateText =
      dateValue || firstMatch(card, /<div class="text-medium small text-nowrap">\s*([^<]+)\s*<\/div>/i);
    const published = dateText ? parseRelativeJobDate(dateText, now) : undefined;
    const place = parsePlace(stripTags(card));
    const state = place.state || options.defaultState;
    listings.push({
      url: new URL(href, origin).href,
      title: stripTags(title),
      company,
      ...(place.city ? { city: place.city } : {}),
      ...(state ? { state } : {}),
      ...(published ? { publishedAt: published.toISOString() } : {}),
      source: "infojobs",
    });
  }
  return listings;
}

function parsePlace(text: string): { city?: string; state?: string } {
  const cleaned = text.replace(/\d+\s*vagas?/i, "").replace(/[-–]/g, " ").replace(/\s+/g, " ").trim();
  const withState = cleaned.match(/([A-Za-zÀ-ÿ'. ]+?)\s*[-,]\s*([A-Z]{2})\b/);
  if (withState) return { city: withState[1]!.replace(/^(vaga|vagas)\s+/i, "").trim(), state: withState[2] };
  const cityOnly = cleaned.match(/\b(S[aã]o Paulo|Rio de Janeiro|Campinas|Guarulhos|Osasco|Santo Andr[eé]|S[aã]o Bernardo do Campo|Barueri)\b/i);
  if (cityOnly) {
    const city = cityOnly[1]!;
    return { city, state: /rio de janeiro/i.test(city) ? "RJ" : "SP" };
  }
  if (/\bS[aã]o Paulo\b/i.test(text)) return { city: "São Paulo", state: "SP" };
  return {};
}

/** Reads JobPosting taxID/identifier only. Ignores footer/template CNPJs printed in the page chrome. */
export function hydrateListingFromJobPage(listing: JobBoardListing, html: string): JobBoardListing {
  const postings = extractJobPostingsFromText(html);
  const posting = postings[0];
  const fromPosting = formatCnpj(listing.cnpj ?? "") ?? formatCnpj(posting?.cnpj ?? "");
  const cnpj = fromPosting && !isBoardTemplateCnpj(fromPosting) ? fromPosting : undefined;
  const publishedAt = listing.publishedAt || posting?.datePosted;
  const company = listing.company || (posting?.companyName ? cleanCompany(posting.companyName) : undefined);
  const title = posting?.title || listing.title;
  const city = listing.city || posting?.city;
  const state = listing.state || posting?.state;
  return {
    ...listing,
    title,
    ...(company ? { company } : {}),
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
    ...(publishedAt ? { publishedAt } : {}),
    ...(cnpj ? { cnpj } : {}),
  };
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      try {
        out[index] = { status: "fulfilled", value: await worker(items[index]!, index) };
      } catch (reason) {
        out[index] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length || 1)) }, run));
  return out;
}

async function defaultFetch(url: string, options: { signal?: AbortSignal }) {
  try {
    const response = await fetchSafeWebText(url, {
      signal: options.signal,
      timeoutMs: 12_000,
      maxBytes: 512 * 1024,
      userAgent: JOB_BOARD_LISTING_USER_AGENT,
      headers: { "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8", Accept: "text/html,application/xhtml+xml" },
      truncate: true,
    });
    return { status: response.status, body: response.body };
  } catch {
    return null;
  }
}


function isWithinPostedWindow(publishedAt: Date, postedWithin: PostedWithin, now = new Date()): boolean {
  const days = POSTED_WITHIN_DAYS[postedWithin];
  return now.getTime() - publishedAt.getTime() <= days * 86_400_000;
}

export function listingToFoundCompany(listing: JobBoardListing, signalId: string): FoundCompany | null {
  if (!listing.company) return null;
  const cnpj = listing.cnpj?.replace(/\D/g, "");
  return {
    name: listing.company,
    ...(listing.city ? { city: listing.city } : {}),
    ...(listing.state ? { state: listing.state } : {}),
    country: "BR",
    ...(listing.city || listing.state
      ? { location: { ...(listing.city ? { city: listing.city } : {}), ...(listing.state ? { state: listing.state } : {}) } }
      : {}),
    ...(cnpj && cnpj.length === 14 ? { cnpj } : {}),
    evidence: {
      typeId: signalId,
      phrase: listing.title.slice(0, 300),
      source: listing.source,
      url: listing.url,
      ...(listing.publishedAt ? { publishedAt: listing.publishedAt } : {}),
    },
  };
}

export async function hydrateJobBoardListings(
  listings: JobBoardListing[],
  options: {
    fetch?: ListingFetch;
    signal?: AbortSignal;
    limit?: number;
    deadlineMs?: number;
    concurrency?: number;
  } = {},
): Promise<JobBoardListing[]> {
  const fetchPage = options.fetch ?? defaultFetch;
  const limit = options.limit ?? 24;
  const deadline = Date.now() + (options.deadlineMs ?? 20_000);
  const pending = listings.filter((row) => !row.cnpj).slice(0, limit);
  const updated = listings.slice();
  const concurrency = options.concurrency ?? 4;
  await mapPool(pending, concurrency, async (row) => {
    if (Date.now() > deadline - 800) return;
    const page = await fetchPage(row.url, { signal: options.signal ?? AbortSignal.timeout(8_000) });
    if (!page || page.status >= 400 || !page.body) return;
    const hydrated = hydrateListingFromJobPage(row, page.body);
    const index = updated.findIndex((item) => item.url === row.url);
    if (index >= 0) updated[index] = hydrated;
  });
  return stripRepeatedTemplateCnpjs(updated);
}

export async function collectJobBoardListings(input: {
  roles: readonly string[];
  place: ListingPlace;
  postedWithin?: PostedWithin;
  now?: Date;
  fetch?: ListingFetch;
  signal?: AbortSignal;
  deadlineMs?: number;
  maxListings?: number;
  concurrency?: number;
  acceptCompany?: (name: string) => boolean;
}): Promise<JobBoardListing[]> {
  const fetchPage = input.fetch ?? defaultFetch;
  const now = input.now ?? new Date();
  const started = Date.now();
  const deadline = started + (input.deadlineMs ?? 22_000);
  const cap = input.maxListings ?? 40;
  const remaining = () => deadline - Date.now();
  const out: JobBoardListing[] = [];
  const seen = new Set<string>();

  const push = (row: JobBoardListing) => {
    if (seen.has(row.url) || seen.has(row.company.toLowerCase())) return;
    if (input.acceptCompany && !input.acceptCompany(row.company)) return;
    if (input.postedWithin && row.publishedAt) {
      const published = new Date(row.publishedAt);
      if (!Number.isNaN(published.getTime()) && !isWithinPostedWindow(published, input.postedWithin, now)) return;
    }
    seen.add(row.url);
    seen.add(row.company.toLowerCase());
    out.push(row);
  };

  const roles = input.roles.filter(Boolean).slice(0, 5);
  const jobs: Array<{ source: JobBoardListingSource; url: string }> = [];
  for (const role of roles) {
    for (const url of cathoListingUrls(role, input.place, 2)) jobs.push({ source: "catho", url });
    for (const url of infoJobsListingUrls(role, input.place, 1)) jobs.push({ source: "infojobs", url });
  }

  await mapPool(jobs, input.concurrency ?? 4, async (job) => {
    if (out.length >= cap || remaining() < 800) return;
    const page = await fetchPage(job.url, { signal: input.signal ?? AbortSignal.timeout(Math.max(1_000, remaining())) });
    if (!page || page.status >= 400 || !page.body) return;
    const rows =
      job.source === "catho"
        ? parseCathoListing(page.body, { now, defaultState: input.place.state })
        : parseInfoJobsListing(page.body, { now, defaultState: input.place.state });
    for (const row of rows) push(row);
  });
  return out.slice(0, cap);
}

export { stripRepeatedTemplateCnpjs } from "./hiring-company-cnpj.js";
