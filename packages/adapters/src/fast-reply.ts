import type { SecretStore } from "@althius/adapter-kit";
import type { MessageBlock } from "@althius/contracts";
import { isQuickMessage } from "@althius/core";
import type { PrismaClient } from "@althius/db";
import { appliedModelRole } from "@althius/db";
import type { ModelChoice } from "./model-selection.js";
import { findConnectedModelCredential } from "./model-selection.js";

/**
 * The model for a quick message, when the person chose one for fast replies: a short question or chat, in plain text,
 * sent by the person themselves to a bot that has no model of its own. It answers with the fast model only when that
 * model is connected right now; otherwise the bot's usual model runs, so choosing a fast model can never break a reply.
 */
export async function fastReplyChoice(
  deps: { prisma: PrismaClient; secretStore: Pick<SecretStore, "load"> },
  input: {
    run: { userId: string; spaceId: string; trigger: string; modelPinned?: boolean | null };
    /** The model the run would use without a fast one. */
    current: ModelChoice;
    /** The message the run answers. */
    blocks: readonly MessageBlock[] | undefined;
    guest: boolean;
  },
): Promise<ModelChoice | null> {
  const { run, current } = input;
  if (run.trigger !== "user" || run.modelPinned || input.guest) return null;
  if (current.modelProvider && current.modelId) return null;
  if (!isQuickMessage(input.blocks)) return null;
  const { primary } = await appliedModelRole(deps.prisma, run, "fast");
  if (!primary) return null;
  const credential = await findConnectedModelCredential(
    deps.prisma,
    deps.secretStore,
    run,
    primary.provider,
    primary.modelId,
    { credentialId: primary.credentialId },
  ).catch(() => null);
  if (!credential) return null;
  return {
    modelProvider: primary.provider,
    modelId: primary.modelId,
    thinkingLevel: primary.thinkingLevel ?? null,
    ...(primary.credentialId ? { credentialId: primary.credentialId } : {}),
  };
}
