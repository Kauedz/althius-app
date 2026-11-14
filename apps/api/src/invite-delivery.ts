import type { TransactionalEmail, TransactionalEmailProvider } from "@althius/adapter-kit";
import { getLogger } from "@althius/logging";

export type EmailMode = "resend" | "smtp" | "log" | "none";

/**
 * How the deployment sends e-mail: `resend` and `smtp` hand it to a real service; `log` (and the local emulator, which
 * is only for tests) keep a copy and deliver nothing; `none` has no provider.
 */
export function emailMode(email: TransactionalEmailProvider | undefined): EmailMode {
  const id = email?.describe().id;
  if (!email) return "none";
  return id === "resend" || id === "smtp" ? id : "log";
}

export const emailDelivers = (email: TransactionalEmailProvider | undefined) => {
  const mode = emailMode(email);
  return mode === "resend" || mode === "smtp";
};

/**
 * Sends a message and says whether it really went out. A provider that only keeps a copy is called anyway, so a copy
 * exists to read, but its answer is "not sent". A failure is logged and answered the same way, so the caller can hand
 * the person the link instead of losing the invitation.
 */
export async function deliverEmail(
  email: TransactionalEmailProvider | undefined,
  build: () => Promise<TransactionalEmail>,
): Promise<boolean> {
  if (!email) return false;
  try {
    await email.send(await build());
    return emailDelivers(email);
  } catch (error) {
    getLogger().error("invitation email delivery failed", error);
    return false;
  }
}
