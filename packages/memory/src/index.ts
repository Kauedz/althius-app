import type {
  AdapterContext,
  MemoryCommitRequest,
  MemoryExportRequest,
  MemoryReadRequest,
  MemoryRemoveRequest,
  MemoryRevision,
  MemorySearchRequest,
  MemorySearchResult,
  MemorySnapshot,
  MemoryStore,
  PortableFile,
} from "@althius/adapter-kit";
import { MEMORY_REVISION_CONFLICT_ERROR } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { Prisma, withTransactionRetry } from "@althius/db";

const MAX_SEARCH_RESULTS = 8;

const SPACE_KNOWLEDGE_FILES = [
  "icp.md",
  "personas.md",
  "offer.md",
  "cases.md",
  "objections.md",
  "tone.md",
] as const;

function isSpaceSharedPath(path: string): boolean {
  if (path.startsWith("vault/") || path.startsWith("proposals/")) return true;
  return (SPACE_KNOWLEDGE_FILES as readonly string[]).includes(path);
}

function dedupeByPath<T extends { path: string }>(docs: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const doc of docs) {
    if (seen.has(doc.path)) continue;
    seen.add(doc.path);
    out.push(doc);
  }
  return out;
}

/** The distinct lower-case words of a query, so a longer question still finds a document with only some of them. */
function queryWords(query: string): string[] {
  return [
    ...new Set(
      query
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((word) => word.length >= 2),
    ),
  ];
}

export class MarkdownMemoryStore implements MemoryStore {
  constructor(private readonly prisma: PrismaClient) {}

  describe() {
    return {
      id: "markdown",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { search: true, revisions: true, markdownPortable: true },
    };
  }

  async read(request: MemoryReadRequest, context: AdapterContext): Promise<MemorySnapshot> {
    const sharedPath =
      request.scope === "user" && request.path ? isSpaceSharedPath(request.path) : false;
    const where =
      request.scope === "bot" || (request.path && !sharedPath)
        ? {
            spaceId: context.spaceId,
            userId: context.userId,
            scope: request.scope,
            ...(request.botId ? { botId: request.botId } : {}),
            ...(request.path ? { path: request.path } : {}),
          }
        : request.path
          ? {
              spaceId: context.spaceId,
              scope: request.scope,
              ...(request.botId ? { botId: request.botId } : {}),
              path: request.path,
            }
          : {
              spaceId: context.spaceId,
              scope: request.scope,
              ...(request.botId ? { botId: request.botId } : {}),
              OR: [
                { userId: context.userId },
                { path: { startsWith: "vault/" } },
                { path: { startsWith: "proposals/" } },
                { path: { in: [...SPACE_KNOWLEDGE_FILES] } },
              ],
            };
    const documents = dedupeByPath(
      await this.prisma.memoryDocument.findMany({
        where,
        orderBy: [{ updatedAt: "desc" }, { path: "asc" }],
      }),
    );
    return {
      documents: documents.map((doc) => ({
        id: doc.id,
        path: doc.path,
        content: doc.content,
        revision: doc.revision,
        updatedAt: doc.updatedAt.toISOString(),
      })),
    };
  }

  async search(
    request: MemorySearchRequest,
    context: AdapterContext,
  ): Promise<MemorySearchResult[]> {
    const where =
      request.scope === "bot"
        ? {
            spaceId: context.spaceId,
            userId: context.userId,
            scope: "bot",
            ...(request.botId ? { botId: request.botId } : {}),
          }
        : {
            spaceId: context.spaceId,
            ...(request.scope === "all" ? {} : { scope: request.scope }),
            ...(request.botId ? { botId: request.botId } : {}),
            OR: [
              { userId: context.userId },
              { scope: "user", path: { startsWith: "vault/" } },
              { scope: "user", path: { startsWith: "proposals/" } },
              { scope: "user", path: { in: [...SPACE_KNOWLEDGE_FILES] } },
            ],
          };
    const documents = dedupeByPath(await this.prisma.memoryDocument.findMany({ where }));
    const words = queryWords(request.query);
    return documents
      .map((doc) => {
        const content = doc.content.toLowerCase();
        const path = doc.path.toLowerCase();
        const matched = words.filter((word) => content.includes(word) || path.includes(word));
        return { doc, matched };
      })
      .filter(({ matched }) => matched.length > 0)
      .sort((left, right) => right.matched.length - left.matched.length)
      .slice(0, MAX_SEARCH_RESULTS)
      .map(({ doc, matched }) => ({
        path: doc.path,
        snippet: snippet(doc.content, matched[0]!),
        score: matched.length,
      }));
  }

