import { describe, expect, it, vi } from "vitest";
import type { ContactActor, PeopleActor } from "./apify-actors.js";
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

/**
 * A fetcher that answers each run by the actor named in its address: a synced run answers its rows, a collected run
 * starts as done and its dataset answers the rows.
 */
function runs(answers: Record<string, () => Response>) {
  return vi.fn(async (url: string) => {
    const dataset = /datasets\/([^/]+)\/items/.exec(url)?.[1];
    if (dataset) {
      const answer = answers[decodeURIComponent(dataset)];
      if (!answer) throw new Error(`unexpected dataset ${dataset}`);
      return answer();
    }
    const id = decodeURIComponent(/acts\/([^/]+)\//.exec(url)?.[1] ?? "");
    const answer = answers[id];
    if (!answer) throw new Error(`unexpected actor ${id}`);
    if (/\/runs\?/.test(url)) {
      const probe = answer();
      if (!probe.ok) return probe;
      return new Response(
        JSON.stringify({
          data: { id: `run-${id}`, status: "SUCCEEDED", defaultDatasetId: encodeURIComponent(id) },
        }),
        { status: 201 },
      );
    }
    return answer();
  });
}
/** How many runs a fetcher started, synced or collected. */
const starts = (fetcher: ReturnType<typeof runs>) =>
  fetcher.mock.calls.filter(([url]) => /\/runs\?|run-sync/.test(String(url))).length;
const rows = (items: unknown[]) => new Response(JSON.stringify(items), { status: 200 });
const refused = (status: number) => new Response(JSON.stringify({}), { status });

const source = (fetcher: ReturnType<typeof runs>, actors: PeopleActor[], token = "tok") =>
  new ApifyPeopleSource({ token: async () => token, fetcher: fetcher as never, actors });

describe("ApifyPeopleSource", () => {
  it("runs the first two actors side by side and starts no third once they found enough", async () => {
    const withEmail = (rows: unknown[]) =>
      rows.map((row) => {
        const n = String((row as { n: string }).n);
        return { fullName: n, email: `${n.toLowerCase()}@acme.com.br` };
      });
    const fetcher = runs({
      a: () => rows([{ n: "Ana" }, { n: "Bia" }, { n: "Cid" }]),
      b: () => rows([{ n: "Caio" }]),
      c: () => rows([{ n: "Duda" }]),
    });
    const onCost = vi.fn();
    const found = await source(fetcher, [
      actor("a", { members: withEmail }),
      actor("b"),
      actor("c"),
    ]).people(lookup, onCost);
    expect(found.map((member) => member.fullName)).toEqual(["Ana", "Bia", "Cid"]);
    expect(starts(fetcher)).toBe(2);
    expect(onCost).toHaveBeenCalledWith(Math.round((0.01 + 0.002 * 3) * 1_000_000));
  });

  it("starts the second actor before the first one ends", async () => {
    let releaseFirst: () => void = () => {};
    const firstDone = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const started: string[] = [];
    const fetcher = runs({ a: () => rows([{ n: "Ana" }]), b: () => rows([{ n: "Bia" }]) });
    const slowFetcher = vi.fn(async (url: string) => {
      const id = decodeURIComponent(/acts\/([^/]+)\//.exec(url)?.[1] ?? "");
      if (/\/runs\?/.test(url)) {
        started.push(id);
        if (id === "a") await firstDone;
      }
      return fetcher(url);
    });
    const search = source(slowFetcher as never, [actor("a"), actor("b")]).people(lookup);
    await vi.waitFor(() => expect(started).toEqual(["a", "b"]));
    releaseFirst();
    expect((await search).map((member) => member.fullName)).toEqual(["Ana", "Bia"]);
  });

  it("asks the next actor while people or contacts are missing, and merges what each finds", async () => {
    const fetcher = runs({
      a: () => rows([{ n: "Ana" }]),
      b: () => rows([{ n: "Ana" }, { n: "Bia" }]),
    });
    const second = actor("b", {
      members: (found) =>
        found.map((row) => {
          const n = String((row as { n: string }).n);
          return { fullName: n, phone: "+5511999990000" };
        }),
    });
    const found = await source(fetcher, [actor("a"), second]).people(lookup);
    expect(found).toEqual([
      { fullName: "Ana", phone: "+5511999990000" },
      { fullName: "Bia", phone: "+5511999990000" },
    ]);
    expect(starts(fetcher)).toBe(2);
  });

  it("follows the registry's order and skips an actor it disabled", async () => {
    const fetcher = runs({ a: () => rows([{ n: "Ana" }]), b: () => rows([{ n: "Bia" }]) });
    const ordered = new ApifyPeopleSource({
      token: async () => "tok",
      fetcher: fetcher as never,
      actors: [actor("a"), actor("b")],
      order: async () => [
        { actorId: "b", enabled: true },
        { actorId: "a", enabled: false },
      ],
    });
    expect((await ordered.people(lookup)).map((member) => member.fullName)).toEqual(["Bia"]);
    expect(starts(fetcher)).toBe(1);
  });

  it("keeps the people found when a later actor is refused for credit", async () => {
    const fetcher = runs({ a: () => rows([{ n: "Ana" }]), b: () => refused(402) });
    const found = await source(fetcher, [actor("a"), actor("b")]).people(lookup);
    expect(found.map((member) => member.fullName)).toEqual(["Ana"]);
  });

  it("goes on to the next actor when one finds nobody or fails", async () => {
    const fetcher = runs({
      a: () => rows([]),
      b: () => refused(500),
      c: () => rows([{ n: "Caio" }]),
    });
    const found = await source(fetcher, [actor("a"), actor("b"), actor("c")]).people(lookup);
    expect(found.map((member) => member.fullName)).toEqual(["Caio"]);
    expect(starts(fetcher)).toBe(3);
  });

  it("skips an actor that does not have what it needs", async () => {
    const fetcher = runs({ b: () => rows([{ n: "Caio" }]) });
    const found = await source(fetcher, [actor("a", { input: () => null }), actor("b")]).people(
      lookup,
    );
    expect(found).toHaveLength(1);
    expect(starts(fetcher)).toBe(1);
  });

  it("stops for good when the account has no credit, keeping what the other opening actor found", async () => {
    const broke = runs({
      a: () => refused(402),
      b: () => refused(402),
      c: () => rows([{ n: "C" }]),
    });
    const error = await source(broke, [actor("a"), actor("b"), actor("c")])
      .people(lookup)
      .catch((e) => e);
    expect(error).toBeInstanceOf(EnrichmentCallError);
    expect(error).toMatchObject({ kind: "out_of_balance" });
    expect(starts(broke)).toBe(2);

    const half = runs({ a: () => refused(402), b: () => rows([{ n: "Caio" }]), c: () => rows([]) });
    const found = await source(half, [actor("a"), actor("b"), actor("c")]).people(lookup);
    expect(found.map((member) => member.fullName)).toEqual(["Caio"]);
    expect(starts(half)).toBe(2);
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

function fakeContactActor(id: string, over: Partial<ContactActor> = {}): ContactActor {
  return {
    id,
    costPerRunUsd: 0.001,
    costPerSiteUsd: 0.005,
    maxChargeUsd: 0.05,
    timeoutSeconds: 5,
    input: (domain) => ({ domain }),
    contacts: (items) => ({
      people: items.map((item) => ({
        fullName: "Ana Souza",
        email: String((item as { email?: string }).email ?? ""),
      })),
      personalEmails: [],
    }),
    ...over,
  };
}

const contactSource = (
  fetcher: ReturnType<typeof runs>,
  contactActors: ContactActor[],
  token = "tok",
) =>
  new ApifyPeopleSource({
    token: async () => token,
    fetcher: fetcher as never,
    contactActors,
  });

describe("ApifyPeopleSource.siteContacts", () => {
  it("stops at the first actor that brings useful contacts, does not call the second, and reports cost", async () => {
    const fetcher = runs({
      c1: () => rows([{ email: "ana@exemplo.com.br", status: "ok" }]),
      c2: () => rows([]),
    });
    const onCost = vi.fn();
    const actor1 = fakeContactActor("c1", { costPerRunUsd: 0.001, costPerSiteUsd: 0.005 });
    const actor2 = fakeContactActor("c2");
    const found = await contactSource(fetcher, [actor1, actor2]).siteContacts(
      { domain: "exemplo.com.br" },
      onCost,
    );
    expect(found).toEqual({
      people: [{ fullName: "Ana Souza", email: "ana@exemplo.com.br" }],
      personalEmails: [],
    });
    expect(starts(fetcher)).toBe(1);
    expect(onCost).toHaveBeenCalledWith(Math.round((0.001 + 0.005) * 1_000_000));
  });

  it("first actor returns empty, second finds, and cost of first is not reported", async () => {
    const fetcher = runs({
      c1: () => rows([]),
      c2: () => rows([{ email: "ana@exemplo.com.br", found: true }]),
    });
    const onCost = vi.fn();
    const actor1 = fakeContactActor("c1", {
      costPerRunUsd: 0.002,
      costPerSiteUsd: 0.003,
      contacts: () => ({ people: [], personalEmails: [] }),
    });
    const actor2 = fakeContactActor("c2", {
      costPerRunUsd: 0.001,
      costPerSiteUsd: 0.004,
    });
    const found = await contactSource(fetcher, [actor1, actor2]).siteContacts(
      { domain: "exemplo.com.br" },
      onCost,
    );
    expect(found).toEqual({
      people: [{ fullName: "Ana Souza", email: "ana@exemplo.com.br" }],
      personalEmails: [],
    });
    expect(starts(fetcher)).toBe(2);
    expect(onCost).toHaveBeenCalledTimes(1);
    expect(onCost).toHaveBeenCalledWith(Math.round((0.001 + 0.004) * 1_000_000));
  });

  it("first actor fails with 500, second finds", async () => {
    const fetcher = runs({
      c1: () => refused(500),
      c2: () => rows([{ email: "ana@exemplo.com.br" }]),
    });
    const actor1 = fakeContactActor("c1");
    const actor2 = fakeContactActor("c2");
    const found = await contactSource(fetcher, [actor1, actor2]).siteContacts({
      domain: "exemplo.com.br",
    });
    expect(found).toEqual({
      people: [{ fullName: "Ana Souza", email: "ana@exemplo.com.br" }],
      personalEmails: [],
    });
    expect(starts(fetcher)).toBe(2);
  });

  it("a 402 throws out_of_balance and does not call the second actor", async () => {
    const fetcher = runs({
      c1: () => refused(402),
      c2: () => rows([{ email: "ana@exemplo.com.br" }]),
    });
    const actor1 = fakeContactActor("c1");
    const actor2 = fakeContactActor("c2");
    const error = await contactSource(fetcher, [actor1, actor2])
      .siteContacts({ domain: "exemplo.com.br" })
      .catch((e) => e);
    expect(error).toBeInstanceOf(EnrichmentCallError);
    expect(error).toMatchObject({ kind: "out_of_balance" });
    expect(starts(fetcher)).toBe(1);
  });

  it("throws not_configured when there is no token", async () => {
    const fetcher = runs({});
    const none = new ApifyPeopleSource({
      token: async () => undefined,
      fetcher: fetcher as never,
      contactActors: [fakeContactActor("c1")],
    });
    await expect(none.siteContacts({ domain: "exemplo.com.br" })).rejects.toMatchObject({
      kind: "not_configured",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("resolves null when none finds anything", async () => {
    const fetcher = runs({
      c1: () => rows([]),
      c2: () => rows([]),
    });
    const actor1 = fakeContactActor("c1", { contacts: () => ({ people: [], personalEmails: [] }) });
    const actor2 = fakeContactActor("c2", { contacts: () => ({ people: [], personalEmails: [] }) });
    const result = await contactSource(fetcher, [actor1, actor2]).siteContacts({
      domain: "exemplo.com.br",
    });
    expect(result).toBeNull();
  });

  it("does not report cost when the actor returns found: false", async () => {
    const fetcher = runs({
      c1: () => rows([{ found: false }]),
    });
    const onCost = vi.fn();
    const actor1 = fakeContactActor("c1", { contacts: () => ({ people: [], personalEmails: [] }) });
    const result = await contactSource(fetcher, [actor1]).siteContacts(
      { domain: "exemplo.com.br" },
      onCost,
    );
    expect(result).toBeNull();
    expect(onCost).not.toHaveBeenCalled();
    expect(starts(fetcher)).toBe(1);
  });
});

describe("ApifyPeopleSource.workEmail & linkedinEmployees & companyLinkedin", () => {
  it("falls back to harvestapi company linkedin when google search finds nothing", async () => {
    const fetcher = runs({
      "apify~google-search-scraper": () => rows([{ organicResults: [] }]),
      "harvestapi~linkedin-company": () =>
        rows([{ linkedinUrl: "https://www.linkedin.com/company/acme?trk=1" }]),
    });
    const onCost = vi.fn();
    const url = await new ApifyPeopleSource({
      token: async () => "tok",
      fetcher: fetcher as never,
    }).companyLinkedin({ company: "Acme", domain: "acme.com.br" }, onCost);
    expect(url).toBe("https://www.linkedin.com/company/acme");
    expect(onCost).toHaveBeenCalledTimes(2);
  });

  it("resolves workEmail from tomba finder actors and rejects mismatched domains", async () => {
    const fetcher = runs({
      "tomba-io~linkedin-finder": () => rows([{ email: "ana@oldemployer.com" }]),
      "tomba-io~email-finder": () =>
        rows([{ data: { email: "ana.souza@acme.com.br", verified: true, score: 95 } }]),
    });
    const onCost = vi.fn();
    const found = await new ApifyPeopleSource({
      token: async () => "tok",
      fetcher: fetcher as never,
    }).workEmail(
      {
        fullName: "Ana Souza",
        domain: "acme.com.br",
        linkedinUrl: "https://linkedin.com/in/ana",
      },
      onCost,
    );
    expect(found).toEqual({ email: "ana.souza@acme.com.br", verified: true, confidence: 95 });
    expect(onCost).toHaveBeenCalledWith(10_000);
  });
});
