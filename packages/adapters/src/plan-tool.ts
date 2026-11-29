import type { MessageBlock } from "@althius/contracts";
import { appendEventInTransaction } from "@althius/db";
import type { RunContext } from "./run-context.js";
import { publishMessage } from "./run-messages.js";

type PlanItem = Extract<MessageBlock, { kind: "plan" }>["items"][number];

const STATUSES = new Set(["todo", "doing", "done"]);
const MAX_ITEMS = 8;
const MAX_TEXT = 100;

/** The message that carries each run's plan, so the next call ticks it off instead of posting another. */
const planMessages = new WeakMap<object, string>();

export function planItemsOf(raw: unknown): PlanItem[] {
  if (!Array.isArray(raw)) return [];
  const items: PlanItem[] = [];
  for (const entry of raw.slice(0, MAX_ITEMS)) {
    const text = String((entry as { text?: unknown })?.text ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_TEXT);
    const status = (entry as { status?: unknown })?.status;
    if (!text || typeof status !== "string" || !STATUSES.has(status)) continue;
    items.push({ text, status: status as PlanItem["status"] });
  }
  return items;
}

/** Shows or updates the checklist of the job in hand. */
export async function planSet(
  ctx: Pick<RunContext, "state" | "deps" | "run">,
  args: Record<string, unknown>,
): Promise<{ ok: true; items: number } | { error: string }> {
  const items = planItemsOf(args.items);
  if (items.length === 0)
    return { error: "items needs at least one item with a text and a status." };
  const blocks: MessageBlock[] = [{ kind: "plan", items }];
  const known = planMessages.get(ctx.state);
  if (known) {
    const updated = await updatePlanMessage(ctx, known, blocks);
    if (updated) return { ok: true, items: items.length };
  }
  const message = await publishMessage(ctx.deps, ctx.run, "bot", blocks);
  if (message?.id) planMessages.set(ctx.state, message.id);
  return { ok: true, items: items.length };
}

async function updatePlanMessage(
  ctx: Pick<RunContext, "deps" | "run">,
  messageId: string,
  blocks: MessageBlock[],
): Promise<boolean> {
  try {
    const event = await ctx.deps.prisma.$transaction(async (tx) => {
      await tx.message.update({ where: { id: messageId }, data: { blocks } });
      return appendEventInTransaction(tx, {
        spaceId: ctx.run.spaceId,
        threadId: ctx.run.threadId,
        botId: ctx.run.botId,
        runId: ctx.run.id,
        type: "thread.message.updated",
        payload: { messageId, role: "bot", blocks },
      });
    });
    await ctx.deps.events.notify(ctx.run.threadId, event.seq);
    return true;
  } catch {
    // The plan goes out as a new message instead.
    return false;
  }
}
