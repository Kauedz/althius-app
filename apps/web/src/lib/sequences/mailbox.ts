import type { Connection } from "@althius/contracts";

/** A person's e-mail for sequences is their Gmail, connected through Composio like any other app. */
export const MAILBOX = {
  connectorId: "composio",
  provider: "gmail",
  displayName: "Gmail",
} as const;

/** How often to look, and for how long, while the person authorizes in the window that opened. */
const POLL_MS = 2_000;
const ATTEMPTS = 90;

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

const isMailbox = (row: Connection) =>
  row.connectorId === MAILBOX.connectorId && row.provider === MAILBOX.provider;

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        done();
      },
      { once: true },
    );
  });

/**
 * Opens Composio's authorization and waits for the person to finish it. It looks at the connections themselves as
 * well as at the one it started, so the account shows as soon as any Gmail is connected, with no page refresh.
 */
export async function connectMailbox(
  api: MailboxApi,
  signal: AbortSignal,
  pollMs = POLL_MS,
): Promise<"connected" | "pending" | "aborted"> {
  const started = await api.begin(MAILBOX);
  if (started.authorizationUrl) api.openUrl(started.authorizationUrl);
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    if (signal.aborted) return "aborted";
    const finished = await api
      .complete({ connectionId: started.connectionId })
      .then((row) => row.status === "connected")
      .catch(() => false);
    if (finished) return "connected";
    const connected = await api
      .list()
      .then((rows) => rows.some((row) => isMailbox(row) && row.status === "connected"))
      .catch(() => false);
    if (connected) return "connected";
    await wait(pollMs, signal);
  }
  return signal.aborted ? "aborted" : "pending";
}

/** Revokes every Gmail the person has connected, so the e-mail account is gone. */
export async function disconnectMailbox(api: Pick<MailboxApi, "list" | "revoke">): Promise<void> {
  const rows = await api.list();
  for (const row of rows) {
    if (isMailbox(row)) await api.revoke({ connectionId: row.id });
  }
}
