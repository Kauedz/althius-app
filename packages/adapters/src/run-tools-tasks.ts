import { discoverySearchJob } from "@althius/adapter-kit";
import type { CompanySizeCode } from "@althius/contracts";
import {
  AGENDA_FEATURE_ENABLED,
  ONBOARDING_GUIDE_IMAGE_STEPS,
  POSTED_WITHIN_VALUES,
} from "@althius/contracts";
import type { AgentMemoryCategory, AgentMemoryScope } from "@althius/db";
import {
  AGENT_MEMORY_CATEGORIES,
  AGENT_MEMORY_SCOPES,
  queryAgentSearchLogs,
  saveAgentMemoryFact,
  searchAgentMemoryFacts,
} from "@althius/db";
import type { RoundFilters } from "./account-tools.js";
import {
  accountCreate,
  accountGet,
  accountList,
  accountMarkInCrm,
  accountNextStep,
  accountsExport,
  accountsImport,
  accountUpdate,
  contactAdd,
  contactList,
  DISCOVERY_VIEW,
  discoveryPropose,
  discoveryRoundCreate,
  discoveryRoundList,
  discoveryRoundRun,
  interactionAdd,
  interactionList,
  signalAdd,
  signalList,
} from "./account-tools.js";
import { ApifySettings } from "./apify-settings.js";
import { bookingCalendarCreateTool, bookingCalendarListTool } from "./booking-tools.js";
import {
  committeeAppsToReconnect,
  committeeKeysToReconnect,
  connectedCommitteeSources,
} from "./committee-connected-providers.js";
import { committeeWithPartners, recordPartners } from "./committee-partners.js";
import { findCommittee } from "./committee-tools.js";
import { companyPhones } from "./company-phones-tool.js";
import {
  awaitOnboardingSearch,
  companyProfileSet,
  onboardingStepDone,
} from "./company-profile-tools.js";
import {
  buildAppViewLink,
  creditsBalanceTool,
  descobertaAddToAccountsTool,
  descobertaEstimateTool,
  descobertaSearchTool,
} from "./descoberta-tools.js";
import { planSet } from "./plan-tool.js";
import { providerKeyRemove, providerKeysList } from "./provider-key-tools.js";
import { routineFailureReason } from "./routine-failure.js";
import {
  workflowCreate,
  workflowGet,
  workflowList,
  workflowRun,
  workflowUpdate,
} from "./workflow-tools.js";

/** When the onboarding moves on to a step that has a picture of its screen, the chat shows it before the explanation. */
async function showStepImage(
  ctx: { deps: Parameters<typeof publishMessage>[0]; run: Parameters<typeof publishMessage>[1] },
  result: unknown,
): Promise<void> {
  const next = (result as { nextStep?: { step?: unknown } } | null)?.nextStep?.step;
  if (typeof next !== "string" || !ONBOARDING_GUIDE_IMAGE_STEPS.includes(next)) return;
  try {
    await publishMessage(ctx.deps, ctx.run, "bot", [{ kind: "guide_image", step: next }]);
  } catch {
    // The explanation goes on without the picture.
  }
}

import { scanWorkspacePipelineHealth } from "./always-on-detectors.js";
import {
  desktopProtectionGuardMessage,
  protectedComputerLifecycleRefusal,
} from "./desktop-command-guard.js";
import { platformCreditsOf } from "./enrichment-credits.js";
import {
  buildMorningRevenueDigest,
  loadStandingBriefConfig,
  saveStandingBriefConfig,
} from "./interruption-policy.js";
import {
  adsOverviewTool,
  adsSyncNowTool,
  contentCalendarListTool,
  contentPostProposeTool,
  contentPostUpdateTool,
  instagramEngagementRunTool,
} from "./marketing-tools.js";
import { messageSend } from "./message-tools.js";
import { NOT_SET_UP } from "./not-set-up.js";
import { publishMessage } from "./run-messages.js";
import type { ToolHandlers } from "./run-tool-gate.js";
import {
  cancelScheduleFromTool,
  commandWatchFromTool,
  compactScheduleInput,
  createScheduleFromTool,
  isScheduleValueProvided,
  listSchedulesFromTool,
  updateScheduleFromTool,
} from "./schedule-tools.js";
import {
  addScratchpadItemFromTool,
  completeScratchpadItemFromTool,
  listScratchpadItemsFromTool,
  removeScratchpadItemFromTool,
  updateScratchpadItemFromTool,
} from "./scratchpad-tools.js";
import { sequenceList, sequencePropose } from "./sequence-tools.js";
import { runSignalBatch } from "./signal-batch-runner.js";
import {
  collectSignal,
  probeCandidatesTool,
  probePendingTool,
  probeProposeTool,
  probeScoreTool,
} from "./signal-tools.js";
import {
  skillCreateFromTool,
  skillDeleteFromTool,
  skillReadFromTool,
  skillUpdateFromTool,
} from "./skill-tools.js";
import { taskCatalogFromTool } from "./task-catalog.js";
import {
  commentTicket,
  createTicket,
  getTicket,
  listBoardTickets,
  updateTicket,
} from "./ticket-tools.js";
import {
  WorkspaceDrivaSettings,
  WorkspaceKipflowSettings,
  WorkspaceSpeedioSettings,
} from "./workspace-br-committee-connectors.js";
import { WorkspaceDirectKeys } from "./workspace-direct-committee-connectors.js";
import { WorkspaceTregSettings } from "./workspace-treg-connector.js";

