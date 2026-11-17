import { describe, expect, it, vi } from "vitest";
import { COMPOSIO_MULTI_EXECUTE_TOOL } from "./composio-batch.js";
import type { RunContext } from "./run-context.js";
import type { ToolCall } from "./run-tool-gate.js";
import { connectorTool } from "./run-tools-integrations.js";

function makeContext(overrides: Partial<RunContext> = {}): {
  ctx: RunContext;
  execute: ReturnType<typeof vi.fn>;
  prepareCallMedia: ReturnType<typeof vi.fn>;
} {
  const execute = vi.fn(async function* () {
    yield { type: "result" as const, data: { ok: true } };
  });
  const prepareCallMedia = vi.fn(async (call: { args: Record<string, unknown> }) => ({
    ...call.args,
    staged: true,
  }));

  const ctx = {
    run: { id: "run-1", spaceId: "space-1", userId: "user-1" },
    bot: { id: "bot-1" },
    thread: { id: "thread-1" },
    context: {
      userId: "user-1",
      spaceId: "space-1",
      operationId: "run-1",
      traceId: "run-1",
      signal: AbortSignal.timeout(5_000),
    },
    deps: {
      connector: {
        execute,
        prepareCallMedia,
      },
      prisma: {
        artifact: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: "art-owned",
              name: "deck.pdf",
              mimeType: "application/pdf",
              storageKey: "spaces/space-1/art-owned",
            },
          ]),
        },
      },
      artifacts: {
        get: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3])),
      },
      artifactMediaUrl: (id: string) => `https://api.example.test/api/artifacts/${id}?sig=ok`,
      events: { append: vi.fn().mockResolvedValue(undefined) },
    },
    ...overrides,
  } as unknown as RunContext;

  return { ctx, execute, prepareCallMedia };
}

function makeCall(name: string, args: Record<string, unknown>): ToolCall {
  return {
    name,
    args,
    effectKey: "effect-1",
    connectorCall: { tool: name, args, executionId: "effect-1" },
    finish: (result: unknown) => result,
  } as unknown as ToolCall;
}

describe("connectorTool guards and media preparation", () => {
  it("rejects built-in Althius tools wrapped inside COMPOSIO_MULTI_EXECUTE_TOOL without calling execute", async () => {
    const { ctx, execute } = makeContext();

    const result = await connectorTool(
      ctx,
      makeCall(COMPOSIO_MULTI_EXECUTE_TOOL, {
        tools: [{ tool_slug: "web_search", arguments: { query: "althius" } }],
      }),
    );

    expect(execute).not.toHaveBeenCalled();
    expect(result).toEqual({
      error:
        '"web_search" is a built-in Althius tool, not a Composio connector tool. Call "web_search" directly instead of passing it inside COMPOSIO_MULTI_EXECUTE_TOOL.',
    });
  });

  it("reads owned artifacts through deps.prisma.artifact (scoped to run owner) before calling prepareCallMedia", async () => {
    const { ctx, execute, prepareCallMedia } = makeContext();

    await connectorTool(
      ctx,
      makeCall(COMPOSIO_MULTI_EXECUTE_TOOL, {
        tools: [{ tool_slug: "GMAIL_SEND_EMAIL", arguments: { attachment: { s3key: "attachments/art-owned" } } }],
      }),
    );

    expect(ctx.deps.prisma.artifact.findMany).toHaveBeenCalledWith({
      where: { id: { in: ["art-owned"] }, spaceId: "space-1", userId: "user-1" },
      select: { id: true, name: true, mimeType: true, storageKey: true },
    });
    expect(prepareCallMedia).toHaveBeenCalledOnce();
    const resolver = prepareCallMedia.mock.calls[0]?.[1];
    expect(await resolver.readAttachment("attachments/art-owned")).toEqual({
      name: "deck.pdf",
      mimeType: "application/pdf",
      bytes: new Uint8Array([1, 2, 3]),
    });
    expect(await resolver.readAttachment("attachments/art-other-user")).toBeUndefined();
    expect(resolver.signArtifactUrl("art-other-user")).toBeUndefined();
    expect(resolver.signArtifactUrl("art-owned")).toBe(
      "https://api.example.test/api/artifacts/art-owned?sig=ok",
    );
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ args: expect.objectContaining({ staged: true }) }),
      ctx.context,
    );
  });
});
