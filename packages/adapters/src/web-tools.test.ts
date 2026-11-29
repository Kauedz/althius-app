import type { AdapterContext, WebFetchProvider } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { fetchCandidates, webFetchFromTool } from "./web-tools.js";

const context = {} as AdapterContext;

describe("fetchCandidates", () => {
  it("tries a bare domain with https, then www, then plain http", () => {
    expect(fetchCandidates("althius.com.br")).toEqual([
      "https://althius.com.br",
      "https://www.althius.com.br",
      "http://althius.com.br",
    ]);
    // Already with www: no repeated address.
    expect(fetchCandidates("  www.acme.com/produtos ")).toEqual([
      "https://www.acme.com/produtos",
      "http://www.acme.com/produtos",
    ]);
  });

  it("leaves an address that names its scheme as it is, and has none for nothing", () => {
    expect(fetchCandidates("https://acme.com/a")).toEqual(["https://acme.com/a"]);
    expect(fetchCandidates("http://acme.com")).toEqual(["http://acme.com"]);
    expect(fetchCandidates("   ")).toEqual([]);
  });
});

describe("webFetchFromTool", () => {
  const provider = (fetch: WebFetchProvider["fetch"]) =>
    ({ describe: vi.fn(), fetch }) as unknown as WebFetchProvider;

  it("reads a site typed without its scheme, trying the next form when one fails", async () => {
    const fetch = vi.fn(async ({ url }: { url: string }) => {
      if (url === "https://althius.com.br") throw new Error("certificate for the www form only");
      return { url, title: "Althius", text: "Revenue OS" };
    });
    const result = await webFetchFromTool(provider(fetch as never), context, {
      url: "althius.com.br",
    });
    expect(result).toMatchObject({ url: "https://www.althius.com.br", title: "Althius" });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("answers the error and what to do instead when no form loads", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("down");
    });
    const result = (await webFetchFromTool(provider(fetch as never), context, {
      url: "acme.example",
    })) as { error: string; hint: string };
    expect(result.error).toBe("down");
    expect(result.hint).toContain("web_search");
    expect(result.hint).toContain("never ask the person");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("asks for a url when there is none", async () => {
    expect(await webFetchFromTool(provider(vi.fn() as never), context, {})).toEqual({
      error: "url is required",
    });
  });
});