/** The task catalog, scratchpad, ticket board, schedules and skills. */
export const taskTools: ToolHandlers = {
  async task_catalog(ctx) {
    const { deps, run, bot, thread } = ctx;
    return taskCatalogFromTool(deps, {
      spaceId: run.spaceId,
      botId: bot.id,
      userId: run.userId,
      ...(thread.groupId ? { threadId: thread.id } : {}),
      tools: ctx.tools.offered,
    });
  },
  async scratchpad_list(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    return listScratchpadItemsFromTool(deps, {
      spaceId: run.spaceId,
      botId: bot.id,
      includeDone: Boolean(args.includeDone),
    });
  },
  async scratchpad_add(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    const created = await addScratchpadItemFromTool(deps, {
      spaceId: run.spaceId,
      botId: bot.id,
      userId: run.userId,
      title: String(args.title ?? ""),
      status: args.status ? String(args.status) : undefined,
      notes: args.notes !== undefined ? String(args.notes) : undefined,
      ...(args.dueAt !== undefined
        ? { dueAt: args.dueAt === null ? null : String(args.dueAt) }
        : {}),
      ...(args.priority !== undefined ? { priority: String(args.priority) } : {}),
      ...(args.accountId !== undefined
        ? { accountId: args.accountId === null ? null : String(args.accountId) }
        : {}),
    });
    return call.finish(created);
  },
  async scratchpad_update(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    const updated = await updateScratchpadItemFromTool(deps, {
      spaceId: run.spaceId,
      botId: bot.id,
      userId: run.userId,
      itemId: String(args.itemId ?? ""),
      title: args.title !== undefined ? String(args.title) : undefined,
      status: args.status !== undefined ? String(args.status) : undefined,
      notes: args.notes !== undefined ? String(args.notes) : undefined,
      ...(args.dueAt !== undefined
        ? { dueAt: args.dueAt === null ? null : String(args.dueAt) }
        : {}),
      ...(args.priority !== undefined ? { priority: String(args.priority) } : {}),
      ...(args.accountId !== undefined
        ? { accountId: args.accountId === null ? null : String(args.accountId) }
        : {}),
    });
    return call.finish(updated);
  },
  async scratchpad_complete(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    const completed = await completeScratchpadItemFromTool(deps, {
      spaceId: run.spaceId,
      botId: bot.id,
      userId: run.userId,
      itemId: String(args.itemId ?? ""),
    });
    return call.finish(completed);
  },
  async scratchpad_remove(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    const removed = await removeScratchpadItemFromTool(deps, {
      spaceId: run.spaceId,
      botId: bot.id,
      userId: run.userId,
      itemId: String(args.itemId ?? ""),
    });
    return call.finish(removed);
  },
  async board_tickets(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await listBoardTickets(deps, {
        spaceId: run.spaceId,
        status: args.status !== undefined ? String(args.status) : undefined,
        assigneeBotId: args.ownerBotId !== undefined ? String(args.ownerBotId) : undefined,
        cursor: args.cursor !== undefined ? String(args.cursor) : undefined,
      }),
    );
  },
  async ticket_get(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await getTicket(deps, {
        spaceId: run.spaceId,
        ref: String(args.ref ?? ""),
      }),
    );
  },
  async ticket_create(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    return call.finish(
      await createTicket(deps, {
        spaceId: run.spaceId,
        botId: bot.id,
        userId: run.userId,
        title: String(args.title ?? ""),
        description: args.description !== undefined ? String(args.description) : undefined,
        priority: args.priority !== undefined ? String(args.priority) : undefined,
        ownerBotId: args.ownerBotId !== undefined ? String(args.ownerBotId) : undefined,
      }),
    );
  },
  async ticket_update(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    return call.finish(
      await updateTicket(deps, {
        spaceId: run.spaceId,
        botId: bot.id,
        userId: run.userId,
        id: String(args.id ?? ""),
        title: args.title !== undefined ? String(args.title) : undefined,
        description: args.description !== undefined ? String(args.description) : undefined,
        priority: args.priority !== undefined ? String(args.priority) : undefined,
        status: args.status !== undefined ? String(args.status) : undefined,
        ownerBotId: args.ownerBotId !== undefined ? String(args.ownerBotId) : undefined,
      }),
    );
  },
  async ticket_comment(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    return call.finish(
      await commentTicket(deps, {
        spaceId: run.spaceId,
        botId: bot.id,
        userId: run.userId,
        id: String(args.id ?? ""),
        body: String(args.body ?? ""),
      }),
    );
  },
  async account_list(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await accountList(deps, {
        spaceId: run.spaceId,
        q: args.q !== undefined ? String(args.q) : undefined,
        stage: args.stage !== undefined ? String(args.stage) : undefined,
        cursor: args.cursor !== undefined ? String(args.cursor) : undefined,
      }),
    );
  },
  async account_get(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await accountGet(deps, {
        spaceId: run.spaceId,
        viewerUserId: run.userId,
        accountId: args.accountId !== undefined ? String(args.accountId) : undefined,
        cnpj: args.cnpj !== undefined ? String(args.cnpj) : undefined,
        name: args.name !== undefined ? String(args.name) : undefined,
      }),
    );
  },
  async credits_balance(ctx, call) {
    return call.finish(
      await creditsBalanceTool(
        { prisma: ctx.deps.prisma, onAccountChange: ctx.deps.onAccountChange },
        { spaceId: ctx.run.spaceId, userId: ctx.run.userId },
      ),
    );
  },
  async descoberta_search(ctx, call) {
    return call.finish(
      await descobertaSearchTool(
        { prisma: ctx.deps.prisma, onAccountChange: ctx.deps.onAccountChange },
        { spaceId: ctx.run.spaceId, args: call.args },
      ),
    );
  },
  async descoberta_estimate(ctx, call) {
    return call.finish(
      await descobertaEstimateTool(
        { prisma: ctx.deps.prisma, onAccountChange: ctx.deps.onAccountChange },
        { spaceId: ctx.run.spaceId, userId: ctx.run.userId, args: call.args },
      ),
    );
  },
  async descoberta_add_to_accounts(ctx, call) {
    return call.finish(
      await descobertaAddToAccountsTool(
        { prisma: ctx.deps.prisma, onAccountChange: ctx.deps.onAccountChange },
        {
          spaceId: ctx.run.spaceId,
          userId: ctx.run.userId,
          botId: ctx.bot.id,
          runId: ctx.runId,
          args: call.args,
        },
      ),
    );
  },
  async workflow_list(ctx, call) {
    return call.finish(await workflowList(ctx.deps.prisma, ctx.run.spaceId));
  },
  async workflow_get(ctx, call) {
    return call.finish(await workflowGet(ctx.deps.prisma, ctx.run.spaceId, call.args));
  },
  async workflow_create(ctx, call) {
    return call.finish(
      await workflowCreate(
        ctx.deps.prisma,
        { spaceId: ctx.run.spaceId, userId: ctx.run.userId ?? null },
        call.args,
      ),
    );
  },
  async workflow_update(ctx, call) {
    return call.finish(await workflowUpdate(ctx.deps.prisma, ctx.run.spaceId, call.args));
  },
  async workflow_run(ctx, call) {
    return call.finish(await workflowRun(ctx.deps.workflows, ctx.run.spaceId, call.args));
  },
  async provider_keys_list(ctx, call) {
    return call.finish(
      await providerKeysList(ctx.deps.prisma, ctx.deps.secretStore, ctx.run.spaceId),
    );
  },
  async provider_key_remove(ctx, call) {
    return call.finish(
      await providerKeyRemove(ctx.deps.prisma, ctx.deps.secretStore, ctx.run.spaceId, call.args),
    );
  },
  async open_app_view(ctx, call) {
    if (call.args.view === "automations" && !ctx.deps.workflows) {
      return call.finish({ error: "Workflows are not available here." });
    }
    const built = buildAppViewLink(call.args);
    if ("error" in built) return call.finish(built);
    try {
      await publishMessage(ctx.deps, ctx.run, "bot", [built.block]);
    } catch {
      // Even if mid-turn publish fails, return the path so the model can still reference it.
    }
    return call.finish({ ok: true, ...built.block });
  },
  async account_create(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    return call.finish(
      await accountCreate(deps, {
        spaceId: run.spaceId,
        createdByBotId: bot.id,
        createdByUserId: run.userId,
        name: String(args.name ?? ""),
        domain: args.domain !== undefined ? String(args.domain) : undefined,
        cnpj: args.cnpj !== undefined ? String(args.cnpj) : undefined,
        segment: args.segment !== undefined ? String(args.segment) : undefined,
        fit: args.fit !== undefined ? String(args.fit) : undefined,
        stage: args.stage !== undefined ? String(args.stage) : undefined,
      }),
    );
  },
  async accounts_export(ctx, call) {
    const { deps, run, bot, thread } = ctx;
    const { args } = call;
    return call.finish(
      await accountsExport(deps, {
        spaceId: run.spaceId,
        userId: run.userId,
        botId: bot.id,
        groupId: thread.groupId ?? undefined,
        runId: run.id,
        executionId: call.executionId,
        format: args.format !== undefined ? String(args.format) : undefined,
        q: args.q !== undefined ? String(args.q) : undefined,
        stage: args.stage !== undefined ? String(args.stage) : undefined,
        limit: typeof args.limit === "number" ? args.limit : undefined,
        publish: async (block) => {
          await publishMessage(deps, run, "bot", [block]);
        },
      }),
    );
  },
  async accounts_import(ctx, call) {
    const { deps, run, bot, thread, context } = ctx;
    const { args } = call;
    const toStringList = (value: unknown): string[] | undefined =>
      Array.isArray(value)
        ? value.map((item) => String(item ?? "").trim()).filter(Boolean)
        : undefined;

    const jobId = args.jobId !== undefined ? String(args.jobId) : undefined;
    const statusOnly = args.statusOnly === true;
    const csvText = args.csvText !== undefined ? String(args.csvText) : undefined;
    const jsonText = args.jsonText !== undefined ? String(args.jsonText) : undefined;
    const jsonTexts = toStringList(args.jsonTexts);
    const artifactId = args.artifactId !== undefined ? String(args.artifactId) : undefined;
    let artifactIds = toStringList(args.artifactIds);
    const filePath = args.filePath !== undefined ? String(args.filePath) : undefined;
    const filePaths = toStringList(args.filePaths);

    const hasExplicitSource = Boolean(
      csvText?.trim() ||
        jsonText?.trim() ||
        jsonTexts?.length ||
        artifactId?.trim() ||
        artifactIds?.length ||
        filePath?.trim() ||
        filePaths?.length,
    );

    // When the model invokes accounts_import without copying file IDs/contents manually,
    // collect all JSON/CSV/XLSX attachments from the current turn (or latest user attachment turn).
    if (
      !hasExplicitSource &&
      !jobId?.trim() &&
      typeof deps.prisma.message?.findMany === "function"
    ) {
      const importableMimeOrName = (name: string, mimeType: string) => {
        const lowerName = name.toLowerCase();
        const lowerMime = mimeType.toLowerCase();
        return (
          lowerName.endsWith(".json") ||
          lowerName.endsWith(".jsonl") ||
          lowerName.endsWith(".ndjson") ||
          lowerName.endsWith(".csv") ||
          lowerName.endsWith(".xlsx") ||
          lowerMime.includes("json") ||
          lowerMime.includes("csv") ||
          lowerMime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
      };
      const recentMessages = await deps.prisma.message
        .findMany({
          where: { threadId: thread.id, role: "user" },
          orderBy: { seq: "desc" },
          take: 10,
          select: { id: true, blocks: true },
        })
        .catch(() => []);
      const discovered: string[] = [];
      for (const message of recentMessages) {
        const blocks = Array.isArray(message.blocks)
          ? (message.blocks as Array<{
              kind?: unknown;
              artifactId?: unknown;
              name?: unknown;
              mimeType?: unknown;
            }>)
          : [];
        const matches = blocks.filter(
          (block) =>
            block.kind === "file" &&
            typeof block.artifactId === "string" &&
            importableMimeOrName(String(block.name ?? ""), String(block.mimeType ?? "")),
        );
        if (matches.length > 0) {
          for (const block of matches) {
            discovered.push(block.artifactId as string);
          }
          break;
        }
      }
      if (discovered.length > 0) {
        artifactIds = discovered;
      }
    }

    return call.finish(
      await accountsImport(deps, {
        spaceId: run.spaceId,
        runId: run.id,
        createdByBotId: bot.id,
        createdByUserId: run.userId,
        botId: bot.id,
        jobId,
        statusOnly,
        csvText,
        jsonText,
        jsonTexts,
        artifactId,
        artifactIds,
        filePath,
        filePaths,
        dryRun: args.dryRun === undefined ? true : Boolean(args.dryRun),
        computerMode: ctx.computer.mode,
        getComputer: () => ctx.computer.get("tool", call.name),
        adapterContext: context,
        onProgress: async (message) => {
          if (ctx.scripted) return;
          await deps.events
            .append({
              spaceId: run.spaceId,
              threadId: thread.id,
              botId: bot.id,
              runId: run.id,
              type: "thread.progress",
              payload: { text: message, activity: true },
            })
            .catch(() => undefined);
        },
      }),
    );
  },
  async account_next_step(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await accountNextStep(deps, {
        spaceId: run.spaceId,
        accountId: String(args.accountId ?? ""),
        nextStepAt:
          args.nextStepAt === null
            ? null
            : args.nextStepAt !== undefined
              ? String(args.nextStepAt)
              : undefined,
        nextStepNote:
          args.nextStepNote === null
            ? null
            : args.nextStepNote !== undefined
              ? String(args.nextStepNote)
              : undefined,
      }),
    );
  },
  async discovery_propose(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    const text = (value: unknown) => (value !== undefined ? String(value) : undefined);
    return call.finish(
      await discoveryPropose(deps, {
        spaceId: run.spaceId,
        createdByBotId: bot.id,
        createdByUserId: run.userId,
        name: String(args.name ?? ""),
        domain: text(args.domain),
        cnpj: text(args.cnpj),
        segment: text(args.segment),
        reason: text(args.reason),
        city: text(args.city),
        state: text(args.state),
        postalCode: text(args.postalCode),
      }),
    );
  },
  async discovery_round_create(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    const text = (value: unknown) => (value !== undefined ? String(value) : undefined);
    return call.finish(
      await discoveryRoundCreate(deps, {
        spaceId: run.spaceId,
        createdByBotId: bot.id,
        createdByUserId: run.userId,
        name: String(args.name ?? ""),
        query: text(args.query),
        industry: text(args.industry),
        technology: text(args.technology),
        state: text(args.state),
        city: text(args.city),
        country: text(args.country),
        maxResults: args.maxResults !== undefined ? Number(args.maxResults) : undefined,
        signal: text(args.signal),
        jobRoles: Array.isArray(args.jobRoles)
          ? args.jobRoles.map(String).filter(Boolean).slice(0, 6)
          : undefined,
        rolePlan: args.rolePlan,
        filters: roundFiltersOf(args),
      }),
    );
  },
  async discovery_round_list(ctx, call) {
    const { deps, run } = ctx;
    return call.finish(await discoveryRoundList(deps, { spaceId: run.spaceId }));
  },
  async discovery_round_run(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    const parseNum = (v: unknown) =>
      v !== undefined && v !== null && v !== "" && !Number.isNaN(Number(v)) ? Number(v) : undefined;
    const result = await discoveryRoundRun(deps, {
      spaceId: run.spaceId,
      roundId: args.roundId ? String(args.roundId) : undefined,
      name: args.name ? String(args.name) : undefined,
      credits: parseNum(args.credits),
      maxCompanies: parseNum(args.maxCompanies),
      alreadyConfirmed: Boolean(args.alreadyConfirmed),
    });
    if ("roundId" in result && result.roundId && "since" in result && result.since) {
      try {
        await publishMessage(deps, run, "bot", [
          { kind: "discovery_results", roundId: result.roundId, since: result.since },
        ]);
      } catch {}
    }
    return call.finish(result);
  },
  async discovery_search(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    const provider = deps.discovery?.provider;
    if (!provider) {
      return call.finish({
        ok: false,
        found: 0,
        target: Number(args.exactCount ?? 10),
        companies: [],
        error: "Discovery search is not set up.",
        ...NOT_SET_UP,
      });
    }
    const since = new Date().toISOString();
    await deps.jobs.enqueue(
      discoverySearchJob(run.id, call.effectKey, since, args as Record<string, unknown>),
    );
    // The owner's first companies: the Orbe stays with the search and goes on to the next step when it ends.
    const waited = run.userId
      ? await awaitOnboardingSearch({
          prisma: deps.prisma as unknown as Parameters<typeof awaitOnboardingSearch>[0]["prisma"],
          bot: ctx.bot,
          spaceId: run.spaceId,
          userId: run.userId,
          threadId: run.threadId,
          clientNonce: `discovery.search:${run.id}:${call.effectKey}`,
          signal: ctx.context.signal,
        })
      : undefined;
    if (waited?.answered) {
      return call.finish({
        ok: true,
        status: "done",
        ...(waited.text ? { chatMessage: waited.text } : {}),
        ...(waited.next ? { nextStep: waited.next } : {}),
        note: "The search finished and the chat already shows its companies. Do not list them again: say in one sentence what stands out, then go on.",
      });
    }
    return call.finish({
      ok: true,
      found: 0,
      target: Number(args.exactCount ?? 10),
      companies: [],
      status: "running",
      since,
      view: DISCOVERY_VIEW,
      note: "The search is running. I will tell you when its companies arrive.",
    });
  },
  async account_update(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await accountUpdate(deps, {
        spaceId: run.spaceId,
        id: String(args.id ?? ""),
        name: args.name !== undefined ? String(args.name) : undefined,
        domain: args.domain !== undefined ? String(args.domain) : undefined,
        cnpj: args.cnpj !== undefined ? String(args.cnpj) : undefined,
        size: args.size !== undefined ? String(args.size) : undefined,
        city: args.city !== undefined ? String(args.city) : undefined,
        state: args.state !== undefined ? String(args.state) : undefined,
        segment: args.segment !== undefined ? String(args.segment) : undefined,
        fit: args.fit !== undefined ? String(args.fit) : undefined,
        stage: args.stage !== undefined ? String(args.stage) : undefined,
      }),
    );
  },
  async booking_calendar_list(ctx, call) {
    if (!AGENDA_FEATURE_ENABLED) {
      return call.finish({ ok: false, error: "Agenda feature is disabled." });
    }
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await bookingCalendarListTool(deps, {
        spaceId: run.spaceId,
        slug: args.slug !== undefined ? String(args.slug) : undefined,
        includeSlots: Boolean(args.includeSlots),
        days: args.days !== undefined ? Number(args.days) : undefined,
      }),
    );
  },
  async booking_calendar_create(ctx, call) {
    if (!AGENDA_FEATURE_ENABLED) {
      return call.finish({ ok: false, error: "Agenda feature is disabled." });
    }
    const { deps, run } = ctx;
    return call.finish(
      await bookingCalendarCreateTool(deps, {
        spaceId: run.spaceId,
        userId: run.userId,
        args: call.args,
      }),
    );
  },
  async contact_list(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await contactList(deps, {
        spaceId: run.spaceId,
        accountId: String(args.accountId ?? ""),
        cursor: args.cursor !== undefined ? String(args.cursor) : undefined,
      }),
    );
  },
  async contact_add(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    return call.finish(
      await contactAdd(deps, {
        spaceId: run.spaceId,
        createdByBotId: bot.id,
        createdByUserId: run.userId,
        accountId: String(args.accountId ?? ""),
        name: String(args.name ?? ""),
        role: args.role !== undefined ? String(args.role) : undefined,
        email: args.email !== undefined ? String(args.email) : undefined,
        phone: args.phone !== undefined ? String(args.phone) : undefined,
        linkedinUrl: args.linkedinUrl !== undefined ? String(args.linkedinUrl) : undefined,
        committeeRole: args.committeeRole !== undefined ? String(args.committeeRole) : undefined,
      }),
    );
  },
  async company_profile_set(ctx, call) {
    const result = await companyProfileSet({
      memory: ctx.deps.memory,
      prisma: ctx.deps.prisma,
      context: ctx.context,
      spaceId: ctx.run.spaceId,
      userId: ctx.run.userId,
      bot: ctx.bot,
      runId: ctx.runId,
      threadId: ctx.thread.id,
      args: call.args,
    });
    await showStepImage(ctx, result);
    return call.finish(result);
  },
  async routine_report_failure(ctx, call) {
    if (ctx.run.trigger !== "routine") {
      return call.finish({
        status: "shown",
        note: "Only a routine run can report a failure this way; say what went wrong in your reply.",
      });
    }
    const reason = routineFailureReason(call.args.reason);
    if (!reason) return call.finish({ error: "Give the reason in one plain sentence." });
    ctx.state.reportedFailure = reason;
    return call.finish({
      status: "recorded",
      note: "The run will end as failed with this reason and the owner will be told. End the turn now.",
    });
  },
  async plan_set(ctx, call) {
    return call.finish(await planSet(ctx, call.args));
  },
  async routine_no_update(ctx, call) {
    // A run that must answer someone keeps its answer; the tool only quiets a routine.
    if (!ctx.allowSilentEmptyRun) {
      return call.finish({
        status: "shown",
        note: "This run answers a person, so write the answer.",
      });
    }
    ctx.state.noUpdateCalled = true;
    return call.finish({ status: "quiet", note: "Nothing will be posted. End the turn now." });
  },
  async onboarding_step(ctx, call) {
    const result = await onboardingStepDone({
      prisma: ctx.deps.prisma,
      bot: ctx.bot,
      spaceId: ctx.run.spaceId,
      userId: ctx.run.userId,
      args: call.args,
    });
    await showStepImage(ctx, result);
    return call.finish(result);
  },
  async committee_find(ctx, call) {
    const provider = ctx.providers.enrichment;
    const composio = ctx.deps.connectors?.managed("composio") ?? ctx.deps.connector;
    const workspaceTreg = ctx.deps.secretStore
      ? new WorkspaceTregSettings(ctx.deps.prisma, ctx.deps.secretStore)
      : undefined;
    const workspaceKipflow = ctx.deps.secretStore
      ? new WorkspaceKipflowSettings(ctx.deps.prisma, ctx.deps.secretStore)
      : undefined;
    const workspaceSpeedio = ctx.deps.secretStore
      ? new WorkspaceSpeedioSettings(ctx.deps.prisma, ctx.deps.secretStore)
      : undefined;
    const workspaceDriva = ctx.deps.secretStore
      ? new WorkspaceDrivaSettings(ctx.deps.prisma, ctx.deps.secretStore)
      : undefined;
    const workspaceDirect = ctx.deps.secretStore
      ? new WorkspaceDirectKeys(ctx.deps.prisma, ctx.deps.secretStore)
      : undefined;
    const connected = await connectedCommitteeSources({
      prisma: ctx.deps.prisma,
      composio,
      spaceId: ctx.run.spaceId,
      preferUserId: ctx.run.userId,
      workspaceTreg,
      workspaceKipflow,
      workspaceSpeedio,
      workspaceDriva,
      workspaceDirect,
    }).catch(() => undefined);
    const reconnect = await Promise.all([
      committeeAppsToReconnect({ prisma: ctx.deps.prisma, spaceId: ctx.run.spaceId }),
      committeeKeysToReconnect({ prisma: ctx.deps.prisma, spaceId: ctx.run.spaceId }),
    ])
      .then((lists) => lists.flat())
      .catch(() => undefined);
    return call.finish(
      await committeeWithPartners({
        partners: {
          prisma: ctx.deps.prisma,
          base: ctx.deps.prisma,
          registry: ctx.deps.discovery?.cascade?.registry,
          context: ctx.context,
          botId: ctx.bot.id,
          args: call.args,
        },
        completing: Array.isArray(call.args.contactIds) && call.args.contactIds.length > 0,
        find: async () =>
          (await findCommittee({
            prisma: ctx.deps.prisma,
            provider,
            credits: platformCreditsOf(ctx.deps.prisma),
            context: ctx.context,
            botId: ctx.bot.id,
            runId: ctx.runId,
            effectKey: call.effectKey,
            args: call.args,
            connected,
            reconnect,
          })) as Record<string, unknown>,
      }),
    );
  },
  async committee_partners(ctx, call) {
    return call.finish(
      await recordPartners({
        prisma: ctx.deps.prisma,
        base: ctx.deps.prisma,
        registry: ctx.deps.discovery?.cascade?.registry,
        context: ctx.context,
        botId: ctx.bot.id,
        args: call.args,
      }),
    );
  },
  async company_phones(ctx, call) {
    const kipflow = ctx.deps.secretStore
      ? new WorkspaceKipflowSettings(ctx.deps.prisma, ctx.deps.secretStore)
      : undefined;
    return call.finish(
      await companyPhones({
        prisma: ctx.deps.prisma,
        token: async () => (await kipflow?.resolve(ctx.run.spaceId))?.token,
        credits: platformCreditsOf(ctx.deps.prisma),
        context: ctx.context,
        botId: ctx.bot.id,
        runId: ctx.runId,
        effectKey: call.effectKey,
        args: call.args,
      }),
    );
  },
  async signal_list(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await signalList(deps, {
        spaceId: run.spaceId,
        accountId: args.accountId !== undefined ? String(args.accountId) : undefined,
        typeId: args.typeId !== undefined ? String(args.typeId) : undefined,
        sinceDays: typeof args.sinceDays === "number" ? args.sinceDays : undefined,
        limit: typeof args.limit === "number" ? args.limit : undefined,
      }),
    );
  },
  async signal_add(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    return call.finish(
      await signalAdd(deps, {
        spaceId: run.spaceId,
        createdByBotId: bot.id,
        createdByUserId: run.userId,
        accountId: String(args.accountId ?? ""),
        phrase: String(args.phrase ?? ""),
        source: args.source !== undefined ? String(args.source) : undefined,
        firedAt: args.firedAt !== undefined ? String(args.firedAt) : undefined,
        typeId: args.typeId !== undefined ? String(args.typeId) : undefined,
        evidenceUrl: args.evidenceUrl !== undefined ? String(args.evidenceUrl) : undefined,
        snippet: args.snippet !== undefined ? String(args.snippet) : undefined,
        publishedAt: args.publishedAt !== undefined ? String(args.publishedAt) : undefined,
        confidence: typeof args.confidence === "number" ? args.confidence : undefined,
        dedupeKey: args.dedupeKey !== undefined ? String(args.dedupeKey) : undefined,
      }),
    );
  },
  async signal_collect(ctx, call) {
    if (!ctx.providers.signals)
      return call.finish({ error: "Signal collection is not set up.", ...NOT_SET_UP });
    const res = await collectSignal({
      prisma: ctx.deps.prisma,
      collector: ctx.providers.signals,
      credits: platformCreditsOf(ctx.deps.prisma),
      context: ctx.context,
      botId: ctx.bot.id,
      runId: ctx.runId,
      threadId: ctx.run.threadId,
      effectKey: call.effectKey,
      args: call.args,
    });
    if (!("error" in res)) {
      ctx.state.signalAudits ??= [];
      ctx.state.signalAudits.push({
        company: res.company,
        signalsChecked: [res.typeId],
        sourcesChecked: res.sources.map((s) => s.sourceId),
        queriesAttempted: res.queriesAttempted ?? [],
        freshCount: res.found,
        discarded: res.discardedItems ?? [],
        usefulFacts: res.usefulFacts ?? [],
      });
    }
    return call.finish(res);
  },
  async signal_run_batch(ctx, call) {
    if (!ctx.providers.signals)
      return call.finish({ error: "Signal collection is not set up.", ...NOT_SET_UP });
    const res = await runSignalBatch({
      prisma: ctx.deps.prisma,
      collector: ctx.providers.signals,
      credits: platformCreditsOf(ctx.deps.prisma),
      context: ctx.context,
      botId: ctx.bot.id,
      runId: ctx.runId,
      threadId: ctx.run.threadId,
      effectKey: call.effectKey,
      args: call.args,
    });
    if (!("error" in res)) {
      ctx.state.signalAudits ??= [];
      ctx.state.signalAudits.push({
        company: res.company,
        signalsChecked: res.perSignal.map((s) => s.typeId),
        sourcesChecked: [...new Set(res.perSignal.flatMap((s) => s.sourcesChecked))],
        queriesAttempted: res.perSignal.flatMap((s) => s.queriesAttempted),
        freshCount: res.totalFreshItems,
        discarded: res.perSignal.flatMap((s) => s.discarded),
        usefulFacts: res.usefulFacts,
      });
    }
    return call.finish(res);
  },
  async always_on_status(ctx, call) {
    const config = await loadStandingBriefConfig(ctx.deps.prisma, ctx.run.spaceId);
    const health = await scanWorkspacePipelineHealth({
      prisma: ctx.deps.prisma,
      spaceId: ctx.run.spaceId,
      config,
    });
    const includeDigest = call.args.includeDigestPreview !== false;
    const digestPreview = includeDigest
      ? buildMorningRevenueDigest(
          health.exceptions
            .filter((e) => e.decision.tier !== "silent")
            .map((e) => ({
              kind: e.kind,
              accountName: e.accountName,
              title: e.title,
              summary: e.summary,
            })),
        )
      : undefined;
    return call.finish({
      standingBrief: config,
      pipelineHealth: health,
      ...(includeDigest ? { digestPreview } : {}),
    });
  },
  async always_on_configure(ctx, call) {
    const { args } = call;
    const saved = await saveStandingBriefConfig(ctx.deps.prisma, {
      spaceId: ctx.run.spaceId,
      botId: ctx.bot.id,
      userId: ctx.run.userId,
      patch: {
        ...(typeof args.enabled === "boolean" ? { enabled: args.enabled } : {}),
        ...(typeof args.digestHourLocal === "number"
          ? { digestHourLocal: args.digestHourLocal }
          : {}),
        ...(typeof args.timezone === "string" ? { timezone: args.timezone } : {}),
        ...(typeof args.quietHoursStart === "number"
          ? { quietHoursStart: args.quietHoursStart }
          : {}),
        ...(typeof args.quietHoursEnd === "number" ? { quietHoursEnd: args.quietHoursEnd } : {}),
        ...(typeof args.maxImmediateInterruptionsPerDay === "number"
          ? { maxImmediateInterruptionsPerDay: args.maxImmediateInterruptionsPerDay }
          : {}),
        ...(typeof args.accountCooldownHours === "number"
          ? { accountCooldownHours: args.accountCooldownHours }
          : {}),
        ...(typeof args.autonomousPaidCreditsLimit === "number"
          ? { autonomousPaidCreditsLimit: args.autonomousPaidCreditsLimit }
          : {}),
        ...(Array.isArray(args.monitorSignals)
          ? { monitorSignals: args.monitorSignals.map((s) => String(s)) }
          : {}),
      },
    });
    return call.finish({ standingBrief: saved });
  },
  async search_log_read(ctx, call) {
    const { args } = call;
    const logs = await queryAgentSearchLogs(ctx.deps.prisma, {
      spaceId: ctx.run.spaceId,
      accountId: typeof args.accountId === "string" ? args.accountId : undefined,
      threadId: typeof args.threadId === "string" ? args.threadId : undefined,
      signalTypeId: typeof args.signalTypeId === "string" ? args.signalTypeId : undefined,
      queryContains: typeof args.query === "string" ? args.query : undefined,
      limit: typeof args.limit === "number" ? args.limit : undefined,
    });
    return call.finish({ count: logs.length, logs });
  },
  async memory_fact_save(ctx, call) {
    const { args } = call;
    const rawScope = typeof args.scope === "string" ? args.scope.trim() : "workspace";
    const scope = (AGENT_MEMORY_SCOPES as readonly string[]).includes(rawScope)
      ? (rawScope as AgentMemoryScope)
      : "workspace";
    const rawCategory = typeof args.category === "string" ? args.category.trim() : "fact";
    const category = (AGENT_MEMORY_CATEGORIES as readonly string[]).includes(rawCategory)
      ? (rawCategory as AgentMemoryCategory)
      : "fact";
    const scopeId =
      typeof args.scopeId === "string" && args.scopeId.trim()
        ? args.scopeId.trim()
        : scope === "user"
          ? ctx.run.userId
          : scope === "bot"
            ? ctx.bot.id
            : ctx.run.spaceId;
    const key = typeof args.key === "string" ? args.key.trim() : "";
    const content = typeof args.content === "string" ? args.content.trim() : "";
    if (!key || !content) {
      return call.finish({ error: "Both key and content are required." });
    }
    try {
      const saved = await saveAgentMemoryFact(ctx.deps.prisma, {
        spaceId: ctx.run.spaceId,
        scope,
        scopeId,
        category,
        key,
        content,
        source: typeof args.source === "string" ? args.source : "chat",
        createdByBotId: ctx.bot.id,
        createdByUserId: ctx.run.userId,
      });
      return call.finish({ saved });
    } catch (error) {
      return call.finish({
        error: error instanceof Error ? error.message : "Could not save memory fact.",
      });
    }
  },
  async memory_fact_search(ctx, call) {
    const { args } = call;
    const rawScope = typeof args.scope === "string" ? args.scope.trim() : undefined;
    const scope =
      rawScope && (AGENT_MEMORY_SCOPES as readonly string[]).includes(rawScope)
        ? (rawScope as AgentMemoryScope)
        : undefined;
    const rawCategory = typeof args.category === "string" ? args.category.trim() : undefined;
    const category =
      rawCategory && (AGENT_MEMORY_CATEGORIES as readonly string[]).includes(rawCategory)
        ? (rawCategory as AgentMemoryCategory)
        : undefined;
    const facts = await searchAgentMemoryFacts(ctx.deps.prisma, {
      spaceId: ctx.run.spaceId,
      scope,
      scopeId: typeof args.scopeId === "string" ? args.scopeId : undefined,
      category,
      query: typeof args.query === "string" ? args.query : undefined,
      limit: typeof args.limit === "number" ? args.limit : undefined,
    });
    return call.finish({ count: facts.length, facts });
  },
  async probe_candidates(ctx, call) {
    return call.finish(
      await probeCandidatesTool(ctx.deps.prisma, { spaceId: ctx.run.spaceId }, new Date()),
    );
  },
  async probe_propose(ctx, call) {
    return call.finish(
      await probeProposeTool(
        ctx.deps.prisma,
        { spaceId: ctx.run.spaceId, userId: ctx.run.userId },
        ctx.bot.id,
        call.args,
        new Date(),
        ctx.deps.probeWhatsApp,
      ),
    );
  },
  async probe_pending(ctx, call) {
    return call.finish(
      await probePendingTool(ctx.deps.prisma, { spaceId: ctx.run.spaceId }, new Date()),
    );
  },
  async probe_score(ctx, call) {
    return call.finish(
      await probeScoreTool(ctx.deps.prisma, { spaceId: ctx.run.spaceId }, ctx.bot.id, call.args),
    );
  },
  async account_mark_in_crm(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await accountMarkInCrm(deps, {
        spaceId: run.spaceId,
        accountId: String(args.accountId ?? ""),
        crm: String(args.crm ?? ""),
        url: args.url !== undefined ? String(args.url) : undefined,
      }),
    );
  },
  async sequence_list(ctx, call) {
    const { deps, run } = ctx;
    return call.finish(
      await sequenceList(deps, {
        spaceId: run.spaceId,
        accountId: String(call.args.accountId ?? ""),
      }),
    );
  },
  async sequence_propose(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    return call.finish(
      await sequencePropose(deps, {
        spaceId: run.spaceId,
        createdByBotId: bot.id,
        createdByUserId: run.userId,
        accountId: String(args.accountId ?? ""),
        name: String(args.name ?? ""),
        steps: args.steps,
        shortOnPurpose: args.shortOnPurpose === true,
      }),
    );
  },
  async content_calendar_list(ctx, call) {
    const { deps, run } = ctx;
    return call.finish(
      await contentCalendarListTool(
        { prisma: deps.prisma, marketingPostsEnabled: deps.marketingPostsEnabled },
        run.spaceId,
        call.args,
      ),
    );
  },
  async content_post_propose(ctx, call) {
    const { deps, run, bot } = ctx;
    return call.finish(
      await contentPostProposeTool(
        { prisma: deps.prisma, marketingPostsEnabled: deps.marketingPostsEnabled },
        { spaceId: run.spaceId, botId: bot.id, userId: run.userId },
        call.args,
      ),
    );
  },
  async content_post_update(ctx, call) {
    const { deps, run } = ctx;
    return call.finish(
      await contentPostUpdateTool(
        { prisma: deps.prisma, marketingPostsEnabled: deps.marketingPostsEnabled },
        run.spaceId,
        call.args,
      ),
    );
  },
  async ads_overview(ctx, call) {
    const { deps, run } = ctx;
    return call.finish(
      await adsOverviewTool(
        {
          prisma: deps.prisma,
          marketingAdsDashboardEnabled: deps.marketingAdsDashboardEnabled,
        },
        run.spaceId,
        call.args,
      ),
    );
  },
  async ads_sync_now(ctx, call) {
    const { deps, run } = ctx;
    return call.finish(
      await adsSyncNowTool(
        {
          prisma: deps.prisma,
          marketingAdsDashboardEnabled: deps.marketingAdsDashboardEnabled,
          composio: async () => deps.connectors?.managed("composio") ?? deps.connector,
        },
        run.spaceId,
        call.args,
      ),
    );
  },
  async instagram_engagement_run(ctx, call) {
    const { deps, run } = ctx;
    return call.finish(
      await instagramEngagementRunTool(
        {
          prisma: deps.prisma,
          instagramEngagementEnabled: deps.instagramEngagementEnabled,
          instagramEngagementLikesEnabled: deps.instagramEngagementLikesEnabled,
          composio: async () => deps.connectors?.managed("composio") ?? deps.connector,
          apifyToken: () => new ApifySettings(deps.prisma, deps.secretStore).resolve(),
        },
        run.spaceId,
        call.args,
      ),
    );
  },
  async message_send(ctx, call) {
    const { deps, run, bot } = ctx;
    return call.finish(
      await messageSend(
        {
          prisma: deps.prisma,
          outbound: deps.outbound,
          onAccountChange: deps.onAccountChange,
        },
        { spaceId: run.spaceId, userId: run.userId, botId: bot.id, args: call.args },
      ),
    );
  },
  async interaction_list(ctx, call) {
    const { deps, run } = ctx;
    return call.finish(
      await interactionList(deps, {
        spaceId: run.spaceId,
        userId: run.userId,
        accountId: String(call.args.accountId ?? ""),
      }),
    );
  },
  async interaction_add(ctx, call) {
    const { deps, run, bot } = ctx;
    const { args } = call;
    return call.finish(
      await interactionAdd(deps, {
        spaceId: run.spaceId,
        createdByBotId: bot.id,
        createdByUserId: run.userId,
        accountId: String(args.accountId ?? ""),
        kind: String(args.kind ?? ""),
        channel: args.channel !== undefined ? String(args.channel) : undefined,
        contactId: args.contactId !== undefined ? String(args.contactId) : undefined,
        note: args.note !== undefined ? String(args.note) : undefined,
        occurredAt: args.occurredAt !== undefined ? String(args.occurredAt) : undefined,
        address: args.address !== undefined ? String(args.address) : undefined,
      }),
    );
  },
  async schedule_create(ctx, call) {
    const { deps, run, bot, thread } = ctx;
    const { args } = call;
    const command = commandWatchFromTool(args.watch);
    const refusal = command === undefined ? undefined : protectedComputerLifecycleRefusal(command);
    if (ctx.computer.graphical && refusal)
      return call.finish({ error: desktopProtectionGuardMessage(refusal) });
    const created = await createScheduleFromTool(deps, {
      spaceId: run.spaceId,
      botId: bot.id,
      userId: run.userId,
      threadId: thread.id,
      name: String(args.name ?? ""),
      prompt: String(args.prompt ?? ""),
      timezone: args.timezone ? String(args.timezone) : undefined,
      schedule: compactScheduleInput({
        cron: args.cron,
        every: args.every,
        unit: args.unit,
        runAt: args.runAt,
        delayMinutes: args.delayMinutes,
        delaySeconds: args.delaySeconds,
        startAt: args.startAt,
        watch: args.watch,
      }),
    });
    return call.finish(created);
  },
  async schedule_update(ctx, call) {
    const { deps, run, bot, thread } = ctx;
    const { args } = call;
    return call.finish(
      await updateScheduleFromTool(deps, {
        spaceId: run.spaceId,
        botId: bot.id,
        userId: run.userId,
        threadId: thread.id,
        ...(thread.groupId ? { scopeThreadId: thread.id } : {}),
        routineId: String(args.routineId ?? ""),
        name: isScheduleValueProvided(args.name) ? String(args.name) : undefined,
        prompt: isScheduleValueProvided(args.prompt) ? String(args.prompt) : undefined,
        active: typeof args.active === "boolean" ? args.active : undefined,
        timezone: isScheduleValueProvided(args.timezone) ? String(args.timezone) : undefined,
        schedule: compactScheduleInput({
          cron: args.cron,
          every: args.every,
          unit: args.unit,
          runAt: args.runAt,
          delayMinutes: args.delayMinutes,
          delaySeconds: args.delaySeconds,
          startAt: args.startAt,
        }),
      }),
    );
  },
  async schedule_list(ctx) {
    const { deps, run, bot, thread } = ctx;
    return listSchedulesFromTool(deps, {
      spaceId: run.spaceId,
      botId: bot.id,
      userId: run.userId,
      ...(thread.groupId ? { threadId: thread.id } : {}),
    });
  },
  async schedule_cancel(ctx, call) {
    const { deps, run, bot, thread } = ctx;
    const { args } = call;
    const cancelled = await cancelScheduleFromTool(deps, {
      spaceId: run.spaceId,
      botId: bot.id,
      userId: run.userId,
      ...(thread.groupId ? { threadId: thread.id } : {}),
      routineId: args.routineId ? String(args.routineId) : undefined,
      name: args.name ? String(args.name) : undefined,
    });
    return call.finish(cancelled);
  },
  async skill_read(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return skillReadFromTool(
      deps.prisma,
      {
        spaceId: run.spaceId,
        userId: run.userId,
      },
      {
        name: args.name ? String(args.name) : undefined,
        skillId: args.skillId ? String(args.skillId) : undefined,
        file: args.file ? String(args.file) : undefined,
      },
    );
  },
  async skill_create(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await skillCreateFromTool(
        deps.prisma,
        {
          spaceId: run.spaceId,
          userId: run.userId,
        },
        {
          name: args.name ? String(args.name) : undefined,
          description: args.description ? String(args.description) : undefined,
          body: args.body ? String(args.body) : undefined,
          content: args.content ? String(args.content) : undefined,
          files:
            args.files && typeof args.files === "object" && !Array.isArray(args.files)
              ? (args.files as Record<string, string>)
              : undefined,
        },
      ),
    );
  },
  async skill_update(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await skillUpdateFromTool(
        deps.prisma,
        {
          spaceId: run.spaceId,
          userId: run.userId,
        },
        {
          name: args.name ? String(args.name) : undefined,
          skillId: args.skillId ? String(args.skillId) : undefined,
          newName: args.newName ? String(args.newName) : undefined,
          description: args.description !== undefined ? String(args.description) : undefined,
          body: args.body !== undefined ? String(args.body) : undefined,
          content: args.content ? String(args.content) : undefined,
          files:
            args.files && typeof args.files === "object" && !Array.isArray(args.files)
              ? (args.files as Record<string, string>)
              : undefined,
        },
      ),
    );
  },
  async skill_delete(ctx, call) {
    const { deps, run } = ctx;
    const { args } = call;
    return call.finish(
      await skillDeleteFromTool(
        deps.prisma,
        {
          spaceId: run.spaceId,
          userId: run.userId,
        },
        {
          name: args.name ? String(args.name) : undefined,
          skillId: args.skillId ? String(args.skillId) : undefined,
        },
      ),
    );
  },
};

