import type { PrismaClient } from "@althius/db";
import type {
  AlwaysOnEventKind,
  InterruptionDecision,
  StandingBriefConfig,
} from "./interruption-policy.js";
import { decideInterruption } from "./interruption-policy.js";

const DAY_MS = 86_400_000;

export interface PipelineException {
  kind: AlwaysOnEventKind;
  accountId: string;
  accountName: string;
  stage: string;
  reasonKey: string;
  title: string;
  summary: string;
  occurredAt: string;
  decision: InterruptionDecision;
}

export interface PipelineHealthScanResult {
  spaceId: string;
  scannedAccounts: number;
  exceptions: PipelineException[];
  interruptNowCount: number;
  digestCount: number;
  silentCount: number;
}

/**
 * Zero-LLM deterministic Revenue OS pipeline health scanner for one workspace (`spaceId`).
 * Detects 3 concrete revenue leaks purely from Postgres (0 credits, 0 LLM calls):
 * 1. `account_hot_unworked`: fresh buying signal (<14d) on a discovery/fit account with 0 touches since the signal (>=24h old).
 * 2. `next_step_overdue` / `next_step_overdue_critical`: scheduled follow-up past due (>3d = critical).
 * 3. `account_stale_in_stage`: active pipeline account (`fit`/`contacted`/`engaged`) untouched for >= 10 days.
 */
