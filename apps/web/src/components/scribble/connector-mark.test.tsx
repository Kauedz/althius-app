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

it("draws the committee providers, matching them by id or by the name on screen", () => {
  for (const name of ["apollo", "clay", "hunter", "lusha", "tomba", "treg", "kipflow", "speedio"]) {
    expect(matchConnectorLogoKey(name), name).toBe(name);
  }
  expect(matchConnectorLogoKey("Treg.to")).toBe("treg");
});

it("covers every curated connector with a scribble treatment", () => {
  const catalog = peekConnectorLogoCatalog()!;
  expect(HAND_DRAWN_CONNECTOR_KEYS.length).toBe(120);
  for (const slug of HAND_DRAWN_CONNECTOR_KEYS) {
    const logo = catalog[slug];
    expect(logo, slug).toBeTruthy();
    expect(logo!.layers.length, slug).toBeGreaterThan(0);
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
  expect(mark("Meta Ads", "metaads").toUpperCase()).toMatch(/#00(81|73|64)[A-F0-9]{2}/);
  expect(mark("HubSpot", "hubspot").toUpperCase()).toContain("#FF7A59");
  expect(mark("GitHub", "github")).toContain('data-theme-ink="true"');
  expect(mark("GitHub", "github")).toContain('data-theme-ink="true"');
});

it("draws the assistants and Higgsfield from their own marks, in both themes", () => {
  for (const [slug, themeInk] of [
    ["claude", false],
    ["chatgpt", true],
    ["grok", true],
    ["higgsfield", false],
  ] as const) {
    const html = mark(slug, slug);
    expect(html, slug).toContain(`data-connector="${slug}"`);
    expect(html, slug).toContain("<path");
    // Black parts follow the theme's foreground; the coral and the lime keep the brand's own color.
    expect(html.includes('data-theme-ink="true"'), slug).toBe(themeInk);
  }
  expect(mark("Claude", "claude").toUpperCase()).toContain("#D97757");
  expect(mark("Higgsfield", "higgsfield").toUpperCase()).toContain("#D1FE17");
  expect(matchConnectorLogoKey("openai")).toBe("chatgpt");
  expect(matchConnectorLogoKey(undefined, "ChatGPT")).toBe("chatgpt");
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
    expect(logo!.layers.length, slug).toBeGreaterThan(0);
    const html = mark(slug, slug);
    expect(html.includes("<path") || html.includes("<image"), slug).toBe(true);
  }
});

it("draws in the ChannelMark hand: a scribble clipped to each shape plus pen outlines", () => {
  const small = mark("Slack", "slack", undefined, 24);
  const large = mark("Slack", "slack", undefined, 64);
  expect(small).toContain("<clipPath");
  expect(small).toContain('stroke-linecap="round"');
  expect(large.match(/<path/g)!.length).toBeGreaterThan(small.match(/<path/g)!.length);
});

it("draws Gmail, LinkedIn and WhatsApp exactly like the sequence channel marks", async () => {
  const { ChannelMark } = await import("../../pages/sequences/channel-mark");
  const inner = (html: string) => html.slice(html.indexOf(">") + 1);
  const pairs = [
    ["gmail", "email"],
    ["linkedin", "linkedin"],
    ["whatsapp", "whatsapp"],
  ] as const;
  for (const [slug, channel] of pairs) {
    const connector = renderToStaticMarkup(<ConnectorMark name={slug} slug={slug} size={20} />);
    const channelMark = renderToStaticMarkup(<ChannelMark channel={channel} size={20} />);
    const strip = (html: string) => inner(html).replace(/id="[^"]*"|url\(#[^)]*\)/g, "");
    expect(strip(connector), slug).toBe(strip(channelMark));
  }
});
