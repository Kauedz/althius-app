import { describe, expect, it, vi } from "vitest";
import {
  extractBrazilianPhone,
  extractCompanyFactsFromPage,
  extractGoogleRating,
  FirecrawlClient,
  htmlToPlainText,
  parseFirecrawlBaseUrl,
} from "./firecrawl-client.js";

const publicResolve = async () => [{ address: "93.184.216.34", family: 4 as const }];

describe("FirecrawlClient", () => {
  it("validates FIRECRAWL_BASE_URL and strips trailing slashes", () => {
    expect(parseFirecrawlBaseUrl("http://firecrawl:3002/")).toBe("http://firecrawl:3002");
    expect(parseFirecrawlBaseUrl(undefined)).toBeUndefined();
    expect(() => parseFirecrawlBaseUrl("ftp://firecrawl:3002")).toThrow(
      /Invalid FIRECRAWL_BASE_URL/,
    );
    expect(() => parseFirecrawlBaseUrl("http://user:pass@firecrawl:3002")).toThrow(
      /Invalid FIRECRAWL_BASE_URL/,
    );
  });

  it("blocks private/localhost/cloud-metadata URLs (SSRF) before calling Firecrawl or HTTP", async () => {
    const firecrawlFetcher = vi.fn();
    const httpFetcher = vi.fn();
    const client = new FirecrawlClient({
      baseUrl: "http://firecrawl:3002",
      firecrawlFetcher: firecrawlFetcher as never,
      httpFetcher: httpFetcher as never,
      resolveHostname: publicResolve,
    });

    expect(await client.extract("http://127.0.0.1/admin")).toBeNull();
    expect(await client.extract("http://169.254.169.254/latest/meta-data")).toBeNull();
    expect(await client.extract("http://localhost:8080/internal")).toBeNull();
    expect(firecrawlFetcher).not.toHaveBeenCalled();
    expect(httpFetcher).not.toHaveBeenCalled();
  });

  it("uses lightweight HTTP first for static pages to conserve VPS RAM", async () => {
    const html = `<html><head><title>Clinica Alpha</title></head><body><main>
      <h1>Clinica Alpha Odontologia em Sao Paulo</h1>
      <p>Atendimento especializado em implantes, ortodontia e estetica dental ha mais de 15 anos na regiao da Paulista.</p>
      <p>CNPJ: 11.222.333/0001-81 · Telefone: (11) 98765-4321 · Nota Google: 4,8 estrelas (120 avaliacoes).</p>
    </main></body></html>`;
    const firecrawlFetcher = vi.fn();
    const httpFetcher = vi.fn(
      async () =>
        new Response(html, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    );

    const client = new FirecrawlClient({
      baseUrl: "http://firecrawl:3002",
      firecrawlFetcher: firecrawlFetcher as never,
      httpFetcher: httpFetcher as never,
      resolveHostname: publicResolve,
    });

    const page = await client.extract("https://clinicaalpha.com.br/");
    expect(page?.source).toBe("http");
    expect(firecrawlFetcher).not.toHaveBeenCalled();

    const facts = extractCompanyFactsFromPage(page!);
    expect(facts.cnpjs).toEqual(["11222333000181"]);
    expect(facts.phone).toBe("11987654321");
    expect(facts.rating).toBe(4.8);
    expect(facts.reviews).toBe(120);
  });

  it("escalates JS-heavy SPA shells to self-hosted Firecrawl /v1/scrape", async () => {
    const spaHtml = `<html><head><title>App</title></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>`;
    const httpFetcher = vi.fn(
      async () =>
        new Response(spaHtml, {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    );
    const firecrawlFetcher = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("http://firecrawl:3002/v1/scrape");
      expect(JSON.parse(String(init?.body))).toMatchObject({
        url: "https://spafirm.com.br/",
        formats: ["markdown", "rawHtml"],
        onlyMainContent: true,
      });
      return Response.json({
        success: true,
        data: {
          markdown:
            "# SPA Firm Engenharia\n\nWhatsApp: https://wa.me/5519991112222\nCNPJ 11.222.333/0001-81\n4.9 estrelas no Google",
          metadata: { title: "SPA Firm Engenharia" },
        },
      });
    });

    const client = new FirecrawlClient({
      baseUrl: "http://firecrawl:3002",
      apiKey: "fc-secret",
      firecrawlFetcher: firecrawlFetcher as never,
      httpFetcher: httpFetcher as never,
      resolveHostname: publicResolve,
    });

    const page = await client.extract("https://spafirm.com.br/");
    expect(page?.source).toBe("firecrawl");
    expect(firecrawlFetcher).toHaveBeenCalledTimes(1);
    const headers = new Headers(firecrawlFetcher.mock.calls[0]?.[1]?.headers);
    expect(headers.get("authorization")).toBe("Bearer fc-secret");

    const facts = extractCompanyFactsFromPage(page!);
    expect(facts.cnpjs).toEqual(["11222333000181"]);
    expect(facts.phone).toBe("19991112222");
    expect(facts.rating).toBe(4.9);
  });

  it("falls back to lightweight HTTP when firecrawl-first fails", async () => {
    const firecrawlFetcher = vi.fn(async () => new Response("down", { status: 503 }));
    const httpFetcher = vi.fn(
      async () =>
        new Response("<html><body><p>Empresa Beta (21) 3344-5566</p></body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    );
    const client = new FirecrawlClient({
      baseUrl: "http://firecrawl:3002",
      defaultMode: "firecrawl-first",
      firecrawlFetcher: firecrawlFetcher as never,
      httpFetcher: httpFetcher as never,
      resolveHostname: publicResolve,
    });

    const page = await client.extract("https://beta.com.br/");
    expect(page?.source).toBe("http");
    expect(extractBrazilianPhone(page!.markdown)).toBe("2133445566");
  });

  it("extracts ratings, phones, and plain HTML text cleanly", () => {
    expect(extractBrazilianPhone("Fale pelo tel:+55 (31) 99988-7766")).toBe("31999887766");
    expect(extractGoogleRating("Google Maps: 4,6/5 com 85 avaliações")).toEqual({
      rating: 4.6,
      reviews: 85,
    });
    expect(
      htmlToPlainText("<title>Oi &amp; Ola</title><script>bad()</script><p>Texto</p>"),
    ).toEqual({
      title: "Oi & Ola",
      text: "Texto",
    });
  });

  it("uses only a safe same-host final URL reported by Firecrawl", async () => {
    const extractWith = async (sourceURL: string) => {
      const firecrawlFetcher = vi.fn(async () =>
        Response.json({
          success: true,
          data: {
            markdown: "# SPA Firm Engenharia\n\nCNPJ 11.222.333/0001-81",
            metadata: { sourceURL },
          },
        }),
      );
      const httpFetcher = vi.fn(async () => new Response("", { status: 200 }));
      const client = new FirecrawlClient({
        baseUrl: "http://firecrawl:3002",
        defaultMode: "firecrawl-first",
        firecrawlFetcher: firecrawlFetcher as never,
        httpFetcher: httpFetcher as never,
        resolveHostname: publicResolve,
      });
      return client.extract("https://spafirm.com.br/");
    };

    expect((await extractWith("https://spafirm.com.br/contato"))?.url).toBe(
      "https://spafirm.com.br/contato",
    );
    expect(await extractWith("http://127.0.0.1/admin")).toBeNull();
    expect(await extractWith("https://evil.example/")).toBeNull();
    expect(await extractWith("https://user:pass@spafirm.com.br/")).toBeNull();
  });
});
