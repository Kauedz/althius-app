import type { AdapterContext } from "@althius/adapter-kit";
import { describe, expect, it } from "vitest";
import {
  type ComposioClient,
  ComposioConnector,
  type ComposioSession,
} from "./composio-connector.js";

type Toolkit = {
  slug: string;
  name: string;
  isNoAuth?: boolean;
  connection?: { isActive: boolean };
};

const context: AdapterContext = {
  operationId: "op-1",
  traceId: "trace-1",
  spaceId: "space-1",
  userId: "user-1",
  signal: new AbortController().signal,
};

/** A Composio client whose directory and connected accounts are plain arrays. */
function fakeConnector(
  directory: Toolkit[],
  connectedSlugs: string[] = [],
  options: { directoryFails?: boolean } = {},
) {
  const authorized: string[] = [];
  const session = {
    sessionId: "catalog-session",
    toolkits: async (query?: { isConnected?: boolean }) => {
      if (options.directoryFails && !query?.isConnected) throw new Error("directory unavailable");
      return {
        items: query?.isConnected
          ? directory
              .filter((toolkit) => connectedSlugs.includes(toolkit.slug))
              .map((toolkit) => ({ ...toolkit, connection: { isActive: true } }))
          : directory.map((toolkit) => ({ isNoAuth: false, ...toolkit })),
      };
    },
    authorize: async (slug: string) => {
      authorized.push(slug);
      return { id: `request-${slug}`, redirectUrl: `https://auth.example.test/${slug}` };
    },
  } as unknown as ComposioSession;
  const client: ComposioClient = {
    create: async () => session,
    sessions: { use: async () => session },
    connectedAccounts: {} as ComposioClient["connectedAccounts"],
  };
  return { connector: new ComposioConnector({ client }), authorized };
}

describe("Composio catalog curation", () => {
  it("lists only curated toolkits and decorates them", async () => {
    const { connector } = fakeConnector([
      { slug: "gmail", name: "Gmail" },
      { slug: "unipile", name: "Unipile" },
      { slug: "zzz_tool", name: "Zzz Tool" },
    ]);

    const items = await connector.catalog(context);

    expect(items.map((item) => item.slug)).toEqual(["gmail"]);
    expect(items[0]?.category).toBe("communication");
    expect(items[0]?.description?.length).toBeGreaterThan(0);
    expect(items[0]?.connectorId).toBe("composio");
  });

  it("keeps a connected toolkit that is not curated", async () => {
    const { connector } = fakeConnector(
      [
        { slug: "gmail", name: "Gmail" },
        { slug: "zzz_tool", name: "Zzz Tool" },
      ],
      ["zzz_tool"],
    );

    const items = await connector.catalog(context);
    const legacy = items.find((item) => item.slug === "zzz_tool");

    expect(legacy?.connected).toBe(true);
    expect(legacy?.category).toBeNull();
    expect(items.map((item) => item.slug).sort()).toEqual(["gmail", "zzz_tool"]);
  });

  it("matches directory slugs in any case", async () => {
    const { connector } = fakeConnector([{ slug: "GMAIL", name: "Gmail" }]);

    const items = await connector.catalog(context);

    expect(items).toHaveLength(1);
    expect(items[0]?.category).toBe("communication");
  });

  it("refuses to begin a connection for a toolkit outside the catalog", async () => {
    const { connector, authorized } = fakeConnector([
      { slug: "gmail", name: "Gmail" },
      { slug: "zzz_tool", name: "Zzz Tool" },
    ]);

    await expect(
      connector.begin(
        { provider: "zzz_tool", redirectUrl: "https://app.example.test/cb" },
        context,
      ),
    ).rejects.toThrow(/not available/);
    expect(authorized).toEqual([]);

    const started = await connector.begin(
      { provider: "gmail", redirectUrl: "https://app.example.test/cb" },
      context,
    );
    expect(started.authorizationUrl).toBe("https://auth.example.test/gmail");
    expect(authorized).toEqual(["gmail"]);
  });

  it("lets a directory failure propagate instead of showing an empty catalog", async () => {
    const { connector } = fakeConnector([{ slug: "gmail", name: "Gmail" }], [], {
      directoryFails: true,
    });

    await expect(connector.catalog(context)).rejects.toThrow("directory unavailable");
  });

  it("returns an empty catalog when the directory is empty", async () => {
    const { connector } = fakeConnector([]);

    await expect(connector.catalog(context)).resolves.toEqual([]);
  });

  it("lets a connected non-curated toolkit reconnect", async () => {
    const { connector, authorized } = fakeConnector(
      [{ slug: "zzz_tool", name: "Zzz Tool" }],
      ["zzz_tool"],
    );

    await connector.begin(
      { provider: "zzz_tool", redirectUrl: "https://app.example.test/cb" },
      context,
    );

    expect(authorized).toEqual(["zzz_tool"]);
  });
});
