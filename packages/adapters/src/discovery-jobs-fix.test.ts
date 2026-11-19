import { describe, expect, it, vi } from "vitest";
import { runApifyActorCollect } from "./apify-client.js";
import { isForeignJobLocation, mapLinkedinJobRows } from "./discovery-actor-mappers.js";
import {
  actorFamily,
  DiscoveryActorRegistry,
  expandActorInput,
} from "./discovery-actor-registry.js";
import { actorPlace } from "./platform-jobs-discovery.js";

describe("job openings scrape fixes", () => {
  it("drops postings plainly outside Brazil and keeps Brazilian or unspecified ones", () => {
    expect(isForeignJobLocation("Deer Park, TX")).toBe(true);
    expect(isForeignJobLocation("Thousand Oaks, California, United States")).toBe(true);
    expect(isForeignJobLocation("Lisboa, Portugal")).toBe(true);
    expect(isForeignJobLocation("Campinas, São Paulo, Brazil")).toBe(false);
    expect(isForeignJobLocation("São Paulo, SP")).toBe(false);
    expect(isForeignJobLocation("Greater Rio de Janeiro")).toBe(false);
    expect(isForeignJobLocation(undefined)).toBe(false);
    expect(isForeignJobLocation("Remote", "US")).toBe(true);
    const items = mapLinkedinJobRows(
      [
        { title: "Crew Member", companyName: "Chipotle", location: "Chula Vista, CA" },
        {
          title: "Gerente Comercial",
          companyName: "Karsten S.A.",
          location: "Blumenau, Santa Catarina, Brazil",
        },
      ],
      "abertura-de-vagas",
    );
    expect(items.map((i) => i.name)).toEqual(["Karsten S.A."]);
  });

  it("joins the roles with OR for actors that take one keywords string", () => {
    expect(
      expandActorInput(
        { keywords: "{{keywordsOr}}", location: "Brazil", limit: "{{limit}}" },
        { queries: ["Gerente comercial", "SDR"], limit: 20 },
      ),
    ).toEqual({ keywords: "Gerente comercial OR SDR", location: "Brazil", limit: 20 });
    expect(
      expandActorInput(
        { searchTerm: "{{query}}", searchTerms: "{{queries}}" },
        { queries: ["SDR", "BDR"], limit: 5 },
      ),
    ).toEqual({ searchTerm: "SDR", searchTerms: ["SDR", "BDR"] });
  });

  it("points the actors at the state and city asked for", () => {
    expect(actorPlace({})).toEqual({ location: "Brazil", states: [], stateName: "" });
    expect(actorPlace({ state: "sp", cities: ["Campinas"] })).toEqual({
      location: "Campinas, São Paulo, Brazil",
      states: ["SP"],
      stateName: "São Paulo",
    });
  });

  it("groups actors by the source they read", () => {
    expect(actorFamily({ mapper: "jobs_linkedin_curious" })).toBe("linkedin");
    expect(actorFamily({ mapper: "jobs_linkedin_fallback" })).toBe("linkedin");
    expect(actorFamily({ mapper: "jobs_gupy" })).toBe("gupy");
    expect(actorFamily({ mapper: "maps_compass" })).toBe("maps_compass");
  });

  it("keeps the rows of a run that ran out of time instead of dropping them", async () => {
    let clock = 0;
    const calls: string[] = [];
    const fetcher = vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes("/runs?")) {
        return Response.json({ data: { id: "r1", status: "RUNNING", defaultDatasetId: "d1" } });
      }
      if (url.includes("/actor-runs/r1?")) {
        clock += 40_000;
        return Response.json({ data: { id: "r1", status: "RUNNING", defaultDatasetId: "d1" } });
      }
      if (url.includes("/abort")) return Response.json({ data: { status: "ABORTING" } });
      if (url.includes("/datasets/d1/items")) return Response.json([{ a: 1 }, { a: 2 }]);
      return new Response("{}", { status: 404 });
    });
    const out = await runApifyActorCollect({
      token: "tok",
      actorId: "curious_coder~linkedin-jobs-scraper",
      input: {},
      timeoutSeconds: 90,
      deadlineMs: 60_000,
      fetcher: fetcher as never,
      now: () => clock,
    });
    expect(out.rows).toHaveLength(2);
    expect(out.partial).toBe(true);
    expect(calls.some((u) => u.includes("/actor-runs/r1/abort"))).toBe(true);
  });

  it("returns the rows of a run that timed out on Apify, and throws for a failed run with none", async () => {
    const timedOut = vi.fn(async (url: string) =>
      url.includes("/runs?")
        ? Response.json({ data: { id: "r2", status: "TIMED-OUT", defaultDatasetId: "d2" } })
        : Response.json([{ a: 1 }]),
    );
    const ok = await runApifyActorCollect({
      token: "tok",
      actorId: "x~y",
      input: {},
      timeoutSeconds: 30,
      deadlineMs: 30_000,
      fetcher: timedOut as never,
    });
    expect(ok.rows).toHaveLength(1);
    const failed = vi.fn(async (url: string) =>
      url.includes("/runs?")
        ? Response.json({ data: { id: "r3", status: "FAILED", defaultDatasetId: "d3" } })
        : Response.json([]),
    );
    await expect(
      runApifyActorCollect({
        token: "tok",
        actorId: "x~y",
        input: {},
        timeoutSeconds: 30,
        deadlineMs: 30_000,
        fetcher: failed as never,
      }),
    ).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("runs only the asked family with a deadline through the async run endpoints", async () => {
    const urls: string[] = [];
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      urls.push(url);
      if (url.includes("/runs?")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        expect(body).toEqual({
          searchTerm: "Gerente comercial",
          state: "São Paulo",
          maxResults: 20,
        });
        return Response.json({ data: { id: "g1", status: "SUCCEEDED", defaultDatasetId: "gd" } });
      }
      return Response.json([
        { name: "Gerente Comercial", companyName: "Porto", city: "Campinas", state: "SP" },
      ]);
    });
    const registry = new DiscoveryActorRegistry();
    const res = await registry.runSignal({
      signal: "abertura-de-vagas",
      token: "tok",
      variables: {
        queries: ["Gerente comercial"],
        limit: 20,
        states: ["SP"],
        stateName: "São Paulo",
      },
      maxChargeUsd: 0.1,
      family: "gupy",
      deadlineAt: Date.now() + 60_000,
      fetcher: fetcher as never,
    });
    expect(res.actorId).toBe("zen-studio~gupy-jobs-scraper");
    expect(res.items[0]?.name).toBe("Porto");
    expect(urls.every((u) => !u.includes("run-sync"))).toBe(true);
  });
});
