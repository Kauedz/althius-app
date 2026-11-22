import { describe, expect, it, vi } from "vitest";
import { createSignal, updateAccount } from "./accounts.js";
import { createInteraction } from "./accounts-interactions.js";
import {
  emitFunnelEvent,
  getFunnelSpaceConfig,
  hasOpenFunnelDraft,
  listAccountPendingSuggestions,
} from "./funnel-events.js";

describe("funnel-events db helpers", () => {
  it("deduplicates identical events via P2002 idempotency key", async () => {
    const seen = new Set<string>();
    const create = vi.fn(
      async ({ data }: { data: { spaceId: string; idempotencyKey: string } }) => {
        const k = `${data.spaceId}:${data.idempotencyKey}`;
        if (seen.has(k)) {
          const err = new Error("Unique constraint") as Error & { code: string };
          err.code = "P2002";
          throw err;
        }
        seen.add(k);
        return { id: `evt_${seen.size}` };
      },
    );
    const prisma = { funnelEvent: { create } } as never;

    const first = await emitFunnelEvent(prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "signal_added",
      factId: "sig_42",
      payload: { signalId: "sig_42", phrase: "Abriu nova filial" },
    });
    const second = await emitFunnelEvent(prisma, {
      spaceId: "sp_1",
      accountId: "acc_1",
      eventType: "signal_added",
      factId: "sig_42",
      payload: { signalId: "sig_42", phrase: "Abriu nova filial" },
    });

    expect(first).toEqual({ emitted: true, eventId: "evt_1" });
    expect(second).toEqual({ emitted: false, eventId: null });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("emits account_stage_changed when updateAccount changes stage, not when stage is unchanged", async () => {
    const emitted: unknown[] = [];
    const now = new Date("2026-11-22T15:00:00.000Z");
    const prisma = {
      targetAccount: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce({ stage: "fit" })
          .mockResolvedValueOnce({
            id: "acc_1",
            spaceId: "sp_1",
            name: "Acme",
            domain: "acme.com.br",
            segment: "Indústria",
            fit: "fit",
            stage: "reaching_out",
            wonAt: null,
            archivedAt: null,
            legalIdentifier: null,
            crmName: null,
            crmUrl: null,
            sentToCrmAt: null,
            crmCheckedAt: null,
            registryData: null,
            location: null,
            nextStepAt: null,
            nextStepNote: null,
            createdByBotId: null,
            createdByUserId: "u_1",
            assignedUserId: "u_1",
            createdAt: now,
            updatedAt: now,
            contacts: [],
            signals: [],
            interactions: [],
            assignedUser: null,
          })
          .mockResolvedValueOnce({ stage: "reaching_out" })
          .mockResolvedValueOnce({
            id: "acc_1",
            spaceId: "sp_1",
            name: "Acme",
            domain: "acme.com.br",
            segment: "Indústria",
            fit: "fit",
            stage: "reaching_out",
            wonAt: null,
            archivedAt: null,
            legalIdentifier: null,
            crmName: null,
            crmUrl: null,
            sentToCrmAt: null,
            crmCheckedAt: null,
            registryData: null,
            location: null,
            nextStepAt: null,
            nextStepNote: null,
            createdByBotId: null,
            createdByUserId: "u_1",
            assignedUserId: "u_1",
            createdAt: now,
            updatedAt: now,
            contacts: [],
            signals: [],
            interactions: [],
            assignedUser: null,
          }),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      funnelEvent: {
        create: vi.fn(async ({ data }: { data: unknown }) => {
          emitted.push(data);
          return { id: `evt_${emitted.length}` };
        }),
      },
    } as never;

    const moved = await updateAccount(prisma, "sp_1", { id: "acc_1", stage: "reaching_out" });
    expect(moved.ok).toBe(true);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({
      eventType: "account_stage_changed",
      payload: { fromStage: "fit", toStage: "reaching_out" },
    });

    const same = await updateAccount(prisma, "sp_1", { id: "acc_1", stage: "reaching_out" });
    expect(same.ok).toBe(true);
    expect(emitted).toHaveLength(1);
  });

  it("emits signal_added on createSignal, inbound_reply and meeting_logged on createInteraction", async () => {
    const emitted: Array<{ eventType: string; idempotencyKey: string; payload: unknown }> = [];
    const now = new Date("2026-11-22T15:00:00.000Z");
    const prisma = {
      targetAccount: {
        findFirst: vi.fn(async () => ({ id: "acc_1", archivedAt: null })),
      },
      targetAccountSignal: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => ({
          id: "sig_7",
          spaceId: "sp_1",
          accountId: "acc_1",
          phrase: "Contratando head comercial",
          source: "linkedin",
          firedAt: now,
          typeId: "vagas-comerciais",
          detector: "bot",
        })),
      },
      targetContact: {
        findFirst: vi.fn(async () => null),
      },
      targetInteraction: {
        create: vi
          .fn()
          .mockResolvedValueOnce({
            id: "int_1",
            spaceId: "sp_1",
            accountId: "acc_1",
            contactId: null,
            kind: "email_received",
            channel: "email",
            occurredAt: now,
            note: "Vamos conversar amanhã",
            origin: "manual",
          })
          .mockResolvedValueOnce({
            id: "int_2",
            spaceId: "sp_1",
            accountId: "acc_1",
            contactId: null,
            kind: "meeting",
            channel: "phone",
            occurredAt: now,
            note: "Reunião de descoberta",
            origin: "manual",
          })
          .mockResolvedValueOnce({
            id: "int_3",
            spaceId: "sp_1",
            accountId: "acc_1",
            contactId: null,
            kind: "call",
            channel: "whatsapp",
            occurredAt: now,
            note: null,
            origin: "bridge",
          }),
      },
      targetSequence: {
        findMany: vi.fn(async () => []),
        updateMany: vi.fn(async () => ({ count: 0 })),
      },
      funnelEvent: {
        create: vi.fn(
          async ({
            data,
          }: {
            data: { eventType: string; idempotencyKey: string; payload: unknown };
          }) => {
            emitted.push(data);
            return { id: `evt_${emitted.length}` };
          },
        ),
      },
    } as never;

    await createSignal(
      prisma,
      "sp_1",
      { accountId: "acc_1", phrase: "Contratando head comercial", typeId: "vagas-comerciais" },
      { createdByBotId: "bot_1" },
    );
    await createInteraction(
      prisma,
      "sp_1",
      {
        accountId: "acc_1",
        kind: "email_received",
        channel: "email",
        note: "Vamos conversar amanhã",
      },
      { createdByUserId: "u_1", origin: "manual" },
    );
    await createInteraction(
      prisma,
      "sp_1",
      { accountId: "acc_1", kind: "meeting", channel: "phone", note: "Reunião de descoberta" },
      { createdByUserId: "u_1", origin: "manual" },
    );
    await createInteraction(
      prisma,
      "sp_1",
      { accountId: "acc_1", kind: "call", channel: "whatsapp" },
      { origin: "bridge", reply: true },
    );

    expect(emitted.map((e) => e.eventType)).toEqual([
      "signal_added",
      "inbound_reply",
      "meeting_logged",
      "inbound_reply",
    ]);
    expect(emitted[0]?.idempotencyKey).toBe("signal_added:sig_7");
    expect(emitted[1]?.idempotencyKey).toBe("inbound_reply:int_1");
    expect(emitted[2]?.idempotencyKey).toBe("meeting_logged:int_2");
    expect(emitted[3]?.idempotencyKey).toBe("inbound_reply:int_3");
  });

  it("defaults space funnel config with autopilotSendEnabled false", async () => {
    const prisma = {
      funnelSpaceConfig: { findUnique: vi.fn(async () => null) },
    } as never;
    const cfg = await getFunnelSpaceConfig(prisma, "sp_1");
    expect(cfg).toEqual({ enabled: true, autopilotSendEnabled: false });
  });

  it("detects open drafts for repeat cutoff and lists pending suggestions per account", async () => {
    const now = new Date("2026-11-22T15:00:00.000Z");
    const prisma = {
      targetSequence: {
        findFirst: vi.fn(async () => ({ id: "seq_1" })),
        findMany: vi.fn(async () => [
          { id: "seq_1", name: "Cadência Acme", createdByBotId: "bot_1", createdAt: now },
        ]),
      },
      funnelTriggerRun: {
        findMany: vi.fn(async () => [
          {
            id: "tr_1",
            sequenceId: "seq_1",
            runId: null,
            approvalKind: "sequence",
            playbookId: "propose_sequence_on_stage",
            summary: "Sequência proposta com 5 passos",
            createdAt: now,
            routine: { name: "Propor sequência", botId: "bot_1" },
          },
          {
            id: "tr_2",
            sequenceId: null,
            runId: "run_9",
            approvalKind: "chat",
            playbookId: "signal_touch_draft",
            summary: "Toque sobre sinal pronto para revisão",
            createdAt: now,
            routine: { name: "Toque por sinal", botId: "bot_1" },
          },
        ]),
      },
      run: {
        findFirst: vi.fn(async () => ({ id: "run_9" })),
        findMany: vi.fn(async () => [{ id: "run_9" }]),
      },
    } as never;

    expect(
      await hasOpenFunnelDraft(prisma, {
        spaceId: "sp_1",
        accountId: "acc_1",
        playbookId: "propose_sequence_on_stage",
        action: "propose_sequence",
      }),
    ).toBe(true);

    const suggestions = await listAccountPendingSuggestions(prisma, "sp_1", "acc_1", "u_1");
    expect(suggestions).toHaveLength(2);
    expect(suggestions.map((s) => s.kind).sort()).toEqual(["chat", "sequence"]);
  });
});