export async function scanWorkspacePipelineHealth(input: {
  prisma: Pick<PrismaClient, "targetAccount" | "targetAccountSignal" | "targetInteraction">;
  spaceId: string;
  config: StandingBriefConfig;
  recentAccountAlerts?: ReadonlyMap<string, Date>;
  immediateInterruptionsToday?: number;
  now?: Date;
  maxAccounts?: number;
}): Promise<PipelineHealthScanResult> {
  const now = input.now ?? new Date();
  const limit = Math.max(1, Math.min(200, input.maxAccounts ?? 100));
  const recentAlerts = input.recentAccountAlerts ?? new Map<string, Date>();
  let immediateCount = input.immediateInterruptionsToday ?? 0;

  const accounts = await input.prisma.targetAccount.findMany({
    where: {
      spaceId: input.spaceId,
      archivedAt: null,
      stage: { notIn: ["won", "lost", "discarded"] },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: limit,
    select: {
      id: true,
      name: true,
      stage: true,
      nextStepAt: true,
      nextStepNote: true,
      updatedAt: true,
    },
  });

  if (accounts.length === 0) {
    return {
      spaceId: input.spaceId,
      scannedAccounts: 0,
      exceptions: [],
      interruptNowCount: 0,
      digestCount: 0,
      silentCount: 0,
    };
  }

  const accountIds = accounts.map((a) => a.id);
  const fourteenDaysAgo = new Date(now.getTime() - 14 * DAY_MS);

  const [recentSignals, recentInteractions] = await Promise.all([
    input.prisma.targetAccountSignal.findMany({
      where: {
        spaceId: input.spaceId,
        accountId: { in: accountIds },
        firedAt: { gte: fourteenDaysAgo },
      },
      orderBy: [{ firedAt: "desc" }],
      select: { id: true, accountId: true, phrase: true, typeId: true, firedAt: true },
    }),
    input.prisma.targetInteraction.findMany({
      where: {
        spaceId: input.spaceId,
        accountId: { in: accountIds },
      },
      orderBy: [{ occurredAt: "desc" }],
      select: { id: true, accountId: true, kind: true, occurredAt: true },
    }),
  ]);

  const latestSignalByAccount = new Map<string, (typeof recentSignals)[number]>();
  for (const sig of recentSignals) {
    if (!latestSignalByAccount.has(sig.accountId)) {
      latestSignalByAccount.set(sig.accountId, sig);
    }
  }

  const latestInteractionByAccount = new Map<string, (typeof recentInteractions)[number]>();
  for (const inter of recentInteractions) {
    if (!latestInteractionByAccount.has(inter.accountId)) {
      latestInteractionByAccount.set(inter.accountId, inter);
    }
  }

  const exceptions: PipelineException[] = [];
  const pushException = (raw: {
    kind: AlwaysOnEventKind;
    accountId: string;
    accountName: string;
    stage: string;
    reasonKey: string;
    title: string;
    summary: string;
    occurredAt: Date;
  }) => {
    const decision = decideInterruption(
      {
        kind: raw.kind,
        accountId: raw.accountId,
        accountName: raw.accountName,
        reasonKey: raw.reasonKey,
        title: raw.title,
        summary: raw.summary,
        occurredAt: raw.occurredAt,
      },
      input.config,
      {
        immediateInterruptionsToday: immediateCount,
        recentAccountAlerts: recentAlerts,
        now,
      },
    );
    if (decision.tier === "interrupt_now") {
      immediateCount += 1;
    }
    exceptions.push({
      ...raw,
      occurredAt: raw.occurredAt.toISOString(),
      decision,
    });
  };

  for (const account of accounts) {
    const latestSig = latestSignalByAccount.get(account.id);
    const latestInter = latestInteractionByAccount.get(account.id);

    // 1. Overdue next step
    if (account.nextStepAt && account.nextStepAt.getTime() < now.getTime()) {
      const overdueDays = Math.max(
        1,
        Math.floor((now.getTime() - account.nextStepAt.getTime()) / DAY_MS),
      );
      const dueIso = account.nextStepAt.toISOString().slice(0, 10);
      const kind: AlwaysOnEventKind =
        overdueDays >= 3 ? "next_step_overdue_critical" : "next_step_overdue";
      pushException({
        kind,
        accountId: account.id,
        accountName: account.name,
        stage: account.stage,
        reasonKey: `next_step_overdue:${dueIso}`,
        title: `Próximo passo vencido há ${overdueDays} dia(s)`,
        summary: account.nextStepNote
          ? account.nextStepNote.slice(0, 200)
          : `Follow-up previsto para ${dueIso} ainda em aberto.`,
        occurredAt: account.nextStepAt,
      });
    }

    // 2. Hot unworked account (signal >= 24h old with no interaction after signal)
    if (
      latestSig &&
      (account.stage === "discovery" || account.stage === "fit") &&
      now.getTime() - latestSig.firedAt.getTime() >= DAY_MS
    ) {
      const workedAfterSignal =
        latestInter && latestInter.occurredAt.getTime() >= latestSig.firedAt.getTime();
      if (!workedAfterSignal) {
        const hoursWaiting = Math.floor((now.getTime() - latestSig.firedAt.getTime()) / 3_600_000);
        pushException({
          kind: "account_hot_unworked",
          accountId: account.id,
          accountName: account.name,
          stage: account.stage,
          reasonKey: `hot_unworked:${latestSig.id}`,
          title: `Conta quente sem abordagem há ${hoursWaiting}h`,
          summary: `Sinal "${latestSig.phrase.slice(0, 140)}" disparado sem nenhum contato posterior.`,
          occurredAt: latestSig.firedAt,
        });
      }
    }

    // 3. Stale in active stage (>= 10 days without interaction/update)
    if (account.stage === "fit" || account.stage === "contacted" || account.stage === "engaged") {
      const lastTouch = latestInter?.occurredAt ?? account.updatedAt;
      const staleDays = Math.floor((now.getTime() - lastTouch.getTime()) / DAY_MS);
      if (staleDays >= 10) {
        pushException({
          kind: "account_stale_in_stage",
          accountId: account.id,
          accountName: account.name,
          stage: account.stage,
          reasonKey: `stale_stage:${account.stage}:${Math.floor(staleDays / 7)}`,
          title: `Parada em "${account.stage}" há ${staleDays} dias`,
          summary: `Sem interação registrada desde ${lastTouch.toISOString().slice(0, 10)}.`,
          occurredAt: lastTouch,
        });
      }
    }
  }

  return {
    spaceId: input.spaceId,
    scannedAccounts: accounts.length,
    exceptions,
    interruptNowCount: exceptions.filter((e) => e.decision.tier === "interrupt_now").length,
    digestCount: exceptions.filter((e) => e.decision.tier === "digest").length,
    silentCount: exceptions.filter((e) => e.decision.tier === "silent").length,
  };
}
