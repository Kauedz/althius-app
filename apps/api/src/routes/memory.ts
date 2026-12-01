import { MEMORY_REVISION_CONFLICT_ERROR } from "@althius/adapter-kit";
import {
  isScratchpadPriority,
  isScratchpadStatus,
  listScratchpadItems,
  mapScratchpadItem,
  parseScratchpadDueAt,
  resolveScratchpadAccountId,
} from "@althius/adapters";
import {
  canEditSpaceMemoryPath,
  isDeletableMemoryDocument,
  isSpaceSharedMemoryPath,
  SPACE_KNOWLEDGE_UNVAULT_PATHS,
  withVaultPath,
} from "@althius/contracts";
import {
  deleteAgentMemoryFact,
  findSpaceMemoryConfig,
  IsolationError,
  isSpaceOwner,
  searchAgentMemoryFacts,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import {
  disconnectMemoryProvider,
  persistMemoryProviderConfig,
  serializeSpaceMemoryConfig,
  updateMemoryProviderDefaultScope,
} from "../memory-provider-config.js";
import type { RouterContext } from "./context.js";

function toMemoryDocumentDto(doc: {
  id: string;
  scope: string;
  botId: string | null;
  path: string;
  content: string;
  revision: number;
  updatedAt: Date;
}) {
  return {
    id: doc.id,
    scope: doc.scope as "bot" | "user",
    botId: doc.botId,
    path: doc.path,
    content: doc.content,
    revision: doc.revision,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function dedupeMemoryDocs<T extends { scope: string; botId: string | null; path: string }>(
  docs: T[],
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const doc of docs) {
    const key = `${doc.scope}:${doc.botId ?? ""}:${doc.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(doc);
  }
  return out;
}

async function findAccessibleMemoryDoc(
  prisma: RouterContext["deps"]["prisma"],
  actor: { spaceId: string; userId: string },
  documentId: string,
) {
  const own = await prisma.memoryDocument.findFirst({
    where: {
      id: documentId,
      spaceId: actor.spaceId,
      userId: actor.userId,
    },
  });
  if (own) return own;
  const shared = await prisma.memoryDocument.findFirst({
    where: {
      id: documentId,
      spaceId: actor.spaceId,
      scope: "user",
    },
  });
  if (shared && isSpaceSharedMemoryPath(shared.path)) {
    return shared;
  }
  return null;
}

async function assertMemoryEditPermission(
  prisma: RouterContext["deps"]["prisma"],
  actor: { spaceId: string; userId: string },
  scope: string,
  path: string,
): Promise<void> {
  if (scope !== "user" || !isSpaceSharedMemoryPath(path)) return;
  if (!prisma.spaceMember?.findFirst) return;
  const member = await prisma.spaceMember.findFirst({
    where: { spaceId: actor.spaceId, userId: actor.userId },
    select: { role: true },
  });
  const rawRole = member?.role ?? "owner";
  const roles = rawRole.split(",").map((r) => r.trim());
  const role: "owner" | "admin" | "member" | "viewer" = roles.includes("owner")
    ? "owner"
    : roles.includes("admin")
      ? "admin"
      : roles.includes("member")
        ? "member"
        : roles.includes("viewer")
          ? "viewer"
          : "member";
  if (!canEditSpaceMemoryPath(path, role)) {
    throw new ORPCError("FORBIDDEN", {
      message: "Leitores podem ver a memória, mas não editar.",
    });
  }
}

export function memoryRoutes(ctx: RouterContext) {
  const { deps, repos, taughtSkills, agentSkills, authed } = ctx;
  return {
    memory: {
      list: authed.memory.list.handler(async ({ context, input }) => {
        const where =
          input.scope === "bot" || input.botId
            ? {
                spaceId: context.actor.spaceId,
                userId: context.actor.userId,
                ...(input.botId ? { botId: input.botId } : {}),
                ...(input.scope ? { scope: input.scope } : {}),
              }
            : {
                spaceId: context.actor.spaceId,
                ...(input.scope ? { scope: input.scope } : {}),
                OR: [
                  { userId: context.actor.userId },
                  { scope: "user", path: { startsWith: "vault/" } },
                  { scope: "user", path: { startsWith: "proposals/" } },
                  { scope: "user", path: { in: [...SPACE_KNOWLEDGE_UNVAULT_PATHS] } },
                ],
              };
        const docs = dedupeMemoryDocs(
          await deps.prisma.memoryDocument.findMany({
            where,
            orderBy: [{ updatedAt: "desc" }, { path: "asc" }],
          }),
        );
        return docs.map(toMemoryDocumentDto);
      }),
      save: authed.memory.save.handler(async ({ context, input }) => {
        const sharedLookup = input.scope === "user" && isSpaceSharedMemoryPath(input.path);
        const doc = input.documentId
          ? await findAccessibleMemoryDoc(deps.prisma, context.actor, input.documentId)
          : await deps.prisma.memoryDocument.findFirst({
              where: {
                spaceId: context.actor.spaceId,
                ...(sharedLookup ? {} : { userId: context.actor.userId }),
                scope: input.scope,
                botId: input.botId ?? null,
                path: input.path,
              },
            });
        const scope = doc?.scope ?? input.scope;
        const botId = doc ? (doc.botId ?? undefined) : input.botId;
        const path = doc?.path ?? input.path;
        await assertMemoryEditPermission(deps.prisma, context.actor, scope, path);
        const updated = await deps.memory
          .commit(
            {
              scope: scope as "bot" | "user",
              botId,
              path,
              content: input.content,
              expectedRevision: input.expectedRevision ?? doc?.revision,
            },
            {
              operationId: "mem",
              traceId: "mem",
              spaceId: context.actor.spaceId,
              userId: context.actor.userId,
              signal: new AbortController().signal,
            },
          )
          .catch((error: unknown) => {
            if (error instanceof Error && error.message === MEMORY_REVISION_CONFLICT_ERROR) {
              throw new ORPCError("CONFLICT", { message: error.message });
            }
            throw error;
          });
        return {
          id: updated.id,
          scope: scope as "bot" | "user",
          botId: botId ?? null,
          path: updated.path,
          content: updated.content,
          revision: updated.revision,
          updatedAt: new Date().toISOString(),
        };
      }),
      update: authed.memory.update.handler(async ({ context, input }) => {
        const doc = await findAccessibleMemoryDoc(deps.prisma, context.actor, input.documentId);
        if (!doc) throw new IsolationError();
        await assertMemoryEditPermission(deps.prisma, context.actor, doc.scope, doc.path);
        const updated = await deps.memory
          .commit(
            {
              scope: doc.scope as "bot" | "user",
              botId: doc.botId ?? undefined,
              path: doc.path,
              content: input.content,
              expectedRevision: input.expectedRevision,
            },
            {
              operationId: "mem",
              traceId: "mem",
              spaceId: context.actor.spaceId,
              userId: context.actor.userId,
              signal: new AbortController().signal,
            },
          )
          .catch((error: unknown) => {
            if (error instanceof Error && error.message === MEMORY_REVISION_CONFLICT_ERROR) {
              throw new ORPCError("CONFLICT", { message: error.message });
            }
            throw error;
          });
        return {
          id: updated.id,
          scope: doc.scope as "bot" | "user",
          botId: doc.botId,
          path: updated.path,
          content: updated.content,
          revision: updated.revision,
          updatedAt: new Date().toISOString(),
        };
      }),
      setVault: authed.memory.setVault.handler(async ({ context, input }) => {
        const doc = await findAccessibleMemoryDoc(deps.prisma, context.actor, input.documentId);
        if (!doc) throw new IsolationError();
        if (!isDeletableMemoryDocument(doc.path)) {
          throw new ORPCError("BAD_REQUEST", { message: `${doc.path} cannot be moved.` });
        }
        const path = withVaultPath(doc.path, input.vault);
        await assertMemoryEditPermission(deps.prisma, context.actor, doc.scope, doc.path);
        await assertMemoryEditPermission(deps.prisma, context.actor, doc.scope, path);
        if (path === doc.path) return toMemoryDocumentDto(doc);
        const taken = await deps.prisma.memoryDocument.findFirst({
          where: {
            spaceId: doc.spaceId,
            scope: doc.scope,
            botId: doc.botId,
            path,
          },
          select: { id: true },
        });
        if (taken) {
          throw new ORPCError("CONFLICT", { message: `A document named ${path} already exists.` });
        }
        return toMemoryDocumentDto(
          await deps.prisma.memoryDocument.update({ where: { id: doc.id }, data: { path } }),
        );
      }),
      remove: authed.memory.remove.handler(async ({ context, input }) => {
        const doc = await findAccessibleMemoryDoc(deps.prisma, context.actor, input.documentId);
        if (!doc) throw new IsolationError();
        if (!isDeletableMemoryDocument(doc.path)) {
          throw new ORPCError("BAD_REQUEST", {
            message: `${doc.path} cannot be deleted; edit its content instead.`,
          });
        }
        await assertMemoryEditPermission(deps.prisma, context.actor, doc.scope, doc.path);
        await deps.memory.remove(
          {
            id: doc.id,
            scope: doc.scope as "bot" | "user",
            botId: doc.botId ?? undefined,
            path: doc.path,
          },
          {
            operationId: "mem",
            traceId: "mem",
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            signal: new AbortController().signal,
          },
        );
        return { ok: true as const };
      }),
      exportMarkdown: authed.memory.exportMarkdown.handler(async ({ context, input }) => {
        const where = input.botId
          ? {
              spaceId: context.actor.spaceId,
              userId: context.actor.userId,
              botId: input.botId,
            }
          : {
              spaceId: context.actor.spaceId,
              OR: [
                { userId: context.actor.userId },
                { scope: "user", path: { startsWith: "vault/" } },
                { scope: "user", path: { in: [...SPACE_KNOWLEDGE_UNVAULT_PATHS] } },
              ],
            };
        const docs = dedupeMemoryDocs(await deps.prisma.memoryDocument.findMany({ where }));
        return docs.map((d) => `# ${d.path}\n\n${d.content}`).join("\n\n");
      }),
      providerConfig: authed.memory.providerConfig.handler(async ({ context }) => {
        const config = await findSpaceMemoryConfig(deps.prisma, context.actor.spaceId);
        return config ? serializeSpaceMemoryConfig(config) : null;
      }),
      connectProvider: authed.memory.connectProvider.handler(async ({ context, input }) => {
        if (!(await isSpaceOwner(deps.prisma, context.actor))) {
          throw new ORPCError("FORBIDDEN", {
            message: "Only the workspace owner can configure shared memory.",
          });
        }
        return persistMemoryProviderConfig(deps, context.actor, input);
      }),
      setDefaultScope: authed.memory.setDefaultScope.handler(async ({ context, input }) => {
        if (!(await isSpaceOwner(deps.prisma, context.actor))) {
          throw new ORPCError("FORBIDDEN", {
            message: "Only the workspace owner can configure shared memory.",
          });
        }
        return updateMemoryProviderDefaultScope(deps, context.actor, input.defaultMemoryScope);
      }),
      disconnectProvider: authed.memory.disconnectProvider.handler(async ({ context }) => {
        if (!(await isSpaceOwner(deps.prisma, context.actor))) {
          throw new ORPCError("FORBIDDEN", {
            message: "Only the workspace owner can configure shared memory.",
          });
        }
        return disconnectMemoryProvider(deps, context.actor);
      }),
      listFacts: authed.memory.listFacts.handler(async ({ context, input }) => {
        if (typeof deps.prisma.agentMemoryFact?.findMany !== "function") return [];
        const rows = await searchAgentMemoryFacts(deps.prisma, {
          spaceId: context.actor.spaceId,
          scope: input?.scope,
          query: input?.query,
          limit: input?.limit ?? 50,
        });
        return rows.filter((row) => row.key !== "standing_brief_config");
      }),
      deleteFact: authed.memory.deleteFact.handler(async ({ context, input }) => {
        await assertMemoryEditPermission(deps.prisma, context.actor, "user", "vault/facts.md");
        if (typeof deps.prisma.agentMemoryFact?.deleteMany !== "function") {
          return { ok: true as const };
        }
        const deleted = await deleteAgentMemoryFact(deps.prisma, {
          spaceId: context.actor.spaceId,
          id: input.id,
        });
        if (!deleted) throw new IsolationError();
        return { ok: true as const };
      }),
    },
    scratchpad: {
      list: authed.scratchpad.list.handler(async ({ context, input }) => {
        await repos.getBot(context.actor, input.botId);
        return listScratchpadItems(
          { prisma: deps.prisma },
          {
            spaceId: context.actor.spaceId,
            botId: input.botId,
            status: input.status,
            includeDone: input.includeDone ?? false,
          },
        );
      }),
      create: authed.scratchpad.create.handler(async ({ context, input }) => {
        await repos.getBot(context.actor, input.botId);
        let dueAt: Date | null | undefined;
        if (input.dueAt !== undefined) {
          const parsed = parseScratchpadDueAt(input.dueAt);
          if ("error" in parsed) throw new ORPCError("BAD_REQUEST", { message: parsed.error });
          dueAt = parsed.value;
        }
        if (input.priority !== undefined && !isScratchpadPriority(input.priority)) {
          throw new ORPCError("BAD_REQUEST", { message: "Invalid scratchpad priority." });
        }
        let accountId: string | null | undefined;
        if (input.accountId !== undefined) {
          const resolved = await resolveScratchpadAccountId(
            deps.prisma,
            context.actor.spaceId,
            input.accountId,
          );
          if ("error" in resolved) {
            throw new ORPCError("BAD_REQUEST", { message: resolved.error });
          }
          accountId = resolved.value;
        }
        const row = await deps.prisma.scratchpadItem.create({
          data: {
            spaceId: context.actor.spaceId,
            botId: input.botId,
            userId: context.actor.userId,
            title: input.title.trim(),
            status: input.status,
            notes: input.notes.trim(),
            ...(dueAt !== undefined ? { dueAt } : {}),
            ...(input.priority !== undefined ? { priority: input.priority } : {}),
            ...(accountId !== undefined ? { accountId } : {}),
          },
        });
        return mapScratchpadItem(row);
      }),
      update: authed.scratchpad.update.handler(async ({ context, input }) => {
        const existing = await deps.prisma.scratchpadItem.findFirst({
          where: {
            id: input.itemId,
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
          },
        });
        if (!existing) throw new IsolationError();
        if (input.status !== undefined && !isScratchpadStatus(input.status)) {
          throw new ORPCError("BAD_REQUEST", { message: "Invalid scratchpad status." });
        }
        let dueAt: Date | null | undefined;
        if (input.dueAt !== undefined) {
          const parsed = parseScratchpadDueAt(input.dueAt);
          if ("error" in parsed) throw new ORPCError("BAD_REQUEST", { message: parsed.error });
          dueAt = parsed.value;
        }
        if (input.priority !== undefined && !isScratchpadPriority(input.priority)) {
          throw new ORPCError("BAD_REQUEST", { message: "Invalid scratchpad priority." });
        }
        let accountId: string | null | undefined;
        if (input.accountId !== undefined) {
          const resolved = await resolveScratchpadAccountId(
            deps.prisma,
            context.actor.spaceId,
            input.accountId,
          );
          if ("error" in resolved) {
            throw new ORPCError("BAD_REQUEST", { message: resolved.error });
          }
          accountId = resolved.value;
        }
        const row = await deps.prisma.scratchpadItem.update({
          where: { id: existing.id },
          data: {
            ...(input.title !== undefined ? { title: input.title.trim() } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.notes !== undefined ? { notes: input.notes.trim() } : {}),
            ...(dueAt !== undefined ? { dueAt } : {}),
            ...(input.priority !== undefined ? { priority: input.priority } : {}),
            ...(accountId !== undefined ? { accountId } : {}),
          },
        });
        return mapScratchpadItem(row);
      }),
      remove: authed.scratchpad.remove.handler(async ({ context, input }) => {
        const existing = await deps.prisma.scratchpadItem.findFirst({
          where: {
            id: input.itemId,
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
          },
        });
        if (!existing) throw new IsolationError();
        await deps.prisma.scratchpadItem.delete({ where: { id: existing.id } });
        return { ok: true as const };
      }),
    },
    skills: {
      list: authed.skills.list.handler(async ({ context, input }) => {
        await repos.getBot(context.actor, input.botId);
        return taughtSkills.list(context.actor, input.botId);
      }),
      get: authed.skills.get.handler(async ({ context, input }) =>
        taughtSkills.get(context.actor, input.skillId),
      ),
      start: authed.skills.start.handler(async ({ context, input }) => {
        await repos.getBot(context.actor, input.botId);
        return taughtSkills.start(context.actor, input.botId, input.goal);
      }),
      appendEvent: authed.skills.appendEvent.handler(async ({ context, input }) =>
        taughtSkills.appendEvent(context.actor, input.skillId, input.event),
      ),
      snapshot: authed.skills.snapshot.handler(async ({ context, input }) =>
        taughtSkills.snapshot(context.actor, input.skillId),
      ),
      stop: authed.skills.stop.handler(async ({ context, input }) =>
        taughtSkills.stop(context.actor, input.skillId),
      ),
      updateDraft: authed.skills.updateDraft.handler(async ({ context, input }) =>
        taughtSkills.updateDraft(context.actor, input.skillId, {
          name: input.name,
          playbook: input.playbook,
        }),
      ),
      save: authed.skills.save.handler(async ({ context, input }) =>
        taughtSkills.save(context.actor, input.skillId, input.name),
      ),
      testRun: authed.skills.testRun.handler(async ({ context, input }) =>
        taughtSkills.testRun(context.actor, input.skillId, input.prompt),
      ),
      remove: authed.skills.remove.handler(async ({ context, input }) =>
        taughtSkills.remove(context.actor, input.skillId),
      ),
    },
    agentSkills: {
      list: authed.agentSkills.list.handler(async ({ context }) => agentSkills.list(context.actor)),
      get: authed.agentSkills.get.handler(async ({ context, input }) =>
        agentSkills.get(context.actor, input),
      ),
      create: authed.agentSkills.create.handler(async ({ context, input }) =>
        agentSkills.create(context.actor, input),
      ),
      update: authed.agentSkills.update.handler(async ({ context, input }) =>
        agentSkills.update(context.actor, input),
      ),
      remove: authed.agentSkills.remove.handler(async ({ context, input }) =>
        agentSkills.remove(context.actor, input.skillId),
      ),
    },
  };
}
