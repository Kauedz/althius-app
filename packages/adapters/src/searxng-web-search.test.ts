import type { AdapterContext } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  normalizeSearxngResultUrl,
  parseSearxngUrl,
  SEARXNG_DEFAULT_URL,
  SearxngWebSearchProvider,
} from "./searxng-web-search.js";
import type { WebSearchError } from "./tavily-web-search.js";

const context: AdapterContext = {
  operationId: "op",
  traceId: "trace",
  spaceId: "ws",
  userId: "user",
  signal: new AbortController().signal,
};

describe("normalizeSearxngResultUrl", () => {
  it("rewrites Brave /go/v1 redirects that arrive with an empty host", () => {
    expect(normalizeSearxngResultUrl("http:///go/v1/abcDEF")).toBe(
      "https://search.brave.com/go/v1/abcDEF",
    );
    expect(normalizeSearxngResultUrl("/go/v1/abcDEF")).toBe(
      "https://search.brave.com/go/v1/abcDEF",
    );
    expect(normalizeSearxngResultUrl("https://www.vagas.com.br/vagas/123")).toBe(
      "https://www.vagas.com.br/vagas/123",
    );
  });
});

describe("SearXNG web search adapter", () => {
  it("queries GET /search?q=...&format=json&language=pt-BR and returns title, url, snippet and engine", async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({
        query: "empresas de software em são paulo",
        results: [
          {
            url: "https://www.torressantiago.adv.br/",
            title: "Torres Santiago",
            content: "Advocacia empresarial em São Paulo",
            engine: "duckduckgo",
            engines: ["duckduckgo", "bing"],
          },
          {
            url: "https://almeidaprado.adv.br/",
            title: "Almeida Prado",
            content: "Consultoria jurídica",
            engines: ["brave"],
          },
          {
            url: "ftp://files.example.test/doc.pdf",
            title: "Ignored FTP",
            content: "not web",
            engine: "bing",
          },
        ],
      }),
    );

    const provider = new SearxngWebSearchProvider({
      baseUrl: "http://searxng:8080/",
      fetcher: fetcher as never,
    });
    expect(provider.describe()).toMatchObject({
      id: "searxng",
      contractVersion: "1",
      capabilities: { search: true, keyless: true, native: false },
    });

    const hits = await provider.search(
      { query: "empresas de software em são paulo", maxResults: 10 },
      context,
    );

    expect(hits).toEqual([
      {
        url: "https://www.torressantiago.adv.br/",
        title: "Torres Santiago",
        snippet: "Advocacia empresarial em São Paulo",
        engine: "duckduckgo",
      },
      {
        url: "https://almeidaprado.adv.br/",
        title: "Almeida Prado",
        snippet: "Consultoria jurídica",
        engine: "brave",
      },
    ]);

    const calledUrl = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(calledUrl.origin).toBe("http://searxng:8080");
    expect(calledUrl.pathname).toBe("/search");
    expect(calledUrl.searchParams.get("q")).toBe("empresas de software em são paulo");
    expect(calledUrl.searchParams.get("format")).toBe("json");
    expect(calledUrl.searchParams.get("language")).toBe("pt-BR");
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("GET");
  });

  it("forwards timeRange as SearXNG time_range", async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({
        results: [{ url: "https://a.example.com/", title: "A", content: "1", engine: "bing" }],
      }),
    );
    const provider = new SearxngWebSearchProvider({ fetcher: fetcher as never });
    await provider.search({ query: "vendas", maxResults: 5, timeRange: "week" }, context);
    const calledUrl = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(calledUrl.searchParams.get("time_range")).toBe("week");
  });

  it("respects maxResults and uses the default internal URL", async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({
        results: [
          { url: "https://a.example.com/", title: "A", content: "1", engine: "bing" },
          { url: "https://b.example.com/", title: "B", content: "2", engine: "mojeek" },
          { url: "https://c.example.com/", title: "C", content: "3", engine: "qwant" },
        ],
      }),
    );
    const provider = new SearxngWebSearchProvider({ fetcher: fetcher as never });
    const hits = await provider.search({ query: "clinica", maxResults: 2 }, context);
    expect(hits).toHaveLength(2);
    expect(String(fetcher.mock.calls[0]?.[0]).startsWith(`${SEARXNG_DEFAULT_URL}/search?`)).toBe(
      true,
    );
  });

  it("throws a 403 WebSearchError when JSON format is disabled", async () => {
    const fetcher = vi.fn(async () => new Response("Forbidden", { status: 403 }));
    const provider = new SearxngWebSearchProvider({ fetcher: fetcher as never });
    await expect(provider.search({ query: "software sp" }, context)).rejects.toMatchObject({
      name: "WebSearchError",
      status: 403,
      code: "http",
    } satisfies Partial<WebSearchError>);
  });

  it("returns an empty list when SearXNG returns no results", async () => {
    const fetcher = vi.fn(async () => Response.json({ results: [], unresponsive_engines: [] }));
    const provider = new SearxngWebSearchProvider({ fetcher: fetcher as never });
    await expect(provider.search({ query: "termo raro" }, context)).resolves.toEqual([]);
  });

  it("detects captcha in unresponsive_engines when no results are returned", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({
        results: [],
        unresponsive_engines: [
          ["duckduckgo", "CAPTCHA"],
          ["bing", "Suspended"],
        ],
      }),
    );
    const provider = new SearxngWebSearchProvider({ fetcher: fetcher as never });
    await expect(provider.search({ query: "software" }, context)).rejects.toMatchObject({
      name: "WebSearchError",
      status: 429,
      code: "captcha",
    } satisfies Partial<WebSearchError>);
  });

  it("detects an HTML captcha page returned instead of JSON", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response("<html><body>Please complete the CAPTCHA to continue</body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    );
    const provider = new SearxngWebSearchProvider({ fetcher: fetcher as never });
    await expect(provider.search({ query: "software" }, context)).rejects.toMatchObject({
      name: "WebSearchError",
      status: 429,
      code: "captcha",
    } satisfies Partial<WebSearchError>);
  });

  it("propagates timeout aborts", async () => {
    const fetcher = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const provider = new SearxngWebSearchProvider({ fetcher: fetcher as never });
    await expect(
      provider.search({ query: "software", signal: AbortSignal.timeout(10) }, context),
    ).rejects.toThrow();
  });

  it("rejects empty queries and invalid base URLs", async () => {
    const provider = new SearxngWebSearchProvider({ fetcher: vi.fn() as never });
    await expect(provider.search({ query: "   " }, context)).rejects.toMatchObject({
      name: "WebSearchError",
      code: "invalid_request",
    } satisfies Partial<WebSearchError>);
    expect(() => parseSearxngUrl("")).toThrow();
    expect(() => parseSearxngUrl("ftp://searxng:8080")).toThrow();
    expect(() => parseSearxngUrl("http://user:pass@searxng:8080")).toThrow();
    expect(parseSearxngUrl("http://searxng:8080///")).toBe("http://searxng:8080");
  });
});
