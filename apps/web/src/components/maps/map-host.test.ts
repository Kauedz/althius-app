// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { MAP_HOST, preconnectMapHost } from "./map-host";

afterEach(() => {
  for (const link of document.head.querySelectorAll("link[rel=preconnect]")) link.remove();
});

describe("preconnecting to the map's host", () => {
  it("opens the connection to the host the map takes its tiles from", () => {
    preconnectMapHost();
    const link = document.head.querySelector<HTMLLinkElement>('link[rel="preconnect"]');
    expect(link?.href).toBe(`${MAP_HOST}/`);
    expect(link?.crossOrigin).toBe("anonymous");
  });

  it("asks only once, however many times the map is shown", () => {
    preconnectMapHost();
    preconnectMapHost();
    expect(document.head.querySelectorAll('link[rel="preconnect"]')).toHaveLength(1);
  });
});
