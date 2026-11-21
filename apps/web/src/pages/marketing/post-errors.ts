import { t } from "@lingui/core/macro";

/** Turns the server's marketing refusal codes into something a person can act on. */
export function friendlyPostError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (message.startsWith("needs_reconnect")) {
    return t`Connect this post's channel in Marketing before approving it.`;
  }
  if (message.startsWith("api_url_not_public")) {
    return t`Posts with images need the app's public address configured on the server.`;
  }
  if (/already published/i.test(message)) return t`This post was already published.`;
  if (/not found/i.test(message)) return t`This post no longer exists.`;
  if (/being published/i.test(message)) return t`This post is being published right now.`;
  return message || t`Something went wrong. Try again.`;
}
