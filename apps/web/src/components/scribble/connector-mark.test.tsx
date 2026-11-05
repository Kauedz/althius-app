// @vitest-environment jsdom

import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, expect, it } from "vitest";
import { ensureConnectorLogoCatalog, peekConnectorLogoCatalog } from "./connector-logos";
import {
  ConnectorMark,
  HAND_DRAWN_CONNECTOR_KEYS,
  matchConnectorLogoKey,
  prefetchConnectorLogos,
} from "./connector-mark";

beforeAll(async () => {
  await ensureConnectorLogoCatalog();
  await prefetchConnectorLogos();
});

const mark = (name: string, slug?: string, logoUrl?: string, size?: number) =>
  renderToStaticMarkup(<ConnectorMark name={name} slug={slug} logoUrl={logoUrl} size={size} />);

it("resolves curated catalog slugs to official logo keys", () => {
  expect(matchConnectorLogoKey("hubspot")).toBe("hubspot");
  expect(matchConnectorLogoKey("pipedrive")).toBe("pipedrive");
  expect(matchConnectorLogoKey("metaads")).toBe("metaads");
  expect(matchConnectorLogoKey("tiktok-for-business")).toBe("tiktok-for-business");
});

it("covers every curated connector with a scribble treatment", () => {
  const catalog = peekConnectorLogoCatalog()!;
  expect(HAND_DRAWN_CONNECTOR_KEYS.length).toBe(111);
  const path = Object.values(catalog).filter((l) => l.pieces.length > 0).length;
  const image = Object.values(catalog).filter((l) => l.pieces.length === 0 && l.imageHref).length;
  expect(path + image).toBe(111);
  expect(image).toBeGreaterThanOrEqual(1);
});

it("draws real brand geometry for the logos Kauê called out", () => {
  for (const slug of [
    "hubspot",
    "apollo",
    "zoho",
    "apify",
    "notion",
    "rd_station_marketing",
    "pipedrive",
    "metaads",
  ]) {
    const html = mark(slug, slug);
    expect(html).toContain(`data-connector="${slug}"`);
    expect(html).toContain("<path");
    expect(html).not.toContain("</text>");
  }
  expect(mark("Meta Ads", "metaads")).toContain("#0081FB");
  expect(mark("Notion", "notion")).toContain('data-theme-ink="true"');
  expect(mark("GitHub", "github")).toContain('data-theme-ink="true"');
});

it("never falls back to an initial letter", () => {
  const html = mark("Mystery App", "mystery-app", "https://example.test/logo.png");
  expect(html).toContain('data-connector="catalog-image"');
  expect(html).toContain("<image");
  expect(html).not.toContain("</text>");
});

it("draws the same scribble on every render once the catalog is warm", () => {
  expect(mark("hubspot", "hubspot")).toBe(mark("hubspot", "hubspot"));
  expect(mark("notion", "notion", undefined, 64)).toBe(mark("notion", "notion", undefined, 64));
});

it("fills previously blank connectors", () => {
  for (const slug of [
    "amplemarket",
    "circleback",
    "juicebox",
    "meltwater",
    "metaads",
    "pitchbook",
    "profound",
    "ringcentral-phone",
    "similarweb",
    "tiktok-for-business",
    "googledrive",
    "intercom",
  ]) {
    const catalog = peekConnectorLogoCatalog()!;
    const logo = catalog[slug];
    expect(logo, slug).toBeTruthy();
    expect(logo!.pieces.length > 0 || Boolean(logo!.imageHref), slug).toBe(true);
    const html = mark(slug, slug);
    expect(html.includes("<path") || html.includes("<image"), slug).toBe(true);
  }
});
