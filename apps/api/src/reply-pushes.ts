import type { NotificationProvider } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { claimReplyNoticePushes, runAsSystem } from "@althius/db";
import { getLogger } from "@althius/logging";

const CHANNEL_NAMES: Record<string, string> = {
  whatsapp: "WhatsApp",
  linkedin: "LinkedIn",
  email: "E-mail",
  phone: "☎",
};

/**
 * Sends what a reply that just came in tells the people who follow its contact: a refresh for the account pages that
 * are open, and a push to their phone. Each notice is taken by one instance, so a phone hears of it once. The push
 * carries the person's own words, or the channel for a call, so it reads the same in any language.
 */
export async function deliverReplyNotices(deps: {
  prisma: PrismaClient;
  notifications?: NotificationProvider | undefined;
  accountEvents: { notify(spaceId: string): Promise<void> };
}): Promise<void> {
  const claimed = await runAsSystem("deliver reply notices", () =>
    claimReplyNoticePushes(deps.prisma),
  );
  for (const spaceId of new Set(claimed.map((notice) => notice.spaceId))) {
    await deps.accountEvents.notify(spaceId).catch((error) => {
      getLogger().error("reply notice refresh", error);
    });
  }
  if (!deps.notifications) return;
  for (const notice of claimed) {
    const channel = CHANNEL_NAMES[notice.interaction.channel ?? ""] ?? "";
    const call = notice.interaction.kind === "call";
    const audio = notice.interaction.mediaType?.startsWith("audio/") ?? false;
    await deps.notifications
      .send(
        {
          kind: "reply",
          title: notice.contact?.name
            ? `${notice.contact.name} · ${notice.account.name}`
            : notice.account.name,
          body: call
            ? `☎ ${channel}`.trim()
            : (notice.interaction.note ?? (audio ? `🎤 ${channel}`.trim() : channel)),
          // A newer reply from the same person takes the place of the older one on the phone.
          threadId: `reply:${notice.contactId ?? notice.accountId}`,
        },
        {
          operationId: "reply-notice",
          traceId: notice.id,
          spaceId: notice.spaceId,
          userId: notice.userId,
          signal: new AbortController().signal,
        },
      )
      .catch((error) => {
        getLogger().error("reply notice push", error);
      });
  }
}
