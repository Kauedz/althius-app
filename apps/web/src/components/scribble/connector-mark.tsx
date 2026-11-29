import { cn } from "@althius/ui-web";
import { type ReactNode, useEffect, useId, useState } from "react";
import {
  CONNECTOR_LOGO_SLUGS,
  type ConnectorLogo,
  loadConnectorLogoCatalog,
  peekConnectorLogoCatalog,
} from "./connector-logos";
import { ConnectorScribble } from "./connector-scribble";
import {
  curve,
  densify,
  PAPER,
  PEN,
  type Point,
  scribble,
  seeded,
  sketch,
  type Tier,
  tierForSize,
} from "./primitives";

/** Slug aliases from the app catalog / featured ids onto the logo keys. */
const ALIASES: Record<string, string> = {
  gmail: "gmail",
  googlemail: "gmail",
  "google-calendar": "googlecalendar",
  googlecalendar: "googlecalendar",
  gcal: "googlecalendar",
  "google-drive": "googledrive",
  googledrive: "googledrive",
  gdrive: "googledrive",
  "google-sheets": "googlesheets",
  googlesheets: "googlesheets",
  "google-docs": "googledocs",
  googledocs: "googledocs",
  "google-slides": "googleslides",
  googleslides: "googleslides",
  "google-meet": "googlemeet",
  googlemeet: "googlemeet",
  "google-ads": "googleads",
  googleads: "googleads",
  "google-analytics": "google_analytics",
  googleanalytics: "google_analytics",
  google_analytics: "google_analytics",
  "google-search-console": "google_search_console",
  googlesearchconsole: "google_search_console",
  google_search_console: "google_search_console",
  outlook: "outlook",
  microsoftoutlook: "outlook",
  "microsoft-outlook": "outlook",
  office365: "outlook",
  slack: "slack",
  slackbot: "slack",
  hubspot: "hubspot",
  "rd-station": "rd_station_marketing",
  rdstation: "rd_station_marketing",
  rd_station: "rd_station_marketing",
  rd_station_marketing: "rd_station_marketing",
  pipedrive: "pipedrive",
  salesforce: "salesforce",
  notion: "notion",
  apify: "apify",
  linkedin: "linkedin",
  whatsapp: "whatsapp",
  zoho: "zoho",
  zoho_bigin: "zoho_bigin",
  apollo: "apollo",
  microsoft_teams: "microsoft_teams",
  microsoftteams: "microsoft_teams",
  "microsoft-teams": "microsoft_teams",
  active_campaign: "active_campaign",
  activecampaign: "active_campaign",
  linkedin_ads: "linkedin_ads",
  metaads: "metaads",
  "meta-ads": "metaads",
  meta: "metaads",
  wordpress_com: "wordpress_com",
  wordpress: "wordpress_com",
  similarweb: "similarweb",
  similarweb_digitalrank_api: "similarweb_digitalrank_api",
  "tiktok-for-business": "tiktok-for-business",
  tiktok: "tiktok-for-business",
  "ringcentral-phone": "ringcentral-phone",
  ringcentral: "ringcentral-phone",
  github: "github",
  intercom: "intercom",
  lusha: "lusha",
  tomba: "tomba",
  treg: "treg",
  "treg.to": "treg",
  tregto: "treg",
  kipflow: "kipflow",
  speedio: "speedio",
  amplemarket: "amplemarket",
  twitter: "twitter",
  x: "twitter",
  openai: "chatgpt",
  xai: "grok",
};

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function matchConnectorLogoKey(...values: Array<string | null | undefined>): string | null {
  const known = new Set(CONNECTOR_LOGO_SLUGS as readonly string[]);
  const catalog = peekConnectorLogoCatalog();
  for (const value of values) {
    if (!value) continue;
    if (catalog?.[value] || known.has(value)) return value;
    const aliased = ALIASES[value] || ALIASES[normalize(value)];
    if (aliased && (catalog?.[aliased] || known.has(aliased))) return aliased;
    const key = normalize(value);
    for (const logoKey of CONNECTOR_LOGO_SLUGS) {
      if (normalize(logoKey) === key) return logoKey;
    }
  }
  return null;
}