  async commit(request: MemoryCommitRequest, context: AdapterContext): Promise<MemoryRevision> {
    const shared = request.scope === "user" && isSpaceSharedPath(request.path);
    // A save replaces the current content and appends its history atomically.
    // Conflicts retry the whole transaction so revision numbers use fresh state.
    return withTransactionRetry(() =>
      this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.memoryDocument.findFirst({
            where: {
              spaceId: context.spaceId,
              ...(shared ? {} : { userId: context.userId }),
              scope: request.scope,
              botId: request.botId ?? null,
              path: request.path,
            },
          });
          if (request.expectedRevision !== undefined) {
            const live = existing?.revision ?? 0;
            if (live !== request.expectedRevision) throw new Error(MEMORY_REVISION_CONFLICT_ERROR);
          }
          const doc = existing
            ? await tx.memoryDocument.update({
                where: { id: existing.id },
                data: { content: request.content, revision: existing.revision + 1 },
              })
            : await tx.memoryDocument.create({
                data: {
                  spaceId: context.spaceId,
                  userId: context.userId,
                  botId: request.botId,
                  scope: request.scope,
                  path: request.path,
                  content: request.content,
                },
              });
          await tx.memoryRevision.create({
            data: {
              documentId: doc.id,
              revision: doc.revision,
              content: request.content,
              sourceRunId: request.sourceRunId,
              sourceThreadId: request.sourceThreadId,
            },
          });
          return { id: doc.id, path: doc.path, revision: doc.revision, content: doc.content };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  async remove(
    request: MemoryRemoveRequest,
    context: AdapterContext,
  ): Promise<{ removed: boolean }> {
    const shared =
      request.scope === "user" && Boolean(request.path && isSpaceSharedPath(request.path));
    // Revisions cascade with the document row.
    const { count } = await this.prisma.memoryDocument.deleteMany({
      where: {
        ...(request.id ? { id: request.id } : {}),
        spaceId: context.spaceId,
        ...(shared ? {} : { userId: context.userId }),
        scope: request.scope,
        botId: request.botId ?? null,
        path: request.path,
      },
    });
    return { removed: count > 0 };
  }

  async *exportMarkdown(
    request: MemoryExportRequest,
    context: AdapterContext,
  ): AsyncIterable<PortableFile> {
    const snapshot = await this.read(
      { scope: request.scope === "all" ? "user" : request.scope, botId: request.botId },
      context,
    );
    for (const doc of snapshot.documents) {
      yield { path: doc.path, content: new TextEncoder().encode(doc.content) };
    }
  }

  async importMarkdown(
    files: AsyncIterable<PortableFile>,
    context: AdapterContext,
  ): Promise<MemoryRevision> {
    let last: MemoryRevision | undefined;
    for await (const file of files) {
      last = await this.commit(
        {
          scope: "user",
          path: file.path,
          content: new TextDecoder().decode(file.content),
        },
        context,
      );
    }
    if (!last) throw new Error("No memory files to import");
    return last;
  }
}

function snippet(content: string, q: string): string {
  const idx = content.toLowerCase().indexOf(q);
  if (idx < 0) return content.slice(0, 140);
  return content.slice(Math.max(0, idx - 40), idx + q.length + 80);
}
