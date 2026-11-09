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
  for (const slug of HAND_DRAWN_CONNECTOR_KEYS) {
    const logo = catalog[slug];
    expect(logo, slug).toBeTruthy();
    expect(logo!.body.length, slug).toBeGreaterThan(20);
    expect(logo!.body, slug).not.toMatch(/<script|\son[a-z]+=/i);
  }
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
  expect(mark("Meta Ads", "metaads").toLowerCase()).toContain("#0081fb");
  expect(mark("HubSpot", "hubspot", undefined, 64)).toContain("<feDisplacementMap");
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
    expect(logo!.body.includes("<path") || logo!.body.includes("<image"), slug).toBe(true);
    const html = mark(slug, slug);
    expect(html.includes("<path") || html.includes("<image"), slug).toBe(true);
  }
});

it("namespaces the official artwork ids per instance", () => {
  const html = mark("WhatsApp", "whatsapp", undefined, 64);
  expect(html).not.toContain("__ID__");
});
