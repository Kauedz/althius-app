// @vitest-environment jsdom

import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import {
  ConnectorMark,
  HAND_DRAWN_CONNECTOR_KEYS,
  matchConnectorLogoKey,
  SCRIBBLE_IMAGE_CONNECTOR_COUNT,
  SCRIBBLE_PATH_CONNECTOR_COUNT,
} from "./connector-mark";

const mark = (name: string, slug?: string, logoUrl?: string, size?: number) =>
  renderToStaticMarkup(<ConnectorMark name={name} slug={slug} logoUrl={logoUrl} size={size} />);

it("resolves curated catalog slugs to official logo keys", () => {
  expect(matchConnectorLogoKey("hubspot")).toBe("hubspot");
  expect(matchConnectorLogoKey("pipedrive")).toBe("pipedrive");
  expect(matchConnectorLogoKey("rd_station_marketing")).toBe("rd_station_marketing");
  expect(matchConnectorLogoKey("googlecalendar")).toBe("googlecalendar");
  expect(matchConnectorLogoKey("Google Calendar")).toBe("googlecalendar");
});

it("covers every curated connector with a scribble treatment", () => {
  expect(HAND_DRAWN_CONNECTOR_KEYS.length).toBeGreaterThanOrEqual(100);
  expect(SCRIBBLE_PATH_CONNECTOR_COUNT + SCRIBBLE_IMAGE_CONNECTOR_COUNT).toBe(
    HAND_DRAWN_CONNECTOR_KEYS.length,
  );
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
  ]) {
    const html = mark(slug, slug);
    expect(html).toContain(`data-connector="${slug}"`);
    expect(html).toContain("<path");
    expect(html).not.toContain("</text>");
  }
  expect(mark("Notion", "notion")).toContain("#000000");
  expect(mark("Pipedrive", "pipedrive")).toContain("#017737");
  expect(mark("HubSpot", "hubspot")).toContain("#ff4800");
});

it("never falls back to an initial letter", () => {
  const html = mark("Mystery App", "mystery-app", "https://example.test/logo.png");
  expect(html).toContain('data-connector="catalog-image"');
  expect(html).toContain("<image");
  expect(html).not.toContain("</text>");
});

it("draws the same scribble on every render", () => {
  expect(mark("hubspot", "hubspot")).toBe(mark("hubspot", "hubspot"));
  expect(mark("notion", "notion", undefined, 64)).toBe(mark("notion", "notion", undefined, 64));
});
