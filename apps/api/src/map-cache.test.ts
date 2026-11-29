import { beforeEach, describe, expect, it, vi } from "vitest";
import { cachedMapQuery, clearMapCache } from "./map-cache.js";

beforeEach(() => clearMapCache());

describe("cachedMapQuery", () => {
  it("asks the database once for the same question, also while the first answer is still coming", async () => {
    const load = vi.fn(async () => ({ count: 3 }));
    const [first, second] = await Promise.all([
      cachedMapQuery({ box: 1 }, load),
      cachedMapQuery({ box: 1 }, load),
    ]);
    expect(first).toBe(second);
    expect(await cachedMapQuery({ box: 1 }, load)).toEqual({ count: 3 });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("keeps different questions apart", async () => {
    const load = vi.fn(async () => 1);
    await cachedMapQuery({ box: 1 }, load);
    await cachedMapQuery({ box: 2 }, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("asks again once the answer is old", async () => {
    const load = vi.fn(async () => 1);
    await cachedMapQuery("q", load, 0);
    await cachedMapQuery("q", load, 60_000);
    expect(load).toHaveBeenCalledTimes(1);
    await cachedMapQuery("q", load, 3 * 60_000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("forgets a question that failed, so the next ask tries again", async () => {
    const load = vi
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce(7);
    await expect(cachedMapQuery("q", load)).rejects.toThrow("timeout");
    expect(await cachedMapQuery("q", load)).toBe(7);
  });
});
