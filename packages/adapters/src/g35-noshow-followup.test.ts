import {
  ACCOUNT_STAGES,
  ASSIGNABLE_ACCOUNT_STAGES,
  buildNoShowFollowUpInput,
  MoveAccountInput,
  NO_SHOW_SEQUENCE_PREFIX,
  NO_SHOW_STAGE,
} from "@althius/contracts";
import { ensureNoShowFollowUpSequence } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import { accountUpdate } from "./account-tools.js";

function createNoShowDb(options: {
  accounts: Array<{
    id: string;
    spaceId: string;
    name: string;
    stage: string;
    archivedAt?: Date | null;
    assignedUserId?: string | null;
    createdByUserId?: string | null;
  }>;
  contacts?: Array<{
    id: string;
    spaceId: string;
    accountId: string;
    name: string;
    email?: string | null;
    phone?: string | null;
    linkedinUrl?: string | null;
    committeeStatus?: string | null;
  }>;
}) {
  const accounts = options.accounts.map((a) => ({
    domain: null as string | null,
    segment: null as string | null,
    fit: null as string | null,
    wonAt: null as Date | null,
    legalIdentifier: null as string | null,
    location: null as unknown,
    registryData: null as unknown,
    nextStepAt: null as Date | null,
    nextStepNote: null as string | null,
    crmName: null as string | null,
    crmUrl: null as string | null,
    sentToCrmAt: null as Date | null,
    crmCheckedAt: null as Date | null,
    receitaCheckedAt: null as Date | null,
    createdAt: new Date(),
    updatedAt: new Date(),
    archivedAt: null as Date | null,
    assignedUserId: null as string | null,
    createdByUserId: null as string | null,
    contacts: [] as unknown[],
    signals: [] as unknown[],
    interactions: [] as unknown[],
    assignedUser: null as { name: string } | null,
    ...a,
  }));
  const sequences: Array<{
    id: string;
    spaceId: string;
    accountId: string;
    name: string;
    status: string;
    steps: unknown[];
  }> = [];
  let seqNum = 0;

  const prisma = {
    targetAccount: {
      findFirst: vi.fn(
        async ({ where }: { where: { id?: string; spaceId?: string; archivedAt?: null } }) => {
          return (
            accounts.find(
              (a) =>
                a.id === where.id &&
                a.spaceId === where.spaceId &&
                (where.archivedAt === undefined || a.archivedAt === where.archivedAt),
            ) ?? null
          );
        },
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; spaceId: string };
          data: { stage?: string };
        }) => {
          const acc = accounts.find((a) => a.id === where.id && a.spaceId === where.spaceId);
          if (!acc) return { count: 0 };
          if (data.stage) acc.stage = data.stage;
          acc.updatedAt = new Date();
          return { count: 1 };
        },
      ),
    },
    targetContact: {
      findFirst: vi.fn(
        async ({ where }: { where: { spaceId: string; accountId: string } }) =>
          (options.contacts ?? []).find(
            (c) =>
              c.spaceId === where.spaceId &&
              c.accountId === where.accountId &&
              c.committeeStatus !== "discarded",
          ) ?? null,
      ),
      findMany: vi.fn(
        async ({
          where,
        }: {
          where: { spaceId: string; accountId: string; id?: { in: string[] } };
        }) =>
          (options.contacts ?? []).filter(
            (c) =>
              c.spaceId === where.spaceId &&
              c.accountId === where.accountId &&
              (!where.id || where.id.in.includes(c.id)),
          ),
      ),
    },
    targetSequence: {
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: {
            spaceId: string;
            accountId: string;
            status?: { in: string[] };
            name?: { startsWith: string };
          };
        }) =>
          sequences.find(
            (s) =>
              s.spaceId === where.spaceId &&
              s.accountId === where.accountId &&
              (!where.status || where.status.in.includes(s.status)) &&
              (!where.name || s.name.startsWith(where.name.startsWith)),
          ) ?? null,
      ),
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            spaceId: string;
            accountId: string;
            name: string;
            status: string;
            steps: { create: unknown[] };
          };
        }) => {
          seqNum += 1;
          const row = {
            id: `seq-${seqNum}`,
            spaceId: data.spaceId,
            accountId: data.accountId,
            name: data.name,
            status: data.status,
            steps: data.steps.create,
          };
          sequences.push(row);
          return row;
        },
      ),
    },
  };

  return { prisma, sequences, accounts };
}

