import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sessionCookieHeader } from "../../../packages/testkit/src/index.js";
import { createApp } from "./app.js";

const describePostgres =
  process.env.VERIFY_DATABASE === "1" && process.env.DATABASE_URL
    ? describe.sequential
    : describe.skip;

describePostgres("accounts through the router (PostgreSQL)", () => {
  it("keeps two workspaces apart and shares one account per domain", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "althius-accounts-test-"));
    const handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      dataDir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      webOrigin: "http://127.0.0.1:5173",
      authUrl: "http://127.0.0.1:5173",
    });
    const origin = "http://127.0.0.1:5173";
    const signUp = async (label: string) => {
      const response = await handles.app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({
          email: `accounts-${label}-${Date.now()}@example.test`,
          password: "test-password-123",
          name: `Accounts ${label}`,
        }),
      });
      expect(response.status).toBeLessThan(400);
      return sessionCookieHeader(response);
    };
    const call = (cookie: string, procedure: string, input: unknown = {}) =>
      handles.app.request(`/rpc/${procedure}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie, origin },
        body: JSON.stringify({ json: input }),
      });
    try {
      const first = await signUp("a");
      const second = await signUp("b");
      const created = await call(first, "accounts/create", {
        name: "Acme",
        domain: "https://www.Acme.example/pt",
      });
      expect(created.status).toBe(200);
      const again = await call(first, "accounts/create", { name: "Dup", domain: "acme.example" });
      const sameId = ((await again.json()) as { json: { id: string; name: string } }).json;
      expect(sameId.name).toBe("Acme");

      const mine = (await (await call(first, "accounts/list")).json()) as {
        json: Array<{ domain: string }>;
      };
      expect(mine.json.map((account) => account.domain)).toEqual(["acme.example"]);
      const theirs = (await (await call(second, "accounts/list")).json()) as { json: unknown[] };
      expect(theirs.json).toEqual([]);

      const crossMove = await call(second, "accounts/move", { id: sameId.id, stage: "fit" });
      expect(crossMove.status).toBe(400);
    } finally {
      await handles.stop();
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});
