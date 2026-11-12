import { describe, expect, it } from "vitest";
import type { ExecutorDeps } from "./executor-deps.js";
import { connectorTrustKeys, createRunTrustLoaders } from "./run-trust.js";

describe("connectorTrustKeys", () => {
  const providers = ["gmail", "slack"];

  it("keys a batch by the app each action reaches", () => {
    expect(
      connectorTrustKeys(
        ["GMAIL_LIST_THREADS", "SLACK_LIST_CHANNELS", "NOTION_SEARCH"],
        { connectorId: "composio" },
        "composio",
        providers,
      ),
    ).toEqual(["kind:composio:gmail", "kind:composio:slack", "kind:composio:notion_search"]);
  });

  it("keeps the same action on two MCP servers apart", () => {
    const keys = (resourceId: string) =>
      connectorTrustKeys(
        ["GMAIL_LIST_THREADS"],
        { connectorId: "mcp", resourceId },
        "mcp",
        providers,
      );
    expect(keys("server-a")).toEqual(["resource:mcp:server-a:gmail"]);
    expect(keys("server-b")).not.toEqual(keys("server-a"));
  });

  it("keys a call that is not a batch by its connection", () => {
    expect(
      connectorTrustKeys(undefined, { connectorId: "mcp", resourceId: "server-a" }, "mcp", []),
    ).toEqual(["resource:mcp:server-a"]);
  });
});

describe("receivedOutsideMessage", () => {
  type Row = {
    runId: string;
    claimedAt: Date | null;
    originTrigger: string | null;
    userId: string;
    blocks: Array<{ kind: string }>;
  };
  const owner = "owner-1";
  const row = (patch: Partial<Row>): Row => ({
    runId: "run-1",
    claimedAt: new Date(),
    originTrigger: null,
    userId: owner,
    blocks: [{ kind: "text" }],
    ...patch,
  });

  /** Applies the three kinds of clause the trust check writes, over a few rows. */
  function trustFor(rows: Row[]) {
    const matches = (item: Row, clause: Record<string, unknown>): boolean => {
      if ("message" in clause) return item.blocks.some((block) => block.kind === "channel_message");
      return Object.entries(clause).every(([key, want]) => {
        const have = item[key as keyof Row];
        if (want && typeof want === "object" && "not" in want)
          return have !== (want as { not: unknown }).not;
        return have === want;
      });
    };
    const prisma = {
      steeringMessage: {
        findFirst: async ({ where }: { where: Record<string, unknown> }) => {
          const { OR, runId, claimedAt } = where as {
            OR: Array<Record<string, unknown>>;
            runId: string;
            claimedAt: { not: null };
          };
          return (
            rows.find(
              (item) =>
                item.runId === runId &&
                item.claimedAt !== claimedAt.not &&
                OR.some((clause) => matches(item, clause)),
            ) ?? null
          );
        },
      },
    };
    return createRunTrustLoaders({ prisma } as unknown as ExecutorDeps, {
      run: { userId: owner, spaceId: "space-1", trigger: "user" },
      runId: "run-1",
      botId: "bot-1",
      taskPrompt: "",
      ownerStartedRun: true,
      messagingChannelRun: false,
      sourceMessage: null,
      connectedPlugins: [],
    });
  }

  it("does not count the owner's own message from a chat app they linked", async () => {
    const trust = trustFor([row({ originTrigger: "messaging" })]);
    expect(await trust.receivedOutsideMessage()).toBe(false);
  });

  it("does not count a follow-up typed in the app", async () => {
    expect(await trustFor([row({})]).receivedOutsideMessage()).toBe(false);
  });

  it("counts a webhook, even one stored under the owner", async () => {
    const trust = trustFor([row({ originTrigger: "webhook" })]);
    expect(await trust.receivedOutsideMessage()).toBe(true);
  });

  it("counts a message another person sent through a chat app", async () => {
    const trust = trustFor([row({ originTrigger: "messaging", userId: "someone-else" })]);
    expect(await trust.receivedOutsideMessage()).toBe(true);
  });

  it("counts a group channel message, even from the owner's own linked account", async () => {
    const trust = trustFor([
      row({ originTrigger: "messaging", blocks: [{ kind: "channel_message" }] }),
    ]);
    expect(await trust.receivedOutsideMessage()).toBe(true);
  });

  it("ignores a message the run has not taken in yet", async () => {
    const trust = trustFor([row({ originTrigger: "webhook", claimedAt: null })]);
    expect(await trust.receivedOutsideMessage()).toBe(false);
  });
});
