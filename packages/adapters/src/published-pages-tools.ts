import path from "node:path";
import type { AdapterContext, ConnectorTool } from "@althius/adapter-kit";
import { createAdapterContext } from "@althius/adapter-kit";
import type { MessageBlock } from "@althius/contracts";
import { PUBLISHED_PAGE_ARTIFACT_MIME_TYPE } from "@althius/core";
import type { ExecutorDeps } from "./executor-deps.js";
import {
  type PublishedPageEntryInput,
  publishPageFromEntries,
  unpublishPageBySlugOrId,
} from "./published-pages-service.js";
import { attachWorkspaceFileToThread } from "./thread-artifacts.js";

export const PUBLISHED_PAGE_TOOL_NAMES: readonly string[] = ["publish_page", "unpublish_page"];
export const PUBLISHED_PAGE_TOOL_NAMES_SET: ReadonlySet<string> = new Set(
  PUBLISHED_PAGE_TOOL_NAMES,
);

export const PUBLISHED_PAGE_INSTRUCTIONS =
  "To share an interactive HTML dashboard or static page at a public link, pass a workspace folder or HTML content to publish_page (only when the user explicitly asks to share; never include secrets or personal customer data). Use unpublish_page with the slug or page id to take a published link offline.";

export const PUBLISHED_PAGE_TOOLS: ConnectorTool[] = [
  {
    name: "publish_page",
    description:
      "Publish a static HTML page or workspace folder (index.html + static assets, up to 200 files / 5 MB) to an unguessable shareable link. Scans text files for secrets and requires approval.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1, maxLength: 160 },
        path: {
          type: "string",
          minLength: 1,
          maxLength: 500,
          description: "Workspace-relative HTML file or directory containing index.html.",
        },
        html: {
          type: "string",
          minLength: 1,
          maxLength: 2_000_000,
          description: "Inline index.html content when publishing a single standalone HTML file.",
        },
      },
      required: ["title"],
      additionalProperties: false,
    },
  },
  {
    name: "unpublish_page",
    description:
      "Immediately take down a published page by id or slug so its public URL returns 404.",
    inputSchema: {
      type: "object",
      properties: {
        page_id_or_slug: { type: "string", minLength: 1, maxLength: 160 },
      },
      required: ["page_id_or_slug"],
      additionalProperties: false,
    },
  },
];

async function collectHomeEntries(
  deps: ExecutorDeps,
  botId: string,
  targetPath: string,
  adapterContext: AdapterContext,
): Promise<PublishedPageEntryInput[]> {
  const clean = targetPath.trim().replace(/^\/+/, "").replace(/\\/g, "/");
  if (!clean || clean.includes("..")) {
    throw new Error("Invalid workspace path");
  }
  const entries: PublishedPageEntryInput[] = [];
  for await (const item of deps.home.exportHome(botId, adapterContext, {
    directory: clean,
    skipHidden: true,
  })) {
    entries.push({ path: item.path, bytes: item.content });
  }
  if (entries.length > 0) return entries;

  // Fallback for a single HTML file in the bot home.
  const singleText = await deps.home.readFile(botId, clean, adapterContext).catch(() => undefined);
  if (typeof singleText === "string") {
    const ext = path.posix.extname(clean).toLowerCase();
    const targetName =
      ext === ".html" || ext === ".htm" ? "index.html" : path.posix.basename(clean);
    return [{ path: targetName, bytes: Buffer.from(singleText, "utf8") }];
  }
  throw new Error(`No files found at workspace path "${clean}"`);
}

export async function executePublishedPageTool(
  deps: ExecutorDeps,
  input: {
    name: string;
    run: { id: string; spaceId: string; userId: string; botId: string };
    groupId?: string;
    executionId: string;
    args: Record<string, unknown>;
    signal: AbortSignal;
    publish: (block: MessageBlock) => Promise<void>;
  },
): Promise<Record<string, unknown>> {
  if (!deps.publishedAppsEnabled || !deps.artifacts) {
    return { error: "Published pages are disabled" };
  }
  const apiUrl = deps.publishedAppsUrl?.apiUrl ?? "http://127.0.0.1:3100";
  const publishedAppsOrigin = deps.publishedAppsUrl?.publishedAppsOrigin;
  const adapterContext = createAdapterContext(
    { spaceId: input.run.spaceId, userId: input.run.userId },
    input.run.botId,
    input.executionId,
    input.signal,
  );

  if (input.name === "unpublish_page") {
    const idOrSlug = String(input.args.page_id_or_slug ?? "").trim();
    if (!idOrSlug) return { error: "page_id_or_slug is required" };
    try {
      const page = await unpublishPageBySlugOrId(
        { prisma: deps.prisma, apiUrl, publishedAppsOrigin },
        { spaceId: input.run.spaceId, idOrSlug },
      );
      return {
        ok: true,
        id: page.id,
        slug: page.slug,
        status: page.status,
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Could not unpublish page" };
    }
  }

  const title = String(input.args.title ?? "Published app").trim() || "Published app";
  const workspaceTarget = typeof input.args.path === "string" ? input.args.path.trim() : "";
  const html = typeof input.args.html === "string" ? input.args.html : undefined;
  if (!workspaceTarget && !html) {
    return { error: "Provide either html or a workspace path to publish" };
  }

  try {
    const entries: PublishedPageEntryInput[] = html
      ? [{ path: "index.html", bytes: Buffer.from(html, "utf8") }]
      : await collectHomeEntries(deps, input.run.botId, workspaceTarget, adapterContext);

    const { page, reused } = await publishPageFromEntries(
      {
        prisma: deps.prisma,
        artifacts: deps.artifacts,
        secrets: deps.secrets,
        apiUrl,
        publishedAppsOrigin,
      },
      {
        spaceId: input.run.spaceId,
        botId: input.run.botId,
        createdById: input.run.userId,
        title,
        entries,
        adapterContext,
      },
    );

    const cardPayload = JSON.stringify({
      id: page.id,
      slug: page.slug,
      title: page.title,
      url: page.url,
      status: page.status,
      fileCount: page.fileCount,
      totalBytes: page.totalBytes,
      publishedAt: page.publishedAt,
    });
    const attached = await attachWorkspaceFileToThread(
      {
        prisma: deps.prisma,
        artifacts: deps.artifacts,
        maxUploadSizeBytes: deps.maxUploadSizeBytes,
      },
      {
        spaceId: input.run.spaceId,
        userId: input.run.userId,
        botId: input.run.botId,
        groupId: input.groupId,
        runId: input.run.id,
        filePath: `${page.slug}.althius-published.json`,
        bytes: Buffer.from(cardPayload, "utf8"),
        mimeType: PUBLISHED_PAGE_ARTIFACT_MIME_TYPE,
        name: `${page.title}.althius-published.json`,
        description: page.url,
        operationId: `${input.executionId}:card`,
      },
    ).catch(() => undefined);
    if (attached) {
      await input.publish(attached.block);
    }

    return {
      ok: true,
      reused,
      id: page.id,
      slug: page.slug,
      title: page.title,
      url: page.url,
      fileCount: page.fileCount,
      totalBytes: page.totalBytes,
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not publish page" };
  }
}
