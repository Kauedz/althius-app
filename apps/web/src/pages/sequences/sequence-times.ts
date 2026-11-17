import type { SequenceStep } from "@althius/contracts";
import { useLingui } from "@lingui/react/macro";

/** The calendar day (`YYYY-MM-DD`) a moment falls on in a time zone. */
export const dayKey = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

/** The time of day (`HH:mm`) of a moment in a time zone. */
export const clock = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat(undefined, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);

const shortDay = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat(undefined, {
    timeZone,
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  }).format(date);

/**
 * Words a stored moment the way a person says it, in the sequence's own time zone: "today at 14:30", "tomorrow at
 * 09:00", otherwise the weekday and date. The time is the one the sender will use, not an estimate.
 */
export function useWhen(timezone: string): (iso: string, now?: Date) => string {
  const { t } = useLingui();
  return (iso, now = new Date()) => {
    const at = new Date(iso);
    const time = clock(at, timezone);
    const day = dayKey(at, timezone);
    if (day === dayKey(now, timezone)) return t`today at ${time}`;
    if (day === dayKey(new Date(now.getTime() + 86_400_000), timezone)) {
      return t`tomorrow at ${time}`;
    }
    const date = shortDay(at, timezone);
    return t`${date} at ${time}`;
  };
}

/** Why a step waits or was moved later, as a short sentence; null when nothing holds it back. */
export function useWaitReason(): (
  step: Pick<SequenceStep, "waitReason" | "waitDetail">,
) => string | null {
  const { t } = useLingui();
  return ({ waitReason, waitDetail }) => {
    const detail = waitDetail ?? "";
    switch (waitReason) {
      case "holiday":
        return detail ? t`Moved past the holiday: ${detail}` : t`Moved past a holiday`;
      case "on_holiday":
        return detail ? t`Goes out on the holiday: ${detail}` : t`Goes out on a holiday`;
      case "daily_limit":
        return t`Moved: the account's daily sending limit was reached`;
      case "weekly_limit":
        return t`Moved: the account's weekly sending limit was reached`;
      case "sequence_daily_limit":
        return t`Moved: this sequence's daily limit was reached`;
      case "no_slot":
        return t`No free time in the sending window yet`;
      case "no_contact":
        return t`Choose a contact to send this step`;
      case "unreachable":
        if (detail === "whatsapp_unavailable") {
          return t`This WhatsApp number is not registered on WhatsApp`;
        }
        if (detail === "invalid_phone") {
          return t`The contact phone number is invalid`;
        }
        if (detail === "linkedin_profile_invalid") {
          return t`The contact LinkedIn URL is invalid`;
        }
        return t`The contact has no address for this channel`;
      case "missing_variable":
        return detail ? t`Missing a value for ${detail}` : t`Missing a value in the message`;
      case "no_account":
        return t`Connect an account for this channel`;
      case "send_failed":
        return detail
          ? t`Sending failed (${detail}). Retry or edit the step.`
          : t`Sending failed. Retry or edit the step.`;
      case "awaiting_answer":
        return t`Waiting for the answer to the tree question`;
      default:
        return null;
    }
  };
}
