import { describe, expect, it, vi } from "vitest";
import type { ExecutorDeps } from "./executor-deps.js";
import { executePublishedPageTool } from "./published-pages-tools.js";
import { selectBuiltinToolsForRun } from "./run-tool-selection.js";

function makeMemoryArtifacts() {
  const store = new Map<string, Uint8Array>();
  let seq = 0;
  return {
    store,
    api: {
      describe: () => ({
        id: "mem",
        contractVersion: "1",
        adapterVersion: "1",
        capabilities: { stream: false },
      }),
      put: async (artifact: { bytes: Uint8Array }) => {
        seq += 1;
        const id = `art-${seq}`;
        store.set(id, artifact.bytes);
        return { id, hash: `h-${seq}` };
      },
      get: async (id: string) => {
        const bytes = store.get(id);
        if (!bytes) throw new Error("missing");
        return bytes;
      },
      remove: async (id: string) => {
        store.delete(id);
      },
    },
  };
}

describe("F7 published page tools", () => {
  const baseSelection = {
    graphicalToolsAllowed: false,
    groupId: null,
    trigger: "user",
    semanticMemoryEnabled: false,
    messagingChannelRun: false,
  };

  it("hides publish_page and unpublish_page when publishedAppsEnabled is false", () => {
    const off = selectBuiltinToolsForRun({ ...baseSelection, publishedAppsEnabled: false }).map(
      (t) => t.name,
    );
    expect(off).not.toContain("publish_page");
    expect(off).not.toContain("unpublish_page");

    const on = selectBuiltinToolsForRun({ ...baseSelection, publishedAppsEnabled: true }).map(
      (t) => t.name,
    );
    expect(on).toContain("publish_page");
    expect(on).toContain("unpublish_page");
  });

  it("publishes idempotently, enforces 60s cooldown on edits, refuses secrets, and unpublishes", async () => {
    const artifacts = makeMemoryArtifacts();
    const rows: Array<Record<string, unknown>> = [];
    const prisma = {
      publishedPage: {
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
          if (where.OR) {
            const orList = where.OR as Array<Record<string, string>>;
            return (
              rows.find(
                (r) =>
                  r.spaceId === where.spaceId &&
                  orList.some(
                    (cond) => (cond.id && r.id === cond.id) || (cond.slug && r.slug === cond.slug),
                  ),
              ) ?? null
            );
          }
          return (
            [...rows]
              .reverse()
              .find(
                (r) =>
                  r.spaceId === where.spaceId &&
                  r.botId === where.botId &&
                  (!where.contentHash || r.contentHash === where.contentHash) &&
                  (!where.status || r.status === where.status),
              ) ?? null
          );
        }),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const row = {
            id: `page-${rows.length + 1}`,
            unpublishedAt: null,
            ...data,
          };
          rows.push(row);
          return row;
        }),
        update: vi.fn(
          async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
            const row = rows.find((r) => r.id === where.id)!;
            Object.assign(row, data);
            return row;
          },
        ),
      },
      artifact: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: "card-1",
          ...data,
        })),
      },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
    };

    const deps = {
      prisma: prisma as unknown as ExecutorDeps["prisma"],
      artifacts: artifacts.api,
      secrets: ["super-secret-token-value"],
      publishedAppsEnabled: true,
      publishedAppsUrl: { apiUrl: "https://app.example.com" },
    } as unknown as ExecutorDeps;

    const run = { id: "run-1", spaceId: "space-1", userId: "user-1", botId: "bot-1" };
    const signal = new AbortController().signal;

    // 1. Secret leak is refused
    const rejected = await executePublishedPageTool(deps, {
      name: "publish_page",
      run,
      executionId: "exec-sec",
      args: { title: "Bad", html: "<script>const x='super-secret-token-value'</script>" },
      signal,
      publish: async () => {},
    });
    expect(rejected.error).toMatch(/secret/i);

    // 2. Clean publish creates immutable bundle and returns public link
    const first = await executePublishedPageTool(deps, {
      name: "publish_page",
      run,
      executionId: "exec-1",
      args: { title: "Sales KPI", html: "<!doctype html><h1>Q4</h1>" },
      signal,
      publish: async () => {},
    });
    expect(first.ok).toBe(true);
    expect(first.reused).toBe(false);
    expect(String(first.slug).length).toBeGreaterThanOrEqual(16);
    expect(String(first.url)).toMatch(/^https:\/\/app\.example\.com\/api\/p\//);

    // 3. Re-publishing identical content is idempotent
    const second = await executePublishedPageTool(deps, {
      name: "publish_page",
      run,
      executionId: "exec-2",
      args: { title: "Sales KPI", html: "<!doctype html><h1>Q4</h1>" },
      signal,
      publish: async () => {},
    });
    expect(second.ok).toBe(true);
    expect(second.reused).toBe(true);
    expect(second.id).toBe(first.id);

    // 4. Different content inside 60s window hits rate guard
    const rateLimited = await executePublishedPageTool(deps, {
      name: "publish_page",
      run,
      executionId: "exec-3",
      args: { title: "Sales KPI v2", html: "<!doctype html><h1>Q4 v2</h1>" },
      signal,
      publish: async () => {},
    });
    expect(rateLimited.error).toMatch(/Wait/i);

    // 5. Unpublish marks page unpublished
    const unpub = await executePublishedPageTool(deps, {
      name: "unpublish_page",
      run,
      executionId: "exec-4",
      args: { page_id_or_slug: String(first.slug) },
      signal,
      publish: async () => {},
    });
    expect(unpub).toMatchObject({ ok: true, id: first.id, status: "unpublished" });
  });
});
