import type { TrafficBand, WebTech } from "@althius/contracts";
import { t } from "@lingui/core/macro";

/** The ranking bands of a site's audience, as the filter and the results name them. */
export function trafficBandOptions(): ReadonlyArray<{ value: TrafficBand; label: string }> {
  return [
    { value: "top10k", label: t`Top 10 thousand` },
    { value: "top100k", label: t`Top 100 thousand` },
    { value: "top1m", label: t`Top 1 million` },
    { value: "unranked", label: t`Not ranked` },
  ];
}

/** The technologies read from a homepage. These are product names, so they are not translated. */
export const WEB_TECH_OPTIONS: ReadonlyArray<{ value: WebTech; label: string }> = [
  { value: "shopify", label: "Shopify" },
  { value: "wordpress", label: "WordPress" },
  { value: "wix", label: "Wix" },
  { value: "nuvemshop", label: "Nuvemshop" },
  { value: "rdstation", label: "RD Station" },
  { value: "metaPixel", label: "Meta Pixel" },
  { value: "gtm", label: "Google Tag Manager" },
  { value: "ga", label: "Google Analytics" },
  { value: "whatsapp", label: "WhatsApp" },
];

/** What the results say about a company's site: its audience band and technologies, or nothing until analyzed. */
export function webSignalsText(company: {
  trafficBand?: TrafficBand | null | undefined;
  techs?: readonly WebTech[] | undefined;
}): string | null {
  const band = company.trafficBand
    ? trafficBandOptions().find((option) => option.value === company.trafficBand)?.label
    : undefined;
  const techs = (company.techs ?? []).map(
    (tech) => WEB_TECH_OPTIONS.find((option) => option.value === tech)?.label ?? tech,
  );
  const parts = [band, techs.length > 0 ? techs.join(", ") : undefined].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}
