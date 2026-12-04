import type { Actor } from "@althius/contracts";
import { ORPCError } from "@orpc/server";
import { createThreadTopics, TopicError } from "../thread-topics.js";
import type { RouterContext } from "./context.js";

type Send = (
  actor: Actor,
  input: {
    botId: string;
    topicId: string;
    text: string;
    artifactIds?: string[];
    clientNonce?: string;
  },
) => Promise<unknown>;

/** Topic refusals keep OpenBot's message, plus a reason the web turns into its own words. */
export function topicError(error: unknown): never {
  if (error instanceof TopicError) {
    throw new ORPCError(error.reason === "not-found" ? "NOT_FOUND" : "BAD_REQUEST", {
      message: error.message,
      data: { reason: error.reason },
    });
  }
  throw error;
}

export function topicsHandlers(ctx: RouterContext, send: Send) {
  const { deps, authed } = ctx;
  const topics = createThreadTopics(deps.prisma);
  return {
    list: authed.topics.list.handler(({ context, input }) =>
      topics.list(context.actor, input).catch(topicError),
    ),
    // Copiado do OpenBot: src/backend/agent-service.ts (startTask: create + sendMessage, discard on failure).
    // Também é o "Rodar em novo tópico": o texto vira o título e a primeira mensagem.
    start: authed.topics.start.handler(async ({ context, input }) => {
      const { topic, created } = await topics
        .create(context.actor, {
          botId: input.botId,
          text: input.text,
          requestId: input.clientNonce,
        })
        .catch(topicError);
      try {
        // A repeated start sends again with the same nonce, which the thread answers once.
        await send(context.actor, {
          botId: input.botId,
          topicId: topic.id,
          text: input.text,
          ...(input.artifactIds ? { artifactIds: input.artifactIds } : {}),
          ...(input.clientNonce ? { clientNonce: input.clientNonce } : {}),
        });
      } catch (error) {
        if (created) await topics.discard(context.actor, { botId: input.botId, topicId: topic.id });
        throw error;
      }
      return topics.get(context.actor, { botId: input.botId, topicId: topic.id }).catch(topicError);
    }),
    rename: authed.topics.rename.handler(({ context, input }) =>
      topics.rename(context.actor, input).catch(topicError),
    ),
    archive: authed.topics.archive.handler(({ context, input }) =>
      topics.archive(context.actor, input).catch(topicError),
    ),
    reopen: authed.topics.reopen.handler(({ context, input }) =>
      topics.reopen(context.actor, input).catch(topicError),
    ),
    branch: authed.topics.branch.handler(({ context, input }) =>
      topics.branch(context.actor, input).catch(topicError),
    ),
  };
}
