import type { ThreadMessage } from "@althius/contracts";
import { t } from "@lingui/core/macro";
import { builtinToolText } from "../lib/builtin-tool-text";

type AskBlock = Extract<ThreadMessage["blocks"][number], { kind: "ask" }>;

function channelName(channel: string): string {
  if (channel === "email") return t`Email`;
  if (channel === "linkedin") return t`LinkedIn`;
  if (channel === "whatsapp") return t`WhatsApp`;
  return channel;
}

/** The title of an approval card in the reader's language, from what the server says the card is about. */
export function approvalTitle(action: NonNullable<AskBlock["approvalAction"]>): string {
  const target = action.target ?? "";
  if (action.tool === "message_send") {
    const channel = channelName(action.channel ?? "");
    return action.connection
      ? t`Review before sending a LinkedIn connection request to ${target}`
      : t`Review before sending a ${channel} message to ${target}`;
  }
  if (action.tool === "create_space") {
    const name = target || t`Untitled`;
    return t`Create the space “${name}”?`;
  }
  const names = (action.tools ?? [action.tool])
    .map((name) => builtinToolText(name).name)
    .join(", ");
  return target ? t`Review before ${names} → ${target}` : t`Review before ${names}`;
}

/** Why a card asks, in the reader's language. */
export function reviewReasonText(code: NonNullable<AskBlock["reviewCode"]>): string {
  if (code === "new_site") return t`This site was not part of your request.`;
  if (code === "beyond_request") return t`This goes beyond what you asked for.`;
  return t`The automatic review could not run.`;
}

/** A detail line's field name, in the reader's language. The value stays as the bot wrote it. */
export function approvalDetailLine(line: string): string {
  const match =
    /^(channel|linkedinKind|collection|title|to|recipient_email|cc|bcc|subject|amount|body|url|method): ?(.*)$/s.exec(
      line,
    );
  if (!match) return line;
  const [, key, value] = match;
  const labels: Record<string, string> = {
    channel: t`Channel`,
    linkedinKind: t`Type`,
    collection: t`Collection`,
    title: t`Title`,
    to: t`To`,
    recipient_email: t`To`,
    cc: t`Cc`,
    bcc: t`Bcc`,
    subject: t`Subject`,
    amount: t`Amount`,
    body: t`Message`,
    url: t`Address`,
    method: t`Method`,
  };
  return `${labels[key as string] ?? key}: ${value}`;
}
