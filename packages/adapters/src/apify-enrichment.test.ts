import { describe, expect, it, vi } from "vitest";
import type { PeopleActor } from "./apify-actors.js";
import { ApifyPeopleSource } from "./apify-enrichment.js";
import { EnrichmentCallError } from "./enrichment.js";

const lookup = { company: "Acme Cargas", domain: "acme.com.br", roles: [], limit: 3 };

function actor(id: string, over: Partial<PeopleActor> = {}): PeopleActor {
  return {
    id,
    needs: "name",
    costPerRunUsd: 0.01,
    costPerResultUsd: 0.002,
    timeoutSeconds: 5,
    input: () => ({ asked: id }),
    members: (rows) => rows.map((row) => ({ fullName: String((row as { n: string }).n) })),
    ...over,
  };
}

/** A fetcher that answers each run by the actor named in its address. */
function runs(answers: Record<string, () => Response>) {
  return vi.fn(async (url: string) => {
    const id = decodeURIComponent(/acts\/([^/]+)\//.exec(url)?.[1] ?? "");
    const answer = answers[id];
    if (!answer) throw new Error(`unexpected actor ${id}`);
    return answer();
  });
}
const rows = (items: unknown[]) => new Response(JSON.stringify(items), { status: 200 });
const refused = (status: number) => new Response(JSON.stringify({}), { status });

const source = (fetcher: ReturnType<typeof runs>, actors: PeopleActor[], token = "tok") =>
  new ApifyPeopleSource({ token: async () => token, fetcher: fetcher as never, actors });

describe("ApifyPeopleSource", () => {
  it("stops at the first actor that finds people and reports what it cost", async () => {
    const fetcher = runs({
      a: () => rows([{ n: "Ana" }, { n: "Bia" }]),
      b: () => rows([{ n: "Caio" }]),
    });
    const onCost = vi.fn();
    const found = await source(fetcher, [actor("a"), actor("b")]).people(lookup, onCost);
    expect(found.map((member) => member.fullName)).toEqual(["Ana", "Bia"]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(onCost).toHaveBeenCalledWith(Math.round((0.01 + 0.002 * 2) * 1_000_000));
  });

  it("goes on to the next actor when one finds nobody or fails", async () => {
    const fetcher = runs({
      a: () => rows([]),
      b: () => refused(500),
      c: () => rows([{ n: "Caio" }]),
    });
    const found = await source(fetcher, [actor("a"), actor("b"), actor("c")]).people(lookup);
    expect(found.map((member) => member.fullName)).toEqual(["Caio"]);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("skips an actor that does not have what it needs", async () => {
    const fetcher = runs({ b: () => rows([{ n: "Caio" }]) });
    const found = await source(fetcher, [actor("a", { input: () => null }), actor("b")]).people(
      lookup,
    );
    expect(found).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("stops for good when the account has no credit", async () => {
    const fetcher = runs({ a: () => refused(402), b: () => rows([{ n: "Caio" }]) });
    const error = await source(fetcher, [actor("a"), actor("b")])
      .people(lookup)
      .catch((e) => e);
    expect(error).toBeInstanceOf(EnrichmentCallError);
    expect(error).toMatchObject({ kind: "out_of_balance" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("fails when no actor answered and one failed, and is empty when they answered and found nobody", async () => {
    const down = runs({ a: () => refused(500), b: () => refused(503) });
    await expect(source(down, [actor("a"), actor("b")]).people(lookup)).rejects.toMatchObject({
      kind: "unavailable",
    });
    const quiet = runs({ a: () => rows([]), b: () => rows([]) });
    await expect(source(quiet, [actor("a"), actor("b")]).people(lookup)).resolves.toEqual([]);
  });

  it("looks the company's LinkedIn page up first for an actor that needs it", async () => {
    const fetcher = runs({
      "apify~google-search-scraper": () =>
        rows([{ organicResults: [{ url: "https://www.linkedin.com/company/acme" }] }]),
      emp: () => rows([{ n: "Ana" }]),
    });
    const seen: unknown[] = [];
    const employees = actor("emp", {
      needs: "linkedin",
      input: (l) => {
        seen.push(l.companyLinkedinUrl);
        return l.companyLinkedinUrl ? { companies: [l.companyLinkedinUrl] } : null;
      },
    });
    const found = await source(fetcher, [employees]).people(lookup);
    expect(found.map((member) => member.fullName)).toEqual(["Ana"]);
    expect(seen).toEqual(["https://www.linkedin.com/company/acme"]);
  });

  it("looks nothing up before the key is saved", async () => {
    const fetcher = runs({});
    const none = new ApifyPeopleSource({ token: async () => undefined, fetcher: fetcher as never });
    await expect(none.people(lookup)).rejects.toMatchObject({ kind: "not_configured" });
    expect(await none.configured()).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
