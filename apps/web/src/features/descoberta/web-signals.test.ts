import { describe, expect, it, vi } from "vitest";

vi.mock("@lingui/core/macro", () => ({
  t: (strings: TemplateStringsArray) => strings.join(""),
}));

import { webSignalsText } from "./web-signals";

describe("what the results say about a company's site", () => {
  it("names the band and the technologies, joined", () => {
    expect(webSignalsText({ trafficBand: "top10k", techs: ["rdstation", "whatsapp"] })).toBe(
      "Top 10 thousand · RD Station, WhatsApp",
    );
  });

  it("says only what is known, and nothing before the homepage is analyzed", () => {
    expect(webSignalsText({ trafficBand: "unranked" })).toBe("Not ranked");
    expect(webSignalsText({ techs: ["wix"] })).toBe("Wix");
    expect(webSignalsText({})).toBeNull();
    expect(webSignalsText({ trafficBand: null, techs: [] })).toBeNull();
  });
});
