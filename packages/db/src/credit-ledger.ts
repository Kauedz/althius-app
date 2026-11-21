import type { CreditLedgerItem, CreditLedgerPage } from "@althius/contracts";
import type { PrismaClient } from "./client.js";

type LedgerDb = Pick<PrismaClient, "bot" | "botDeletion" | "platformCreditEntry">;

const CURSOR_PREFIX = "v1.";

export class CreditLedgerCursorError extends Error {
  constructor() {
    super("Invalid credit ledger cursor");
  }
}

function encodeCursor(id: string): string {
  return CURSOR_PREFIX + Buffer.from(JSON.stringify({ id }), "utf8").toString("base64url");
}

function decodeCursor(value: string): string {
  if (!value.startsWith(CURSOR_PREFIX)) throw new CreditLedgerCursorError();
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      Buffer.from(value.slice(CURSOR_PREFIX.length), "base64url").toString("utf8"),
    );
  } catch {
    throw new CreditLedgerCursorError();
  }
  if (typeof parsed !== "object" || parsed === null) throw new CreditLedgerCursorError();
  const id = (parsed as { id?: unknown }).id;
  if (typeof id !== "string" || !id) throw new CreditLedgerCursorError();
  return id;
}

/** The journal's own kind, made more specific for the spends a person recognises. */
export function creditLedgerKind(kind: string, action: string | null): string {
  if (kind !== "spend") return kind;
  if (action?.startsWith("enrich.")) return "enrichment";
  if (action?.startsWith("signal.")) return "signal";
  if (action?.startsWith("discovery.")) return "discovery";
  return "spend";
}

/** A stable key the client translates, taken from the real kind and action rather than invented. */
export function creditLedgerDescription(kind: string, action: string | null): string {
  return kind === "grant" || kind === "refund" ? kind : (action ?? "spend");
}

/**
 * A read-only page of the workspace's credit journal, newest first. Spends are attributed to a space; workspace-wide
 * grants and allowance changes have no space, so they appear in every space of the workspace that shares the wallet.
 */
export async function listCreditLedger(
  db: LedgerDb,
  input: { organizationId: string; spaceId: string; cursor?: string; limit?: number },
): Promise<CreditLedgerPage> {
  const take = Math.min(Math.max(input.limit ?? 25, 1), 100);
  const cursor = input.cursor ? decodeCursor(input.cursor) : null;
  const rows = await db.platformCreditEntry.findMany({
    where: {
      organizationId: input.organizationId,
      OR: [{ spaceId: input.spaceId }, { spaceId: null }],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: take + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const hasMore = rows.length > take;
  const page = hasMore ? rows.slice(0, take) : rows;
  const botIds = [
    ...new Set(page.map((row) => row.botId).filter((id): id is string => Boolean(id))),
  ];
  type Named = { id: string; name: string };
  const [bots, deletions]: [Named[], Named[]] = botIds.length
    ? await Promise.all([
        db.bot.findMany({ where: { id: { in: botIds } }, select: { id: true, name: true } }),
        db.botDeletion.findMany({
          where: { id: { in: botIds }, spaceId: input.spaceId },
          select: { id: true, name: true },
        }),
      ])
    : [[], []];
  const names = new Map([...bots, ...deletions].map((bot) => [bot.id, bot.name]));
  const items: CreditLedgerItem[] = page.map((row) => {
    const botName = row.botId ? names.get(row.botId) : undefined;
    return {
      id: row.id,
      at: row.createdAt.toISOString(),
      kind: creditLedgerKind(row.kind, row.action),
      description: creditLedgerDescription(row.kind, row.action),
      credits: row.credits,
      ...(row.botId ? { botId: row.botId } : {}),
      ...(botName ? { botName } : {}),
      ...(row.runId ? { runId: row.runId } : {}),
    };
  });
  const last = page.at(-1);
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor(last.id) : null,
  };
}
