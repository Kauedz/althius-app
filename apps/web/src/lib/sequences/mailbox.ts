import type { Connection } from "@rakazo/contracts";
import { waitForConnection } from "@rakazo/core";

/** A person's e-mail for sequences is their Gmail, connected through Composio like any other app. */
export const MAILBOX = {
  connectorId: "composio",
  provider: "gmail",
  displayName: "Gmail",
} as const;

/** How many times to ask whether the person finished authorizing, once the window is open. */
const ATTEMPTS = 60;

export interface MailboxApi {
  begin(input: {
    connectorId: string;
    provider: string;
    displayName: string;
  }): Promise<{ connectionId: string; authorizationUrl: string | null }>;
  complete(input: { connectionId: string }): Promise<Connection>;
  list(): Promise<Connection[]>;
  revoke(input: { connectionId: string }): Promise<unknown>;
  openUrl(url: string): void;
}

/** Opens Composio's authorization and waits for the person to finish it. */
export async function connectMailbox(
  api: MailboxApi,
  signal: AbortSignal,
): Promise<"connected" | "pending" | "aborted"> {
  const started = await api.begin(MAILBOX);
  if (started.authorizationUrl) api.openUrl(started.authorizationUrl);
  const result = await waitForConnection(started.connectionId, api.complete, {
    signal,
    attempts: ATTEMPTS,
  });
  return result.status;
}

/** Revokes every Gmail the person has connected, so the e-mail account is gone. */
export async function disconnectMailbox(api: Pick<MailboxApi, "list" | "revoke">): Promise<void> {
  const rows = await api.list();
  for (const row of rows) {
    if (row.connectorId === MAILBOX.connectorId && row.provider === MAILBOX.provider) {
      await api.revoke({ connectionId: row.id });
    }
  }
}