function ScribbleFrameAround({
  id,
  size,
  color,
  children,
}: {
  id: string;
  size: number;
  color: string;
  children: ReactNode;
}) {
  const tier = tierForSize(size);
  const pen = PEN[tier];
  const tile: Point[] = [
    [8, 8],
    [92, 8],
    [92, 92],
    [8, 92],
  ];
  const random = seeded(hashSeed(id));
  const frame = densify(tile, true, 10).map(
    ([x, y]) => [x + random() * 2, y + random() * 2] as Point,
  );
  return (
    <g>
      <clipPath id={`${id}-frame`}>
        <path d={curve(frame, true)} />
      </clipPath>
      <path d={curve(frame, true)} fill={color} opacity={0.18} />
      <path
        d={scribble([0, 0, 100, 100], 28, pen.gap, hashSeed(id))}
        clipPath={`url(#${id}-frame)`}
        fill="none"
        stroke={color}
        strokeWidth={pen.hatch * 0.7}
        strokeLinecap="round"
        opacity={0.45}
      />
      <g clipPath={`url(#${id}-frame)`}>{children}</g>
      <path
        d={sketch(tile, hashSeed(id) * 3, tier === "sm" ? 2 : 3)}
        fill="none"
        stroke={color}
        strokeWidth={pen.outline * 0.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

function hashSeed(text: string): number {
  let hash = 17;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 33 + text.charCodeAt(i)) >>> 0;
  return hash || 17;
}

function CatalogImageLogo({
  id,
  src,
  name,
  tier,
}: {
  id: string;
  src: string;
  name: string;
  tier: Tier;
}) {
  const color = `hsl(${hashSeed(name) % 360} 45% 42%)`;
  return (
    <ScribbleFrameAround id={id} size={tier === "lg" ? 64 : 36} color={color}>
      <image href={src} x={12} y={12} width={76} height={76} preserveAspectRatio="xMidYMid meet" />
    </ScribbleFrameAround>
  );
}

/**
 * Prefetch the logo catalog (separate Vite chunk) when the connectors UI opens.
 * Safe to call many times; loads once.
 */
export function prefetchConnectorLogos(): Promise<unknown> {
  return loadConnectorLogoCatalog();
}

/**
 * A connector's logo drawn in the same hand as the sequence channel marks: the official logo's shape
 * and colors, colored in with a wash, a scribble and a pen outline (see ConnectorScribble).
 * Black parts use currentColor (theme foreground) so they stay visible on dark UI.
 * Unknown connectors with a catalog image get that image inside a scribble frame — never an initial.
 */
export function ConnectorMark({
  name,
  slug,
  logoUrl,
  size = 36,
  className,
}: {
  name: string;
  slug?: string | null;
  logoUrl?: string | null;
  size?: number;
  className?: string;
}) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const id = `connector-${reactId}`;
  const key = matchConnectorLogoKey(slug, name);
  const [logo, setLogo] = useState<ConnectorLogo | undefined>(() => {
    const catalog = peekConnectorLogoCatalog();
    return key && catalog ? catalog[key] : undefined;
  });

  useEffect(() => {
    let cancelled = false;
    void loadConnectorLogoCatalog().then((catalog) => {
      if (cancelled || !key) return;
      setLogo(catalog[key]);
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const tier = tierForSize(size);
  // Black parts drawn in "ink" follow the theme foreground so they stay visible on dark UI.
  const themeAware = Boolean(logo?.layers.some((layer) => "c" in layer && layer.c === "ink"));

  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      data-connector={key ?? (logoUrl ? "catalog-image" : "missing")}
      data-connector-name={name}
      data-theme-ink={themeAware ? "true" : undefined}
      className={cn(
        "shrink-0 overflow-visible select-none",
        themeAware && "text-foreground",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {logo && logo.layers.length > 0 ? (
        <ConnectorScribble id={id} spec={logo} tier={tier} />
      ) : logoUrl ? (
        <CatalogImageLogo id={id} src={logoUrl} name={name} tier={tier} />
      ) : (
        <ScribbleFrameAround id={id} size={size} color={`hsl(${hashSeed(name) % 360} 45% 42%)`}>
          <rect x={20} y={20} width={60} height={60} fill={PAPER} opacity={0.15} />
        </ScribbleFrameAround>
      )}
    </svg>
  );
}

export const HAND_DRAWN_CONNECTOR_KEYS = CONNECTOR_LOGO_SLUGS as readonly string[];