/** The filters a bot gave a drafted search, each kept only when it has the shape discovery_search takes. */
function roundFiltersOf(args: Record<string, unknown>): RoundFilters | undefined {
  const strings = (value: unknown) =>
    Array.isArray(value) ? value.map(String).filter(Boolean).slice(0, 30) : undefined;
  const oneOf = <T extends string>(value: unknown, allowed: readonly T[]) =>
    typeof value === "string" && (allowed as readonly string[]).includes(value)
      ? (value as T)
      : undefined;
  const filters: RoundFilters = {
    cnaes: strings(args.cnaes)?.slice(0, 10),
    cnaeScope: oneOf(args.cnaeScope, ["any", "primary"] as const),
    postedWithin: oneOf(args.postedWithin, POSTED_WITHIN_VALUES),
    cities: strings(args.cities),
    excludeCities: strings(args.excludeCities),
    sizes: strings(args.sizes)
      ?.map((size) => size.toLowerCase())
      .filter((size): size is CompanySizeCode => ["mei", "me", "epp", "demais"].includes(size)),
    branch: oneOf(args.branch, ["matriz", "filial"] as const),
    openedFrom: typeof args.openedFrom === "string" ? args.openedFrom : undefined,
    openedTo: typeof args.openedTo === "string" ? args.openedTo : undefined,
    simples: oneOf(args.simples, ["yes", "no", "any"] as const),
    mei: oneOf(args.mei, ["yes", "no", "any"] as const),
    minRating: typeof args.minRating === "number" ? args.minRating : undefined,
    hasWebsite: args.hasWebsite === true ? true : undefined,
    hasPhone: args.hasPhone === true ? true : undefined,
    strictPlace: args.strictPlace === true ? true : undefined,
  };
  const given = Object.fromEntries(
    Object.entries(filters).filter(([, value]) =>
      Array.isArray(value) ? value.length > 0 : value !== undefined,
    ),
  ) as RoundFilters;
  return Object.keys(given).length > 0 ? given : undefined;
}
