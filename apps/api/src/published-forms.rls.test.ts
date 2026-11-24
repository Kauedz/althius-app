import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";

const seen = vi.hoisted(() => [] as Array<{ site: string; context: unknown }>);
vi.mock("@althius/db", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  submitPublishedForm: vi.fn(async () => {
    seen.push({
      site: "submit",
      context: (await original<Record<string, any>>()).currentDbContext(),
    });
    return { ok: true, submissionId: "sub1", spaceId: "s1", message: "ok" };
  }),
}));

const { currentDbContext } = await import("@althius/db");
const { mountPublicFormRoutes } = await import("./published-forms.js");

function makeApp(successMessage = "Ok") {
  const app = new Hono();
  mountPublicFormRoutes(app, {
    prisma: {
      publishedForm: {
        findFirst: vi.fn(async () => {
          seen.push({ site: "read", context: currentDbContext() });
          return {
            title: "Form",
            description: null,
            submitLabel: "Enviar",
            successMessage,
            consentLabel: "Consent",
            privacyText: null,
            fields: [],
          };
        }),
      },
    } as never,
    enabled: true,
  });
  return app;
}

describe("public form routes RLS context", () => {
  it("runs reads and writes with a system context", async () => {
    seen.length = 0;
    const app = makeApp();
    const slug = "abcdefghijklmnop";

    const getRes = await app.request(`/api/f/${slug}`);
    expect(getRes.status).toBe(200);

    const postRes = await app.request(`/api/f/${slug}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ values: {}, consent: true }),
    });
    expect(postRes.status).toBe(200);

    expect(seen).toEqual([
      { site: "read", context: { kind: "system", reason: "published-form-public-read" } },
      { site: "submit", context: { kind: "system", reason: "published-form-public-submit" } },
    ]);
  });
});

describe("public form page", () => {
  it("only runs its own script, even when the form text tries to close the tag", async () => {
    const app = makeApp("Obrigado</script><script>alert(1)</script>");
    const res = await app.request("/api/f/abcdefghijklmnop");
    const html = await res.text();

    const csp = res.headers.get("content-security-policy") ?? "";
    const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(csp).toContain("default-src 'none'");
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html).toContain(`<script nonce="${nonce}">`);
    expect(html).toContain("Obrigado\\u003c/script>");
  });
});