describe("G35 — etapas de pipeline expandidas + follow-up automático de NoShow", () => {
  it("inclui no_show logo após meeting na ordem canônica do funil e permite atribuição manual", () => {
    expect(ACCOUNT_STAGES).toEqual([
      "discovery",
      "hot",
      "fit",
      "reaching_out",
      "replied",
      "meeting",
      "no_show",
      "in_crm",
      "discarded",
    ]);
    expect(ASSIGNABLE_ACCOUNT_STAGES).toContain(NO_SHOW_STAGE);
    expect(MoveAccountInput.safeParse({ id: "acc-1", stage: "no_show" }).success).toBe(true);
  });

  it("buildNoShowFollowUpInput gera cadência de 3 passos com ramificação replied=no e canal do contato", () => {
    const seq = buildNoShowFollowUpInput({
      accountId: "acc-1",
      accountName: "Logística Alfa",
      contact: {
        id: "c-1",
        name: "Mariana Costa",
        email: "mariana@alfa.com.br",
        phone: "+5511999998888",
      },
    });
    expect(seq.name).toBe(`${NO_SHOW_SEQUENCE_PREFIX} Logística Alfa`);
    expect(seq.steps).toHaveLength(3);
    expect(seq.steps[0]?.channel).toBe("whatsapp");
    expect(seq.steps[0]?.delayDays).toBe(0);
    expect(seq.steps[1]?.channel).toBe("email");
    expect(seq.steps[1]?.condition).toBe("replied");
    expect(seq.steps[1]?.branch).toBe("no");
    expect(seq.steps[2]?.delayDays).toBe(5);
    expect(seq.steps[2]?.body).toContain("Mariana");
    expect(seq.steps[2]?.body).toContain("Logística Alfa");
  });

  it("ensureNoShowFollowUpSequence cria proposta (status=proposed, nunca auto-enviada) e é idempotente", async () => {
    const { prisma, sequences } = createNoShowDb({
      accounts: [
        {
          id: "acc-1",
          spaceId: "space-a",
          name: "Acme Indústria",
          stage: "no_show",
          assignedUserId: "user-1",
        },
        {
          id: "acc-2",
          spaceId: "space-b",
          name: "Beta Outro Tenant",
          stage: "no_show",
          assignedUserId: "user-2",
        },
      ],
      contacts: [
        {
          id: "c-a",
          spaceId: "space-a",
          accountId: "acc-1",
          name: "Carlos Silva",
          email: "carlos@acme.com.br",
          phone: "+5511988887777",
        },
        {
          id: "c-b",
          spaceId: "space-b",
          accountId: "acc-2",
          name: "Contato Outro Space",
          email: "outro@beta.com.br",
        },
      ],
    });

    const first = await ensureNoShowFollowUpSequence(prisma as never, "space-a", {
      accountId: "acc-1",
      userId: "user-1",
    });
    expect(first).toEqual({ ok: true, created: true, sequenceId: "seq-1" });
    expect(sequences).toHaveLength(1);
    expect(sequences[0]?.status).toBe("proposed");
    expect(sequences[0]?.spaceId).toBe("space-a");
    expect(sequences[0]?.name).toContain("Acme Indústria");

    // Idempotência: chamar novamente não duplica a sequência de NoShow
    const second = await ensureNoShowFollowUpSequence(prisma as never, "space-a", {
      accountId: "acc-1",
      userId: "user-1",
    });
    expect(second).toEqual({ ok: true, created: false, sequenceId: "seq-1" });
    expect(sequences).toHaveLength(1);

    // Isolamento multi-tenant: space-a não pode criar sequência para conta do space-b
    const crossTenant = await ensureNoShowFollowUpSequence(prisma as never, "space-a", {
      accountId: "acc-2",
      userId: "user-1",
    });
    expect(crossTenant).toEqual({ ok: false, error: "Account not found." });
    expect(sequences).toHaveLength(1);
  });

  it("mover para outras etapas continua manual (sem criar sequência); mover para no_show dispara automaticamente o follow-up", async () => {
    const { prisma, sequences } = createNoShowDb({
      accounts: [
        {
          id: "acc-1",
          spaceId: "space-a",
          name: "Transportadora Sul",
          stage: "fit",
          assignedUserId: "user-1",
        },
      ],
      contacts: [
        {
          id: "c-1",
          spaceId: "space-a",
          accountId: "acc-1",
          name: "Pedro Almeida",
          email: "pedro@sul.com.br",
        },
      ],
    });

    // Mover para meeting -> manual, não cria sequência
    const toMeeting = await accountUpdate(
      { prisma: prisma as never },
      { spaceId: "space-a", id: "acc-1", stage: "meeting" },
    );
    expect("account" in toMeeting && toMeeting.account.stage).toBe("meeting");
    expect(sequences).toHaveLength(0);

    // Mover de meeting -> no_show -> cria automaticamente sequência de follow-up proposta
    const toNoShow = await accountUpdate(
      { prisma: prisma as never },
      { spaceId: "space-a", id: "acc-1", stage: "no_show" },
    );
    expect("account" in toNoShow && toNoShow.account.stage).toBe("no_show");
    expect(sequences).toHaveLength(1);
    expect(sequences[0]?.status).toBe("proposed");
    expect(sequences[0]?.name).toBe(`${NO_SHOW_SEQUENCE_PREFIX} Transportadora Sul`);

    // Mover novamente para no_show (já estava em no_show) -> não duplica
    await accountUpdate(
      { prisma: prisma as never },
      { spaceId: "space-a", id: "acc-1", stage: "no_show" },
    );
    expect(sequences).toHaveLength(1);
  });
});
