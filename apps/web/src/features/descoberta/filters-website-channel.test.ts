// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { EMPTY_DESCOBERTA_FILTERS, loadSavedPresets, toCompanyBaseFilter } from "./filters-model";

describe("the website filter lives in the social channels", () => {
  it("asks for a site and an Instagram through the channels, each as its own condition", () => {
    const filter = toCompanyBaseFilter({
      ...EMPTY_DESCOBERTA_FILTERS,
      socialChannels: ["website", "instagram"],
    });
    expect(filter).toMatchObject({ hasWebsite: true, hasInstagram: true });
  });

  it("keeps a search saved with the old website switch meaning the same, with no hidden filter", () => {
    const old = {
      ...EMPTY_DESCOBERTA_FILTERS,
      hasWebsiteOnly: true,
      socialChannels: ["instagram"],
    };
    window.localStorage.setItem(
      "althius.descoberta.saved.space-1",
      JSON.stringify([
        { id: "1", name: "Com site", savedAt: "2026-11-01T00:00:00.000Z", filters: old },
      ]),
    );
    const [preset] = loadSavedPresets("space-1");
    expect(preset?.filters.socialChannels).toEqual(["instagram", "website"]);
    expect(preset?.filters).not.toHaveProperty("hasWebsiteOnly");
    expect(toCompanyBaseFilter(preset!.filters)).toMatchObject({
      hasWebsite: true,
      hasInstagram: true,
    });
  });
});

describe("searches saved before the audience and technology filters existed", () => {
  it("open with those filters empty", () => {
    window.localStorage.setItem(
      "althius.descoberta.saved.space-2",
      JSON.stringify([
        {
          id: "1",
          name: "Antiga",
          savedAt: "2026-11-01T00:00:00.000Z",
          filters: { socialChannels: ["instagram"] },
        },
      ]),
    );
    const [preset] = loadSavedPresets("space-2");
    expect(preset?.filters.trafficBands).toEqual([]);
    expect(preset?.filters.techs).toEqual([]);
    expect(preset?.filters.socialChannels).toEqual(["instagram"]);
  });
});
