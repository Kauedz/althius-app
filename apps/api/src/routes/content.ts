import type { UsageOperationKind } from "@althius/adapter-kit";
import { loadWorkspaceComputerSummary, resolveBotWorkspacePath } from "@althius/adapters";
import type { ExportManifest } from "@althius/contracts";
import { attachmentMaxBytes, resolveBotAvatarSet, USAGE_TREND_DAYS } from "@althius/contracts";
import { AttachmentValidationError } from "@althius/core";
import {
  getPlatformCredits,
  IsolationError,
  listCreditLedger,
  Prisma,
  parseComputerMode,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import { BackupCryptoError, deriveBackupKey } from "../account-backup-crypto.js";
import {
  ArtifactListCursorError,
  createOwnedArtifact,
  deleteArtifactFamily,
  getOwnedArtifact,
  getSpaceArtifact,
  getSpaceArtifactById,
  listArtifactVersions,
  listSpaceArtifacts,
  previewSpaceArtifactTable,
} from "../artifacts.js";
import { requireIdentityConfirmation } from "../identity-confirmation.js";
import { listSpaceRuns } from "../runs.js";
import { querySpaceSearch } from "../search.js";
import { loadAllMessages } from "../thread-message-pages.js";
import type { RouterContext } from "./context.js";

const EXPORT_MESSAGE_PAGE_SIZE = 500;

export function contentRoutes(ctx: RouterContext) {
  const { deps, repos, favicons, groupRepos, authed } = ctx;
  return {
    artifacts: {
      list: authed.artifacts.list.handler(async ({ context, input }) => {
        await repos.getBot(context.actor, input.botId);
        const rows = await deps.prisma.artifact.findMany({
          where: {
            botId: input.botId,
            groupId: null,
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
          },
        });
        return rows.map((row) => ({
          id: row.id,
          botId: row.botId,
          groupId: row.groupId,
          runId: row.runId,
          name: row.name,
          description: row.description,
          mimeType: row.mimeType,
          size: row.size,
          version: row.version,
          createdAt: row.createdAt.toISOString(),
        }));
      }),
      listSpace: authed.artifacts.listSpace.handler(async ({ context, input }) => {
        if (input.botId) await repos.getBot(context.actor, input.botId);
        try {
          return await listSpaceArtifacts(deps, context.actor, input);
        } catch (error) {
          if (error instanceof ArtifactListCursorError) {
            throw new ORPCError("BAD_REQUEST", { message: error.message });
          }
          throw error;
        }
      }),
      listVersions: authed.artifacts.listVersions.handler(async ({ context, input }) => {
        return listArtifactVersions(deps, context.actor, input);
      }),
      create: authed.artifacts.create.handler(async ({ context, input }) => {
        const botId = input.botId
          ? (await repos.getBot(context.actor, input.botId)).id
          : (await groupRepos.getGroupTarget(context.actor, input.groupId!)).members[0]?.bot.id;
        if (!botId) throw new IsolationError();
        try {
          return await createOwnedArtifact(
            { ...deps, maxUploadSizeBytes: attachmentMaxBytes(deps.env) },
            context.actor,
            { ...input, botId },
          );
        } catch (error) {
          if (error instanceof AttachmentValidationError) {
            throw new ORPCError("BAD_REQUEST", { message: error.message });
          }
          throw error;
        }
      }),
      get: authed.artifacts.get.handler(async ({ context, input }) => {
        if (input.groupId) {
          const group = await groupRepos.getGroupTarget(context.actor, input.groupId);
          const contextBotId = group.members[0]?.bot.id;
          if (!contextBotId) throw new IsolationError();
          return getSpaceArtifact(deps, context.actor, {
            artifactId: input.artifactId,
            groupId: input.groupId,
            contextBotId,
          });
        }
        await repos.getBot(context.actor, input.botId!);
        try {
          return await getOwnedArtifact(deps, context.actor, {
            botId: input.botId!,
            artifactId: input.artifactId,
          });
        } catch (error) {
          if (error instanceof IsolationError) throw error;
          throw error;
        }
      }),
      getById: authed.artifacts.getById.handler(async ({ context, input }) => {
        return getSpaceArtifactById(deps, context.actor, input);
      }),
      previewTable: authed.artifacts.previewTable.handler(async ({ context, input }) => {
        try {
          return await previewSpaceArtifactTable(deps, context.actor, input);
        } catch (error) {
          if (error instanceof AttachmentValidationError) {
            throw new ORPCError("BAD_REQUEST", { message: error.message });
          }
          throw error;
        }
      }),
      remove: authed.artifacts.remove.handler(async ({ context, input }) => {
        return deleteArtifactFamily(deps, context.actor, { familyId: input.artifactId });
      }),
    },
    usage: {
      list: authed.usage.list.handler(async ({ context }) => {
        const rows = await deps.prisma.usageRecord.findMany({
          where: { spaceId: context.actor.spaceId, userId: context.actor.userId },
          orderBy: { createdAt: "desc" },
          take: 100,
        });
        return rows.map((row) => ({
          id: row.id,
          botId: row.botId,
          runId: row.runId,
          provider: row.provider,
          model: row.model,
          inputTokens: row.inputTokens,
          outputTokens: row.outputTokens,
          cacheReadTokens: row.cacheReadTokens,
          cacheWriteTokens: row.cacheWriteTokens,
          cacheWrite1hTokens: row.cacheWrite1hTokens,
          reasoningTokens: row.reasoningTokens,
          totalTokens: row.totalTokens,
          costUsd: row.costUsd,
          costSource: row.costSource,
          pricingVersion: row.pricingVersion,
          usageSource: row.usageSource,
          callId: row.callId,
          operationId: row.operationId,
          operationKind: row.operationKind as UsageOperationKind,
          parentRunId: row.parentRunId,
          agentId: row.agentId,
          createdAt: row.createdAt.toISOString(),
        }));
      }),
      platformCredits: authed.usage.platformCredits.handler(async ({ context }) => {
        const space = await deps.prisma.space.findUniqueOrThrow({
          where: { id: context.actor.spaceId },
          select: { organizationId: true },
        });
        const credits = await getPlatformCredits(deps.prisma, space.organizationId, new Date());
        return {
          monthlyAllowance: credits.monthlyAllowance,
          monthlyRemaining: credits.balance.monthlyRemaining,
          topup: credits.balance.topup,
          total: credits.balance.total,
          resetsAt: credits.resetsAt.toISOString(),
        };
      }),
      creditLedger: authed.usage.creditLedger.handler(async ({ context, input }) => {
        const space = await deps.prisma.space.findUniqueOrThrow({
          where: { id: context.actor.spaceId },
          select: { organizationId: true },
        });
        return listCreditLedger(deps.prisma, {
          organizationId: space.organizationId,
          spaceId: context.actor.spaceId,
          cursor: input.cursor,
          limit: input.limit,
        });
      }),
      summary: authed.usage.summary.handler(async ({ context }) => {
        const where = { spaceId: context.actor.spaceId, userId: context.actor.userId };
        const sums = {
          inputTokens: true,
          outputTokens: true,
          totalTokens: true,
          costUsd: true,
        } as const;
        const counts = { _all: true, ...sums } as const;
        const trendStart = new Date();
        trendStart.setUTCHours(0, 0, 0, 0);
        trendStart.setUTCDate(trendStart.getUTCDate() - (USAGE_TREND_DAYS - 1));
        const [result, modelGroups, runGroups, botGroups, dailyRows] = await Promise.all([
          deps.prisma.usageRecord.aggregate({ where, _sum: sums, _count: counts }),
          deps.prisma.usageRecord.groupBy({
            by: ["provider", "model"],
            where,
            _sum: sums,
            _count: counts,
          }),
          deps.prisma.usageRecord.groupBy({ by: ["runId", "parentRunId"], where }),
          deps.prisma.usageRecord.groupBy({ by: ["botId"], where, _sum: sums, _count: counts }),
          deps.prisma.$queryRaw<
            Array<{
              day: string;
              tokens: bigint;
              cost: number | null;
              calls: number;
              priced: number;
            }>
          >(Prisma.sql`
            SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS day,
                   COALESCE(SUM("totalTokens"), 0)::bigint AS tokens,
                   SUM("costUsd") AS cost,
                   COUNT(*)::int AS calls,
                   COUNT("costUsd")::int AS priced
            FROM usage_records
            WHERE "spaceId" = ${context.actor.spaceId} AND "userId" = ${context.actor.userId}
              AND "createdAt" >= ${trendStart}
            GROUP BY 1 ORDER BY 1
          `),
        ]);
        const botIds = botGroups.flatMap((group) => (group.botId ? [group.botId] : []));
        const botRows = botIds.length
          ? await deps.prisma.bot.findMany({
              where: { id: { in: botIds }, spaceId: context.actor.spaceId },
              select: { id: true, name: true, color: true },
            })
          : [];
        const botById = new Map(botRows.map((bot) => [bot.id, bot]));
        const dayByKey = new Map(dailyRows.map((row) => [row.day, row]));
        const daily = Array.from({ length: USAGE_TREND_DAYS }, (_, index) => {
          const date = new Date(trendStart.getTime() + index * 86_400_000);
          const day = date.toISOString().slice(0, 10);
          const row = dayByKey.get(day);
          return {
            day,
            totalTokens: row ? Number(row.tokens) : 0,
            costUsd: !row ? 0 : row.priced === row.calls ? Number(row.cost ?? 0) : null,
          };
        });
        const runs = new Set(runGroups.map((row) => row.parentRunId ?? row.runId).filter(Boolean))
          .size;
        // A total that skips rows without a count would understate spend, so it reads as unknown.
        const completeSums = (group: {
          _sum: Record<keyof typeof sums, number | null>;
          _count: Record<keyof typeof counts, number>;
        }) => {
          const complete = (field: keyof typeof sums) =>
            group._count[field] === group._count._all ? (group._sum[field] ?? 0) : null;
          return {
            inputTokens: complete("inputTokens"),
            outputTokens: complete("outputTokens"),
            totalTokens: complete("totalTokens"),
            costUsd: complete("costUsd"),
            modelCalls: group._count._all,
          };
        };
        return {
          ...completeSums(result),
          runs,
          models: modelGroups
            .map((group) => ({
              provider: group.provider,
              model: group.model,
              ...completeSums(group),
            }))
            .sort(
              (a, b) => (b.totalTokens ?? 0) - (a.totalTokens ?? 0) || b.modelCalls - a.modelCalls,
            ),
          bots: botGroups
            .map((group) => {
              const bot = group.botId ? botById.get(group.botId) : undefined;
              return {
                botId: group.botId,
                botName: bot?.name ?? null,
                botColor: bot?.color ?? null,
                ...completeSums(group),
              };
            })
            .sort(
              (a, b) => (b.totalTokens ?? 0) - (a.totalTokens ?? 0) || b.modelCalls - a.modelCalls,
            ),
          daily,
        };
      }),
      computerSummary: authed.usage.computerSummary.handler(async ({ context }) => {
        if (!deps.env.computerCostMeteringEnabled) {
          throw new ORPCError("NOT_FOUND");
        }
        return loadWorkspaceComputerSummary(deps.prisma, context.actor.spaceId);
      }),
    },
    export: {
      bot: authed.export.bot.handler(async ({ context, input }) => {
        const bot = await repos.getBot(context.actor, input.botId);
        if (!bot.thread || !bot.computer) throw new IsolationError();
        const homeKey = bot.computer.homeKey;
        const computerMode = parseComputerMode(bot.computer.scope);
        const exportContext = {
          operationId: "export",
          traceId: "export",
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
          signal: new AbortController().signal,
        };
        const [memory, routines, files, history] = await Promise.all([
          deps.prisma.memoryDocument.findMany({
            where: { botId: input.botId, spaceId: context.actor.spaceId },
          }),
          deps.prisma.routine.findMany({
            where: { botId: input.botId, spaceId: context.actor.spaceId },
          }),
          (async () => {
            const exported: ExportManifest["files"] = [];
            const directory = resolveBotWorkspacePath(computerMode, bot.id, "");
            // Root dotfiles contain computer state rather than portable bot files.
            for await (const file of deps.home.exportHome(homeKey, exportContext, {
              directory,
              skipHidden: true,
            })) {
              exported.push(exportFile(file.path, file.content));
            }
            return exported;
          })(),
          loadAllMessages(deps.prisma, bot.thread.id, EXPORT_MESSAGE_PAGE_SIZE),
        ]);
        return {
          version: 1 as const,
          exportedAt: new Date().toISOString(),
          bot: {
            name: bot.name,
            description: bot.description,
            instructions: bot.instructions,
            color: bot.color,
            avatarSet: resolveBotAvatarSet(bot.avatarSet),
          },
          memory: memory.map((m) => ({ path: m.path, content: m.content })),
          routines: routines.map((r) => ({
            name: r.name,
            prompt: r.prompt,
            crons: r.crons,
            timezone: r.timezone,
          })),
          files,
          history,
        };
      }),
      accountToken: authed.export.accountToken.handler(async ({ context, input }) => {
        await requireIdentityConfirmation(deps.auth, context);
        const password = input?.password;
        if (password !== undefined) {
          if (!deps.env.accountBackupEncryptionEnabled || !deps.backupKeys) {
            throw new ORPCError("BAD_REQUEST", {
              message: "Encrypted account backups are not enabled.",
            });
          }
          let derived: Awaited<ReturnType<typeof deriveBackupKey>>;
          try {
            derived = await deriveBackupKey(password);
          } catch (error) {
            if (error instanceof BackupCryptoError) {
              throw new ORPCError("BAD_REQUEST", { message: error.message });
            }
            throw error;
          }
          try {
            const token = await deps.auth.issueAccountExportToken(context.actor.userId);
            deps.backupKeys.set(token, derived);
            return { token, encrypted: true };
          } catch (error) {
            derived.key.fill(0);
            throw error;
          }
        }
        return { token: await deps.auth.issueAccountExportToken(context.actor.userId) };
      }),
    },
    search: {
      query: authed.search.query.handler(async ({ context, input }) => ({
        hits: await querySpaceSearch(deps.prisma, context.actor, input.q),
      })),
    },
    links: {
      favicon: authed.links.favicon.handler(async ({ input }) => favicons.favicon(input.origin)),
    },
    runs: {
      list: authed.runs.list.handler(async ({ context, input }) => ({
        runs: await listSpaceRuns(deps.prisma, context.actor, input.filter),
      })),
    },
  };
}

/** Valid UTF-8 stays readable text; anything else is base64 so the bytes survive the JSON. */
function exportFile(path: string, content: Uint8Array): ExportManifest["files"][number] {
  try {
    return {
      path,
      content: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(content),
    };
  } catch {
    return { path, content: Buffer.from(content).toString("base64"), encoding: "base64" };
  }
}
