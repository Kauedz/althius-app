import { describe, expect, it, vi } from "vitest";

const publishMessage = vi.hoisted(() => vi.fn());
vi.mock("./run-messages.js", () => ({ publishMessage }));
vi.mock("@althius/db", () => ({
  appendEventInTransaction: vi.fn(async () => ({ seq: 7 })),
}));

import { planItemsOf, planSet } from "./plan-tool.js";

function context() {
  const update = vi.fn(async () => ({}));
  const notify = vi.fn(async () => undefined);
  return {
    update,
    notify,
    ctx: {
      state: {},
      run: { id: "run", spaceId: "s", threadId: "t", botId: "b", trigger: "user_message" },
      deps: {
        prisma: {
          $transaction: async (fn: (tx: unknown) => unknown) => fn({ message: { update } }),
        },
        events: { notify },
      },
    } as never,
  };
}

describe("planItemsOf", () => {
  it("keeps valid items, trims the text and drops the rest", () => {
    const items = planItemsOf([
      { text: "  Ler   o site ", status: "done" },
      { text: "", status: "todo" },
      { text: "Sem estado" },
      { text: "Estado ruim", status: "paused" },
      { text: "x".repeat(300), status: "doing" },
    ]);
    expect(items.map((item) => item.text.length)).toEqual([10, 100]);
    expect(items[0]).toEqual({ text: "Ler o site", status: "done" });
  });

  it("caps the plan at eight steps and ignores non-lists", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ text: `Passo ${i}`, status: "todo" }));
    expect(planItemsOf(many)).toHaveLength(8);
    expect(planItemsOf("nope")).toEqual([]);
  });
});

describe("planSet", () => {
  it("posts the plan once, then updates that message as steps move", async () => {
    publishMessage.mockResolvedValueOnce({ id: "m1" });
    const { ctx, update, notify } = context();
    await planSet(ctx, { items: [{ text: "Ler o site", status: "doing" }] });
    expect(publishMessage).toHaveBeenCalledTimes(1);
    const result = await planSet(ctx, { items: [{ text: "Ler o site", status: "done" }] });
    expect(result).toEqual({ ok: true, items: 1 });
    expect(publishMessage).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { blocks: [{ kind: "plan", items: [{ text: "Ler o site", status: "done" }] }] },
    });
    expect(notify).toHaveBeenCalledWith("t", 7);
  });

  it("refuses an empty plan", async () => {
    const { ctx } = context();
    expect(await planSet(ctx, { items: [] })).toHaveProperty("error");
  });
});
