import {
  buildPersonaIcpSequence,
  CreateSequenceInput,
  evaluateSequenceCutoff,
} from "@althius/contracts";
import { answerSequence } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import { enforceSequenceCutoff } from "./sequence-tools.js";

const SHARED_ICP = {
  segment: "Logística B2B",
  companySize: "epp" as const,
  pains: ["alto retrabalho operacional na prospecção", "baixa previsibilidade de pipeline"],
  objectives: ["aumentar reuniões qualificadas em 30%"],
  valueProposition: "automatizar pesquisa de contas e cadências consultivas por persona",
};

describe("G30 — Geração de sequência por persona + ICP, ramificação por resposta e regra de corte", () => {
  it("gera frameworks distintos (GPCT, SPIN, BANT) e variações de copy para as 3 personas usando o mesmo ICP", () => {
    const decisor = buildPersonaIcpSequence({
      accountName: "Horizonte Logística",
      contactName: "Ana",
      persona: "decision_maker",
      icp: SHARED_ICP,
    });
    const champion = buildPersonaIcpSequence({
      accountName: "Horizonte Logística",
      contactName: "Bruno",
      persona: "champion",
      icp: SHARED_ICP,
    });
    const influencer = buildPersonaIcpSequence({
      accountName: "Horizonte Logística",
      contactName: "Fernanda",
      persona: "influencer",
      icp: SHARED_ICP,
    });

    // Frameworks must differ per persona
    expect(decisor.framework).toBe("GPCT");
    expect(champion.framework).toBe("SPIN");
    expect(influencer.framework).toBe("BANT");
    expect(new Set([decisor.framework, champion.framework, influencer.framework]).size).toBe(3);

    // Every generated sequence validates cleanly against CreateSequenceInput and includes copy variations
    for (const seq of [decisor, champion, influencer]) {
      const parsed = CreateSequenceInput.safeParse({
        accountId: "acc-1",
        name: seq.name,
        steps: seq.steps.map(({ variations: _v, touchKind: _k, ...step }) => step),
      });
      expect(parsed.success, `valid sequence for ${seq.persona}`).toBe(true);
      expect(seq.steps.every((s) => s.variations.length >= 1)).toBe(true);
      expect(seq.steps[0]?.body).toContain("Logística B2B");
    }

    // Distinct opening copy across personas
    expect(decisor.steps[0]?.body).not.toBe(champion.steps[0]?.body);
    expect(champion.steps[0]?.body).not.toBe(influencer.steps[0]?.body);
  });

  it("respeita os 3 níveis da planilha (simples 10d, média 12d + LinkedIn, complexa 21d + curtida/msg LinkedIn + influenciador)", () => {
    const simples = buildPersonaIcpSequence({
      accountName: "Padaria Central",
      persona: "champion",
      icp: { ...SHARED_ICP, companySize: "me" },
    });
    expect(simples.tier).toBe("simples");
    expect(simples.cutoffDays).toBe(10);
    expect(simples.steps.some((s) => s.channel === "linkedin")).toBe(false);

    const media = buildPersonaIcpSequence({
      accountName: "Distribuidora Sul",
      persona: "champion",
      icp: { ...SHARED_ICP, companySize: "epp" },
    });
    expect(media.tier).toBe("media");
    expect(media.cutoffDays).toBe(12);
    expect(media.steps.some((s) => s.channel === "linkedin")).toBe(true);

    const complexa = buildPersonaIcpSequence({
      accountName: "Grupo Industrial Nacional",
      persona: "decision_maker",
      icp: { ...SHARED_ICP, companySize: "demais" },
    });
    expect(complexa.tier).toBe("complexa");
    expect(complexa.cutoffDays).toBe(21);
    expect(complexa.steps.some((s) => s.touchKind === "linkedin_engagement")).toBe(true);
    expect(complexa.steps.some((s) => s.touchKind === "linkedin_message")).toBe(true);
    expect(complexa.steps.some((s) => s.touchKind === "influencer_touch")).toBe(true);
  });

  it("ramifica por resposta: 'sim' direciona para próximo passo diferente de 'não'/sem resposta", async () => {
    const generated = buildPersonaIcpSequence({
      accountName: "Horizonte Logística",
      contactName: "Bruno",
      persona: "champion",
      icp: SHARED_ICP,
      tier: "media",
    });

    const yesSteps = generated.steps.filter((s) => s.condition === "replied" && s.branch === "yes");
    const noSteps = generated.steps.filter((s) => s.condition === "replied" && s.branch === "no");
    expect(yesSteps.length).toBeGreaterThanOrEqual(1);
    expect(noSteps.length).toBeGreaterThanOrEqual(2);
    expect(yesSteps[0]?.title).not.toBe(noSteps[0]?.title);

    // Simulate active sequence in DB and answer replied = "yes" vs replied = "no"
    const now = new Date("2026-11-24T12:00:00Z");
    const makeRow = () => ({
      id: "seq-g30",
      spaceId: "space-g30",
      accountId: "acc-g30",
      name: generated.name,
      status: "active",
      pauseReason: null,
      endedBy: null,
      approvedByUserId: "user-1",
      approvedAt: now,
      timezone: "America/Sao_Paulo",
      sendDays: [1, 2, 3, 4, 5],
      windowStart: "09:00",
      windowEnd: "17:00",
      dailyLimit: 5,
      intervalMinutes: 30,
      sendOnHolidays: false,
      outcomes: {},
      createdByBotId: null,
      createdByUserId: "user-1",
      createdAt: now,
      updatedAt: now,
      account: { name: "Horizonte Logística", domain: null, archivedAt: null },
      createdByBot: null,
      createdByUser: null,
      steps: generated.steps.map((step, idx) => ({
        id: `step-${idx + 1}`,
        spaceId: "space-g30",
        sequenceId: "seq-g30",
        contactId: null,
        order: idx + 1,
        channel: step.channel,
        linkedinKind: step.linkedinKind ?? "message",
        delayDays: step.delayDays ?? 0,
        condition: step.condition ?? null,
        branch: step.branch ?? null,
        title: step.title,
        subject: step.subject ?? null,
        body: step.body,
        status: idx === 0 ? "sent" : "pending",
        sentAt: idx === 0 ? now : null,
        scheduledAt: null,
        waitReason: null,
        waitDetail: null,
      })),
    });

    // Outcome YES -> skips "no" branch
    const yesStepUpdate = vi.fn().mockResolvedValue({ count: noSteps.length });
    const yesPrisma = {
      targetSequence: {
        findFirst: vi.fn().mockResolvedValue(makeRow()),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      targetSequenceStep: {
        updateMany: yesStepUpdate,
        count: vi.fn().mockResolvedValue(yesSteps.length),
      },
    };
    const yesRes = await answerSequence(yesPrisma as never, "space-g30", {
      id: "seq-g30",
      condition: "replied",
      outcome: "yes",
    });
    expect(yesRes.ok).toBe(true);
    expect(yesStepUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          condition: "replied",
          branch: { not: "yes" },
        }),
        data: expect.objectContaining({ status: "skipped" }),
      }),
    );

    // Outcome NO -> skips "yes" branch and keeps "no" follow-ups
    const noStepUpdate = vi.fn().mockResolvedValue({ count: yesSteps.length });
    const noPrisma = {
      targetSequence: {
        findFirst: vi.fn().mockResolvedValue(makeRow()),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      targetSequenceStep: {
        updateMany: noStepUpdate,
        count: vi.fn().mockResolvedValue(noSteps.length),
      },
    };
    const noRes = await answerSequence(noPrisma as never, "space-g30", {
      id: "seq-g30",
      condition: "replied",
      outcome: "no",
    });
    expect(noRes.ok).toBe(true);
    expect(noStepUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          condition: "replied",
          branch: { not: "no" },
        }),
        data: expect.objectContaining({ status: "skipped" }),
      }),
    );
  });

  it("aplica a regra de 'dar perdido' no dia-limite da cadência e encerra a sequência", async () => {
    const startedAt = new Date("2026-11-01T12:00:00Z");

    // Day 8 in simples (cutoff 10) -> still within cadence
    expect(
      evaluateSequenceCutoff({
        startedAt,
        now: new Date("2026-11-09T12:00:00Z"),
        tier: "simples",
        hasReply: false,
      }),
    ).toMatchObject({ markAsLost: false, discardCandidate: false, recommendedStage: null });

    // Day 10 in simples with reply -> NOT lost
    expect(
      evaluateSequenceCutoff({
        startedAt,
        now: new Date("2026-11-11T12:00:00Z"),
        tier: "simples",
        hasReply: true,
      }),
    ).toMatchObject({ markAsLost: false, discardCandidate: false, recommendedStage: null });

    // Day 10 in simples with NO reply -> markAsLost + discardCandidate + ends sequence scoped to spaceId
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      targetSequence: {
        findFirst: vi.fn().mockResolvedValue({
          id: "seq-lost",
          accountId: "acc-lost",
          status: "active",
          approvedAt: startedAt,
          createdAt: startedAt,
        }),
        updateMany,
      },
    };
    const enforced = await enforceSequenceCutoff(prisma as never, "space-g30", {
      sequenceId: "seq-lost",
      tier: "simples",
      hasReply: false,
      now: new Date("2026-11-11T12:00:00Z"),
    });
    expect(enforced).toMatchObject({
      ok: true,
      ended: true,
      accountId: "acc-lost",
      evaluation: {
        markAsLost: true,
        discardCandidate: true,
        recommendedStage: "discarded",
      },
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: "seq-lost",
        spaceId: "space-g30",
        status: { in: ["proposed", "active", "paused"] },
      },
      data: { status: "ended", endedBy: "cutoff_no_reply" },
    });
  });
});
