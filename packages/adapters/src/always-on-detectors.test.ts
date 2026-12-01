import { describe, expect, it, vi } from "vitest";
import { scanWorkspacePipelineHealth } from "./always-on-detectors.js";
import {
  buildMorningRevenueDigest,
  DEFAULT_STANDING_BRIEF,
  decideInterruption,
  isWithinQuietHours,
} from "./interruption-policy.js";
import { runSpaceSignalMonitor } from "./signal-monitor-runner.js";

// 2026-12-01 14:00 UTC = 11:00 America/Sao_Paulo (business hours)
const BUSINESS_HOUR = new Date("2026-12-01T14:00:00.000Z");
// 2026-12-01 02:00 UTC = 23:00 America/Sao_Paulo (quiet hours)
const QUIET_HOUR = new Date("2026-12-01T02:00:00.000Z");

describe("Standing Brief & 3-tier Cost-of-Waiting Interruption Policy", () => {
  it("always interrupts immediately on inbound replies, bookings, and approvals even during quiet hours or full daily budget", () => {
    expect(isWithinQuietHours(QUIET_HOUR, DEFAULT_STANDING_BRIEF)).toBe(true);
    expect(isWithinQuietHours(BUSINESS_HOUR, DEFAULT_STANDING_BRIEF)).toBe(false);

    for (const kind of ["inbound_reply", "meeting_booked", "approval_needed"] as const) {
      const decision = decideInterruption(
        {
          kind,
          accountId: "acc-1",
          accountName: "Opah IT",
          reasonKey: "reply:1",
          title: "Resposta recebida",
          summary: "Quero agendar demo",
          occurredAt: QUIET_HOUR,
        },
        DEFAULT_STANDING_BRIEF,
        {
          immediateInterruptionsToday: 99,
          recentAccountAlerts: new Map([["acc-1:reply:1", QUIET_HOUR]]),
          now: QUIET_HOUR,
        },
      );
      expect(decision.tier).toBe("interrupt_now");
    }
  });

  it("enforces quiet hours, 48h per-account cooldown, and daily interruption cap for non-inbound alerts", () => {
    const hotEvent = {
      kind: "account_hot_unworked" as const,
      accountId: "acc-1",
      accountName: "Opah IT",
      reasonKey: "hot:sig-1",
      title: "Conta quente sem abordagem",
      summary: "Vaga aberta há 36h",
      occurredAt: BUSINESS_HOUR,
    };

    // Business hours, within budget, no cooldown -> interrupt_now
    expect(
      decideInterruption(hotEvent, DEFAULT_STANDING_BRIEF, {
        immediateInterruptionsToday: 1,
        recentAccountAlerts: new Map(),
        now: BUSINESS_HOUR,
      }).tier,
    ).toBe("interrupt_now");

    // Quiet hours -> deferred to digest
    expect(
      decideInterruption(hotEvent, DEFAULT_STANDING_BRIEF, {
        immediateInterruptionsToday: 0,
        recentAccountAlerts: new Map(),
        now: QUIET_HOUR,
      }),
    ).toEqual({ tier: "digest", reason: "deferred_quiet_hours" });

    // Daily budget reached (3/3) -> deferred to digest
    expect(
      decideInterruption(hotEvent, DEFAULT_STANDING_BRIEF, {
        immediateInterruptionsToday: 3,
        recentAccountAlerts: new Map(),
        now: BUSINESS_HOUR,
      }),
    ).toEqual({ tier: "digest", reason: "daily_interruption_budget_reached" });

    // Same account + reason alerted 12h ago (inside 48h cooldown) -> silent
    const twelveHoursAgo = new Date(BUSINESS_HOUR.getTime() - 12 * 3_600_000);
    expect(
      decideInterruption(hotEvent, DEFAULT_STANDING_BRIEF, {
        immediateInterruptionsToday: 0,
        recentAccountAlerts: new Map([["acc-1:hot:sig-1", twelveHoursAgo]]),
        now: BUSINESS_HOUR,
      }).tier,
    ).toBe("silent");
  });

  it("returns null for Morning Revenue Digest when nothing is actionable (silent NO_RESPONSE)", () => {
    expect(buildMorningRevenueDigest([])).toBeNull();
    const digest = buildMorningRevenueDigest([
      {
        kind: "account_hot_unworked",
        accountName: "Opah IT",
        title: "Conta quente sem abordagem",
        summary: "Sinal de licitação PNCP há 30h",
      },
      {
        kind: "account_stale_in_stage",
        accountName: "Acme Corp",
        title: 'Parada em "engaged" há 14 dias',
        summary: "Sem contato recente",
      },
    ]);
    expect(digest).toContain("Resumo Matinal de Receita");
    expect(digest).toContain("Opah IT");
    expect(digest).toContain("Acme Corp");
  });
});

