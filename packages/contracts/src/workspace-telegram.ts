/**
 * A workspace can connect its own Telegram bot (its own token from @BotFather, kept in the vault). Each one mounts as
 * an extra Telegram platform named `telegram-ws<hash>`, where the hash comes from the space id so the provider id is
 * letters and digits only and never shows the id itself.
 */
const WORKSPACE_TELEGRAM = /^telegram-ws[0-9a-z]{12}$/;

function fnv1a(text: string, seed: number): number {
  let hash = seed >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** The bot name (letters and digits) a workspace's Telegram bot mounts under. */
export function workspaceTelegramBotName(spaceId: string): string {
  const a = fnv1a(spaceId, 0x811c9dc5).toString(36).padStart(7, "0").slice(-6);
  const b = fnv1a(`${spaceId}#`, 0x01000193).toString(36).padStart(7, "0").slice(-6);
  return `ws${a}${b}`;
}

/** The messaging provider id of a workspace's own Telegram bot. */
export function workspaceTelegramProvider(spaceId: string): string {
  return `telegram-${workspaceTelegramBotName(spaceId)}`;
}

/** Whether a provider id is some workspace's own Telegram bot. */
export function isWorkspaceTelegramProvider(provider: string): boolean {
  return WORKSPACE_TELEGRAM.test(provider);
}
