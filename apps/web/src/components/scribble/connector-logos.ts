/* eslint-disable */
/** Lazy connector logo catalog — data lives in connector-logos.data.json (separate chunk). */
/**
 * One connector's official logo. `body` is the brand's own SVG markup (sanitized at build time; ids
 * prefixed with `__ID__` so each instance can namespace them). Sources per slug: brand-logo-sources.json.
 */
export type ConnectorLogo = {
  viewBox: readonly [number, number, number, number];
  body: string;
  /** Monochrome-black marks (or their black parts) use currentColor so they read on dark UI. */
  themeInk?: boolean;
  /** Dark logos that need a white app-icon tile behind them in dark mode. */
  darkTile?: boolean;
  /** Near-black tiles that get a faint light rim in dark mode. */
  darkRing?: boolean;
};
export type ConnectorLogoCatalog = Record<string, ConnectorLogo>;

let catalogPromise: Promise<ConnectorLogoCatalog> | null = null;
let catalogSync: ConnectorLogoCatalog | null = null;

/** Dynamic import — Vite emits a separate chunk; main bundle stays free of the ~logo data. */
export function loadConnectorLogoCatalog(): Promise<ConnectorLogoCatalog> {
  if (catalogSync) return Promise.resolve(catalogSync);
  if (!catalogPromise) {
    catalogPromise = import("./connector-logos.data.json").then((m) => {
      catalogSync = (m.default ?? m) as unknown as ConnectorLogoCatalog;
      return catalogSync;
    });
  }
  return catalogPromise;
}

/** Test/preview helper: sync access after loadConnectorLogoCatalog() resolved, or null. */
export function peekConnectorLogoCatalog(): ConnectorLogoCatalog | null {
  return catalogSync;
}

/** Eager load for tests / SSR preview scripts. */
export async function ensureConnectorLogoCatalog(): Promise<ConnectorLogoCatalog> {
  return loadConnectorLogoCatalog();
}

export const CONNECTOR_LOGO_SLUGS = [
  "hubspot",
  "salesforce",
  "pipedrive",
  "zoho",
  "zoho_bigin",
  "close",
  "attio",
  "copper",
  "freshsales",
  "kommo",
  "apollo",
  "clay",
  "hunter",
  "zoominfo",
  "lusha",
  "lemlist",
  "instantly",
  "smartlead",
  "phantombuster",
  "getprospect",
  "crunchbase",
  "gong",
  "aircall",
  "dialpad",
  "docusign",
  "pandadoc",
  "gmail",
  "outlook",
  "whatsapp",
  "instagram",
  "linkedin",
  "telegram",
  "slack",
  "microsoft_teams",
  "zoom",
  "googlemeet",
  "intercom",
  "semrush",
  "ahrefs",
  "ahrefs_mcp",
  "semrush_mcp",
  "moz",
  "peec_ai_mcp",
  "adyntel",
  "googleads",
  "metaads",
  "facebook",
  "linkedin_ads",
  "twitter",
  "youtube",
  "reddit",
  "mailchimp",
  "klaviyo",
  "active_campaign",
  "brevo",
  "sendgrid",
  "customerio",
  "mailerlite",
  "resend",
  "rd_station_marketing",
  "hashnode",
  "typefully",
  "wordpress_com",
  "webflow",
  "wix",
  "contentful",
  "sanity",
  "shopify",
  "apify",
  "exa",
  "firecrawl",
  "serpapi",
  "builtwith",
  "similarweb_digitalrank_api",
  "dataforseo",
  "google_analytics",
  "google_search_console",
  "mixpanel",
  "posthog",
  "amplitude",
  "googlecalendar",
  "googletasks",
  "calendly",
  "cal",
  "fireflies",
  "googledocs",
  "googlesheets",
  "googledrive",
  "googleslides",
  "notion",
  "airtable",
  "monday",
  "stripe",
  "quickbooks",
  "canva",
  "framer",
  "github",
  "vercel",
  "cloudflare",
  "juicebox",
  "amplemarket",
  "outreach",
  "highlevel",
  "profound",
  "similarweb",
  "meltwater",
  "tiktok-for-business",
  "pitchbook",
  "circleback",
  "guru",
  "ringcentral-phone",
] as const;
