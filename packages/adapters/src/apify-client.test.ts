import { describe, expect, it, vi } from "vitest";
import { APIFY_MAX_CHARGE_PER_RUN_USD, runApifyActor } from "./apify-client.js";
import { EnrichmentCallError } from "./enrichment.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const run = (fetcher: typeof fetch) =>
  runApifyActor({ token: "tok", actorId: "acme~finder", input: { q: 1 }, fetcher });

describe("runApifyActor", () => {
  it("runs the actor with the key, a time limit and a cost ceiling, and returns its rows", async () => {
    const fetcher = vi.fn(async () => json([{ name: "Ada" }]));
    const rows = await run(fetcher as never);
    expect(rows).toEqual([{ name: "Ada" }]);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/acts/acme~finder/run-sync-get-dataset-items?");
    expect(url).toContain(`maxTotalChargeUsd=${APIFY_MAX_CHARGE_PER_RUN_USD}`);
    expect(url).toContain("timeout=40");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect(init.body).toBe(JSON.stringify({ q: 1 }));
  });

  it("answers no rows when the run produced none or something that is not a list", async () => {
    expect(await run(vi.fn(async () => json([])) as never)).toEqual([]);
    expect(await run(vi.fn(async () => json({ error: "x" })) as never)).toEqual([]);
  });

  it("tells an account with no credit from a passing fault", async () => {
    const refused = await run(vi.fn(async () => json({}, 402)) as never).catch((e) => e);
    expect(refused).toBeInstanceOf(EnrichmentCallError);
    expect(refused).toMatchObject({ kind: "out_of_balance", status: 402 });

    const limit = await run(
      vi.fn(async () =>
        json(
          { error: { type: "platform-usage-limit", message: "Monthly usage limit reached" } },
          403,
        ),
      ) as never,
    ).catch((e) => e);
    expect(limit).toMatchObject({ kind: "out_of_balance" });

    const forbidden = await run(
      vi.fn(async () => json({ error: { type: "forbidden" } }, 403)) as never,
    ).catch((e) => e);
    expect(forbidden).toMatchObject({ kind: "unavailable", status: 403 });
  });

  it("calls a rejected key not set up, and anything else unavailable, without the service's words", async () => {
    const rejected = await run(vi.fn(async () => json({}, 401)) as never).catch((e) => e);
    expect(rejected).toMatchObject({ kind: "not_configured", status: 401 });

    const broken = await run(vi.fn(async () => json({}, 500)) as never).catch((e) => e);
    expect(broken).toMatchObject({ kind: "unavailable", status: 500 });
    expect(String(broken)).not.toMatch(/tok|apify/i);

    const down = await run(
      vi.fn(async () => {
        throw new Error("socket hang up tok");
      }) as never,
    ).catch((e) => e);
    expect(down).toMatchObject({ kind: "unavailable" });
    expect(String(down)).not.toMatch(/tok/);
  });
});
