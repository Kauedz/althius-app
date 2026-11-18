import { cnpjsIn } from "./discovery-cascade.js";
import { fetchSafeWebText } from "./web-ssrf.js";

/**
 * Payment gateways, marketplaces, and hosted platform CNPJ roots that frequently appear in client website footers
 * ("powered by", "processado por"). Ignored unless no other CNPJ exists and the company name matches the vendor.
 */
const VENDOR_CNPJ_ROOTS = new Set([
  "10573521", // Mercado Pago
  "18727053", // Pagar.me
  "13427325", // Hotmart
  "40641736", // Kiwify
  "22219125", // Eduzz
  "14461812", // Vindi
  "05314972", // VTEX
  "08561701", // PagSeguro / PagBank
  "16668076", // Stone
  "14380200", // iFood
]);

const FOOTER_LINK_PATHS = ["/", "/contato", "/politica-de-privacidade", "/sobre", "/termos"];
const INTERESTING_HREF_RE = /<a[^>]+href=["']([^"'#]+)["'][^>]*>/gi;
const FOOTER_HREF_HINT = /(contato|privacidade|lgpd|sobre|termos|institucional|quem-somos)/i;

function htmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ");
}

function discoverFooterLinks(html: string, baseOrigin: string): string[] {
  const discovered: string[] = [];
  for (const match of html.matchAll(INTERESTING_HREF_RE)) {
    const rawHref = match[1]?.trim();
    if (!rawHref || !FOOTER_HREF_HINT.test(rawHref)) continue;
    try {
      const target = new URL(rawHref, baseOrigin);
      if (target.origin !== baseOrigin) continue;
      if (!discovered.includes(target.pathname)) discovered.push(target.pathname);
    } catch {
      // Ignore malformed href attributes.
    }
    if (discovered.length >= 3) break;
  }
  return discovered;
}

export type SiteCnpjResult = {
  cnpjs: string[];
  sourceUrl?: string;
};

/**
 * Layer C CNPJ lookup: fetches the company's homepage and legal/contact pages through SSRF-safe HTTP egress and extracts
 * valid-digit CNPJs, filtering out well-known third-party payment gateway CNPJs.
 */
export async function extractCnpjsFromWebsite(
  domain: string,
  options: {
    fetchHtml?: (url: string) => Promise<string | null>;
    companyName?: string;
    timeoutMs?: number;
  } = {},
): Promise<SiteCnpjResult> {
  const cleanHost = domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  if (!cleanHost?.includes(".")) return { cnpjs: [] };
  if (!options.fetchHtml && /\.(example|test|invalid|localhost)$/i.test(cleanHost)) {
    return { cnpjs: [] };
  }

  const baseOrigin = `https://${cleanHost}`;
  const fetchPage =
    options.fetchHtml ??
    (async (url: string) => {
      try {
        const res = await fetchSafeWebText(url, {
          timeoutMs: options.timeoutMs ?? 4_500,
          maxBytes: 256 * 1024,
          truncate: true,
          maxRedirects: 3,
        });
        return res.body;
      } catch {
        return null;
      }
    });

  const cnpjs: string[] = [];
  let sourceUrl: string | undefined;
  const visited = new Set<string>();

  const collectFromHtml = (url: string, html: string) => {
    const plain = htmlToPlainText(html);
    for (const cnpj of cnpjsIn(plain)) {
      const root = cnpj.slice(0, 8);
      const isVendor = VENDOR_CNPJ_ROOTS.has(root);
      const foldedCompany = (options.companyName ?? "").toLowerCase();
      if (isVendor && !foldedCompany.includes(cleanHost.split(".")[0] ?? "")) {
        continue;
      }
      if (!cnpjs.includes(cnpj)) {
        cnpjs.push(cnpj);
        sourceUrl ??= url;
      }
    }
  };

  visited.add("/");
  const homeHtml = await fetchPage(`${baseOrigin}/`);
  const extraPaths: string[] = [];
  if (homeHtml) {
    collectFromHtml(`${baseOrigin}/`, homeHtml);
    for (const link of discoverFooterLinks(homeHtml, baseOrigin)) {
      if (!visited.has(link)) extraPaths.push(link);
    }
  }

  const remainingPaths = [...FOOTER_LINK_PATHS.slice(1), ...extraPaths].filter((path) => {
    if (visited.has(path)) return false;
    visited.add(path);
    return true;
  });

  // Check contact/privacy paths even if home already returned a CNPJ? Stop early only once contact/privacy confirm,
  // or keep fast bounded batch of remaining paths when home yielded none.
  const pathsToCheck = cnpjs.length > 0 ? [] : remainingPaths.slice(0, 4);
  if (pathsToCheck.length > 0) {
    const pages = await Promise.all(
      pathsToCheck.map(async (path) => {
        const url = `${baseOrigin}${path}`;
        const html = await fetchPage(url);
        return { url, html };
      }),
    );
    for (const page of pages) {
      if (page.html) collectFromHtml(page.url, page.html);
    }
  }

  return {
    cnpjs: cnpjs.slice(0, 10),
    ...(sourceUrl ? { sourceUrl } : {}),
  };
}
