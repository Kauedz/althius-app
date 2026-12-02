import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  deleteAutomationWorkflow,
  hashAutomationWebhookSecret,
  rotateAutomationWebhookSecret,
  verifyAutomationWebhookSecret,
} from "./automations.js";

describe("automations DB & RLS migration", () => {
  it("enables PostgreSQL Row-Level Security and tenant/system policies on all 4 new tables", () => {
    const sql = readFileSync(
      resolve(
        import.meta.dirname,
        "../prisma/migrations/20270116002600_automation_workflows_and_custom_signals/migration.sql",
      ),
      "utf8",
    );
    for (const table of [
      "automation_workflows",
      "automation_runs",
      "automation_step_runs",
      "custom_signal_definitions",
    ]) {
      expect(sql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`CREATE POLICY "${table}_tenant" ON "${table}"`);
      expect(sql).toContain(`CREATE POLICY "${table}_system" ON "${table}"`);
    }
  });

  it("rotates webhook secrets as SHA-256 hashes and verifies them in constant time", async () => {
    let savedHash = "";
    const prisma = {
      automationWorkflow: {
        findFirst: vi.fn(async () => ({ id: "wf-1" })),
        update: vi.fn(async ({ data }: { data: { webhookSecretHash: string } }) => {
          savedHash = data.webhookSecretHash;
          return { id: "wf-1" };
        }),
      },
    } as never;

    const rotated = await rotateAutomationWebhookSecret(prisma, "space-1", "wf-1");
    expect(rotated).not.toBeNull();
    expect(rotated?.webhookSecret.startsWith("awh_")).toBe(true);
    expect(savedHash).toBe(hashAutomationWebhookSecret(rotated!.webhookSecret));
    expect(verifyAutomationWebhookSecret(rotated!.webhookSecret, savedHash)).toBe(true);
    expect(verifyAutomationWebhookSecret("awh_wrong_secret", savedHash)).toBe(false);
    expect(verifyAutomationWebhookSecret(null, savedHash)).toBe(false);
  });

  it("scopes deletion strictly by spaceId", async () => {
    const deleteMany = vi.fn(async () => ({ count: 1 }));
    const ok = await deleteAutomationWorkflow(
      { automationWorkflow: { deleteMany } } as never,
      "space-a",
      "wf-9",
    );
    expect(ok).toBe(true);
    expect(deleteMany).toHaveBeenCalledWith({
      where: { id: "wf-9", spaceId: "space-a" },
    });
  });
});
