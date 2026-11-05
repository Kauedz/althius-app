import { cn } from "@althius/ui-web";
import { type ReactNode, useEffect, useId, useState } from "react";
import {
  CONNECTOR_LOGO_SLUGS,
  type ConnectorLogo,
  type LogoPiece,
  loadConnectorLogoCatalog,
  peekConnectorLogoCatalog,
} from "./connector-logos";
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
  amplemarket: "amplemarket",
  twitter: "twitter",
  x: "twitter",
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

function resolveColor(color: string, themeInk: boolean | undefined): string {
  if (color === "ink" || (themeInk && (color === "#000000" || color === "#000"))) {
    return "currentColor";
  }
  return color;
}

function wobbleOutline(points: readonly Point[], seed: number, tier: Tier): string {
  if (points.length < 2) return "";
  return sketch(points, seed, tier === "sm" ? 1.4 : 2.2, true);
}

function PieceScribble({
  id,
  piece,
  tier,
  seed,
  themeInk,
}: {
  id: string;
  piece: LogoPiece;
  tier: Tier;
  seed: number;
  themeInk?: boolean;
}) {
  const pen = PEN[tier];
  const outlinePts = piece.outline as Point[];
  const clipD = piece.d;
  const color = resolveColor(piece.color, themeInk);
  return (
    <g>
      <clipPath id={id}>
        <path d={clipD} />
      </clipPath>
      <path d={clipD} fill={color} opacity={pen.tint} />
      <path
        d={scribble(piece.box as [number, number, number, number], (seed % 50) - 25, pen.gap, seed)}
        clipPath={`url(#${id})`}
        fill="none"
        stroke={color}
        strokeWidth={pen.hatch}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {tier === "lg" ? (
        <path
          d={scribble(
            piece.box as [number, number, number, number],
            (seed % 50) - 25 + 70,
            pen.gap * 2,
            seed + 101,
          )}
          clipPath={`url(#${id})`}
          fill="none"
          stroke={color}
          strokeWidth={pen.hatch * 0.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.6}
        />
      ) : null}
      {outlinePts.length >= 2
        ? Array.from({ length: pen.passes }, (_, pass) => (
            <path
              key={pass}
              d={wobbleOutline(outlinePts, seed * 7 + pass, tier)}
              fill="none"
              stroke={color}
              strokeWidth={pass ? pen.outline * 0.55 : pen.outline}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={pass ? 0.75 : 1}
            />
          ))
        : Array.from({ length: pen.passes }, (_, pass) => (
            <path
              key={pass}
              d={clipD}
              fill="none"
              stroke={color}
              strokeWidth={pass ? pen.outline * 0.55 : pen.outline}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={pass ? 0.75 : 1}
            />
          ))}
    </g>
  );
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

function OfficialLogo({ id, logo, tier }: { id: string; logo: ConnectorLogo; tier: Tier }) {
  if (logo.imageHref) {
    return (
      <ScribbleFrameAround id={id} size={tier === "lg" ? 64 : 36} color="#666666">
        <image
          href={logo.imageHref}
          x={10}
          y={10}
          width={80}
          height={80}
          preserveAspectRatio="xMidYMid meet"
        />
      </ScribbleFrameAround>
    );
  }
  const [vx, vy, vw, vh] = logo.viewBox;
  return (
    <svg
      x={0}
      y={0}
      width={100}
      height={100}
      viewBox={`${vx} ${vy} ${vw} ${vh}`}
      overflow="visible"
    >
      {logo.pieces.map((piece, index) => (
        <PieceScribble
          key={`${id}-${index}`}
          id={`${id}-${index}`}
          piece={piece}
          tier={tier}
          seed={11 + index * 17}
          themeInk={logo.themeInk}
        />
      ))}
    </svg>
  );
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
 * A connector's official logo, drawn as a colored-in scribble over the real brand paths.
 * Monochrome-black brands use currentColor (theme foreground) so they stay visible on dark UI.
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
  const themeAware = Boolean(logo?.themeInk);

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
      {logo && (logo.pieces.length > 0 || logo.imageHref) ? (
        <OfficialLogo id={id} logo={logo} tier={tier} />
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
