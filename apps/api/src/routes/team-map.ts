import { randomUUID } from "node:crypto";
import type { Actor, Bot, TeamMapWorkStatus } from "@althius/contracts";
import {
  isTeamMapStopCommand,
  MODEL_REQUIRED_SEND_ERROR,
  mapDelivery,
  mapMessageTargets,
  TEAM_MAP_CONFIRM_EVERYONE_THRESHOLD,
} from "@althius/core";
import { ORPCError } from "@orpc/server";
import { resolveThreadTarget, sendThreadMessage, stopThreadRuns } from "../thread-target.js";
import { releaseComputerControl } from "./computer.js";
import type { RouterContext } from "./context.js";
import { modelSetup } from "./shared.js";

function toWorkStatus(status: string): TeamMapWorkStatus {
  if (status === "queued" || status === "leased" || status === "running") return "working";
  if (status === "cancelled" || status === "failed") return "stopped";
  return "idle";
}

function isChiefBot(bot: Pick<Bot, "fleetManagement" | "parentBotId">): boolean {
  return Boolean(bot.fleetManagement) && bot.parentBotId === null;
}

export interface TeamMapDeliveryAdapter {
  sendMessageToBot: (
    actor: Actor,
    botId: string,
    text: string,
    clientNonce: string,
  ) => Promise<void>;
  stopBot: (actor: Actor, botId: string) => Promise<void>;
}

function defaultDeliveryAdapter(ctx: RouterContext): TeamMapDeliveryAdapter {
  const { deps, codexCatalog } = ctx;
  return {
    async sendMessageToBot(actor, botId, text, clientNonce) {
      const setup = await modelSetup(deps, actor);
      if (setup.needsModel) {
        throw new ORPCError("BAD_REQUEST", { message: MODEL_REQUIRED_SEND_ERROR });
      }
      const target = await resolveThreadTarget(deps.prisma, actor, { botId });
      await sendThreadMessage(
        {
          ...deps,
          maxAttachmentsPerMessage: deps.env.maxAttachmentsPerMessage,
          imageAdmission: undefined,
        },
        actor,
        target,
        {
          text,
          clientNonce,
          mentions: [],
        },
        target.kind === "bot"
          ? (runId) => releaseComputerControl(deps, actor, target.botId, "done", runId)
          : undefined,
      );
      void codexCatalog;
    },
    async stopBot(actor, botId) {
      const target = await resolveThreadTarget(deps.prisma, actor, { botId });
      await stopThreadRuns(deps, actor, target);
    },
  };
}

export function teamMapRoutes(ctx: RouterContext, deliveryAdapter?: TeamMapDeliveryAdapter) {
  const { deps, repos, authed } = ctx;
  const adapter = deliveryAdapter ?? defaultDeliveryAdapter(ctx);

  return {
    teamMap: {
      list: authed.teamMap.list.handler(async ({ context }) => {
        if (!deps.env.teamMapEnabled) {
          throw new ORPCError("NOT_FOUND");
        }
        const [bots, sections] = await Promise.all([
          repos.listBots(context.actor),
          repos.listBotSections(context.actor),
        ]);
        const visibleBots = bots.filter((bot) => !bot.archivedAt);
        return {
          bots: visibleBots.map((bot) => ({
            id: bot.id,
            name: bot.name,
            description: bot.description,
            sectionId: bot.sectionId,
            parentBotId: bot.parentBotId,
            color: bot.color,
            avatarSet: bot.avatarSet,
            fleetManagement: bot.fleetManagement,
            chiefOfStaff: isChiefBot(bot),
            workStatus: toWorkStatus(bot.status),
          })),
          sections,
        };
      }),

      broadcast: authed.teamMap.broadcast.handler(async ({ context, input }) => {
        if (!deps.env.teamMapEnabled || !deps.env.teamMapBroadcastEnabled) {
          throw new ORPCError("NOT_FOUND");
        }
        const [bots, sections] = await Promise.all([
          repos.listBots(context.actor),
          repos.listBotSections(context.actor),
        ]);
        const visibleBots = bots.filter((bot) => !bot.archivedAt);
        const composerBots = visibleBots.map((bot) => ({
          id: bot.id,
          name: bot.name,
          section: bot.sectionId ?? undefined,
          chiefOfStaff: isChiefBot(bot),
        }));
        const composerTeams = sections.map((section) => ({
          key: section.id,
          name: section.name,
        }));

        const targets = mapMessageTargets(input.message, composerBots, composerTeams);
        const stop = isTeamMapStopCommand(targets.words);
        const delivery = mapDelivery(targets, composerBots, stop);

        if (delivery.botIds.length === 0) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Tag at least one bot, team, or @everyone.",
          });
        }

        const everyoneTargeted = targets.tags.some((tag) => tag.kind === "everyone");
        if (
          everyoneTargeted &&
          !delivery.chief &&
          !stop &&
          delivery.botIds.length > TEAM_MAP_CONFIRM_EVERYONE_THRESHOLD &&
          !input.confirmAll
        ) {
          return {
            requiresConfirm: true,
            recipientCount: delivery.botIds.length,
            deliveredTo: [],
            chiefRouted: false,
            stopped: false,
            unknownTags: targets.unknown,
          };
        }

        const botById = new Map(visibleBots.map((bot) => [bot.id, bot]));
        const nonceBase = input.clientNonce ?? randomUUID();
        const deliveredTo: Array<{ botId: string; name: string }> = [];

        for (const botId of delivery.botIds) {
          const bot = botById.get(botId);
          if (!bot || bot.spaceId !== context.actor.spaceId) continue;
          if (stop) {
            await adapter.stopBot(context.actor, bot.id);
          } else {
            await adapter.sendMessageToBot(
              context.actor,
              bot.id,
              input.message,
              `${nonceBase}:${bot.id}`,
            );
          }
          deliveredTo.push({ botId: bot.id, name: bot.name });
        }

        return {
          deliveredTo,
          chiefRouted: Boolean(delivery.chief),
          stopped: stop,
          unknownTags: targets.unknown,
        };
      }),
    },
  };
}
