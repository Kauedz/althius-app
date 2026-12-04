// Teste de fumaça do motor clonado do OpenBot: cria um fluxo trigger -> prompt -> condition -> output, roda e confere
// o status de cada nó. Usa só a API pública do motor (createWorkflows) e SQLite em memória com o esquema extraído.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { createWorkflows } from "@althius/openbot-workflow-engine";
import { WorkflowStore } from "@althius/openbot-workflow-engine/store";
import { WorkflowRunStore } from "@althius/openbot-workflow-engine/run-store";
import { WorkflowGitHubStore } from "@althius/openbot-workflow-engine/github-store";
import type { WorkflowGraph } from "@openbot/contracts/ipc";

const schema = readFileSync(new URL("../../schema/openbot-workflow-engine-schema.sql", import.meta.url), "utf8");

function memoryDatabase() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(schema);
  return { connection: db };
}

async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = await read();
    if (done(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return read();
}

describe("motor de workflows clonado do OpenBot", () => {
  it("roda trigger + prompt -> llm -> condition -> output e registra o status de cada nó", async () => {
    const database = memoryDatabase();
    const store = new WorkflowStore({ database });
    const runs = new WorkflowRunStore({ database });
    const github = new WorkflowGitHubStore({ database });
    const notices: string[] = [];
    const engine = await Effect.runPromise(
      createWorkflows({
        store,
        runs,
        github,
        delivery: () => null,
        turnAnswer: () => null,
        sendHandoff: () => Effect.succeed("delivery-1"),
        stopDelivery: () => Effect.void,
        generateText: () => Effect.succeed("yes"),
        notify: (notice) => notices.push(`${notice.kind}:${notice.text}`),
        connectionOn: () => false,
        post: () => Effect.succeed({ failure: "not-running" as const }),
        changed: () => undefined,
        rearm: () => undefined,
        timezone: () => "America/Sao_Paulo",
        githubApp: () => null,
      }),
    );

    const graph: WorkflowGraph = {
      nodes: [
        { id: "t1", kind: "trigger", at: { x: 0, y: 0 }, fields: { trigger: "manual" } },
        { id: "p1", kind: "prompt", at: { x: 0, y: 200 }, fields: { text: "Diga sim" } },
        { id: "l1", kind: "llm", at: { x: 300, y: 0 }, fields: { prompt: "{{p1}}" } },
        { id: "c1", kind: "condition", at: { x: 600, y: 0 }, fields: { rule: "Sempre sim" } },
        { id: "o1", kind: "output", at: { x: 900, y: -100 }, fields: { target: "notify", title: "Saída" } },
        { id: "o2", kind: "output", at: { x: 900, y: 100 }, fields: { target: "notify", title: "Não" } },
      ],
      edges: [
        { id: "e1", from: "t1", to: "l1", type: "text" },
        { id: "e5", from: "p1", to: "l1", type: "text" },
        { id: "e2", from: "l1", to: "c1", type: "text" },
        { id: "e3", from: "c1", to: "o1", type: "text", branch: "yes" },
        { id: "e4", from: "c1", to: "o2", type: "text", branch: "no" },
      ],
      strokes: [],
    };
    const created = await Effect.runPromise(engine.create({ title: "Teste", graph }));
    const started = await Effect.runPromise(
      engine.startRun({ workflowId: created.summary.id, requestId: "req-1" }),
    );
    const detail = await waitFor(
      () => Effect.runPromise(engine.run(started.run.id)),
      (value) => ["done", "failed", "stopped"].includes(value.run.status),
    );
    const byNode = Object.fromEntries(detail.steps.map((step) => [step.nodeId, step.status]));
    expect(detail.run.status).toBe("done");
    expect(byNode).toMatchObject({ t1: "done", p1: "done", l1: "done", c1: "done", o1: "done" });
    expect(byNode.o2 ?? "skipped").toBe("skipped");
    expect(notices.some((notice) => notice.startsWith("output:"))).toBe(true);
    await Effect.runPromise(engine.close());
  });
});