describe("scanWorkspacePipelineHealth (zero-LLM detectors)", () => {
  it("detects hot unworked accounts, critical/normal overdue next steps, and stale accounts", async () => {
    const prisma = {
      targetAccount: {
        findMany: vi.fn(async () => [
          {
            id: "acc-hot",
            name: "Opah IT",
            stage: "fit",
            nextStepAt: null,
            nextStepNote: null,
            updatedAt: new Date("2026-11-28T10:00:00.000Z"),
          },
          {
            id: "acc-overdue",
            name: "Beta Cloud",
            stage: "engaged",
            nextStepAt: new Date("2026-11-26T10:00:00.000Z"), // 5d overdue -> critical
            nextStepNote: "Enviar proposta comercial",
            updatedAt: new Date("2026-11-26T10:00:00.000Z"),
          },
          {
            id: "acc-stale",
            name: "Gama Sistemas",
            stage: "contacted",
            nextStepAt: null,
            nextStepNote: null,
            updatedAt: new Date("2026-11-10T10:00:00.000Z"), // 21d stale
          },
        ]),
      },
      targetAccountSignal: {
        findMany: vi.fn(async () => [
          {
            id: "sig-hot-1",
            accountId: "acc-hot",
            phrase: "Contrato PNCP assinado",
            typeId: "licitacoes",
            firedAt: new Date("2026-11-29T10:00:00.000Z"), // 52h ago
          },
        ]),
      },
      targetInteraction: {
        findMany: vi.fn(async () => []),
      },
    };

    const result = await scanWorkspacePipelineHealth({
      prisma: prisma as never,
      spaceId: "space-1",
      config: DEFAULT_STANDING_BRIEF,
      now: BUSINESS_HOUR,
    });

    expect(result.scannedAccounts).toBe(3);
    expect(result.exceptions.map((e) => e.kind)).toEqual([
      "account_hot_unworked",
      "next_step_overdue_critical",
      "account_stale_in_stage",
    ]);
    expect(result.interruptNowCount).toBe(2);
    expect(result.digestCount).toBe(1);
    expect(result.silentCount).toBe(0);
  });
});

describe("runSpaceSignalMonitor (always-on free monitor)", () => {
  it("runs native free signals (registro/crm), emits via createSignal/funnelEvent, and writes search audit logs", async () => {
    const funnelEventCreate = vi.fn(async () => ({ id: "fe-1" }));
    const searchLogCreate = vi.fn(async () => ({ id: "log-1" }));
    const signalCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "sig-new-1",
      ...data,
      firedAt: BUSINESS_HOUR,
      createdAt: BUSINESS_HOUR,
      createdByBotId: null,
      createdByUserId: null,
    }));

    const prisma = {
      targetAccount: {
        findMany: vi.fn(async () => [
          {
            id: "acc-1",
            spaceId: "space-1",
            name: "Opah IT",
            domain: "opah.com.br",
            legalIdentifier: "12345678000195",
          },
        ]),
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Opah IT",
          stage: "engaged",
          nextStepAt: new Date("2026-11-25T10:00:00.000Z"),
          nextStepNote: "Ligar",
          updatedAt: BUSINESS_HOUR,
        })),
      },
      targetAccountSignal: {
        findMany: vi.fn(async () => []),
        findFirst: vi.fn(async () => null),
        create: signalCreate,
      },
      targetInteraction: {
        findMany: vi.fn(async () => []),
      },
      targetSequence: {
        findMany: vi.fn(async () => []),
      },
      signalCheck: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => ({ id: "chk-1" })),
        upsert: vi.fn(async () => ({ id: "chk-1" })),
      },
      funnelEvent: {
        create: funnelEventCreate,
      },
      agentSearchLog: {
        create: searchLogCreate,
      },
    };

    const summary = await runSpaceSignalMonitor({
      prisma: prisma as never,
      spaceId: "space-1",
      organizationId: "org-1",
      signalTypeIds: ["reengajamento"],
      now: BUSINESS_HOUR,
    });

    expect(summary.accountsChecked).toBe(1);
    expect(summary.signalsRecorded).toBe(1);
    expect(signalCreate).toHaveBeenCalledTimes(1);
    expect(funnelEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          spaceId: "space-1",
          accountId: "acc-1",
          eventType: "signal_added",
        }),
      }),
    );
    expect(searchLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          spaceId: "space-1",
          toolName: "always_on_signal_monitor",
          source: "crm-history",
        }),
      }),
    );
  });
});
