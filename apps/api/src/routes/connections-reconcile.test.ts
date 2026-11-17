import type { PrismaClient } from "@althius/db";
import { createRouterClient } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

describe("connections.catalog concrete account reconciliation", () => {
  it("heals pending rows to active account ids and flags missing concrete accounts as error", async () => {
    const rows = [
      {
        id: "conn-heal",
        provider: "apify",
        providerRef: "req_old",
        displayName: "Apify",
        status: "pending",
      },
      {
        id: "conn-dead",
        provider: "whatsapp",
        providerRef: "ca_404_deleted",
        displayName: "WhatsApp",
        status: "connected",
      },
    ];
    const connection = {
      findMany: vi.fn(async () => rows.map((row) => ({ ...row }))),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id?: string | { in: string[] }; status: string };
          data: { status?: string; providerRef?: string };
        }) => {
          const ids =
            typeof where.id === "string"
              ? [where.id]
              : Array.isArray(where.id?.in)
                ? where.id.in
                : [];
          let count = 0;
          for (const row of rows) {
            if (!ids.includes(row.id) || row.status !== where.status) continue;
            if (data.status) row.status = data.status;
            if (data.providerRef) row.providerRef = data.providerRef;
            count += 1;
          }
          return { count };
        },
      ),
    };
    const prisma = {
      connection,
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({ connection })),
    } as unknown as PrismaClient;

    const provider = {
      describe: () => ({ id: "composio" }),
      catalog: vi.fn(async () => [
        {
          connectorId: "composio",
          slug: "apify",
          name: "Apify",
          logo: null,
          connected: true,
          noAuth: false,
        },
      ]),
      listActiveAccounts: vi.fn(async () => [{ id: "ca_apify_live", externalId: "apify" }]),
      listReconnectRefs: vi.fn(async () => []),
    };

    const client = createRouterClient(
      createRouter({
        prisma,
        connectors: { managed: () => provider },
        env: {
          defaultProvider: "fake",
          defaultModel: "fake-model",
          webOrigin: "http://127.0.0.1:5173",
          screenProxySecret: "fake-test-secret",
          sandboxProvider: "fake",
        },
      } as unknown as RouterDeps),
      {
        context: {
          actor: {
            spaceId: "workspace-1",
            userId: "user-1",
            email: "user@althius.test",
            isDeploymentOwner: true,
          },
        } as never,
      },
    );

    await client.connections.catalog({ connectorId: "composio" });

    expect(rows[0]).toMatchObject({ status: "connected", providerRef: "ca_apify_live" });
    expect(rows[1]).toMatchObject({ status: "error", providerRef: "ca_404_deleted" });
  });
});
