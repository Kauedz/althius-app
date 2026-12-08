// Provedores dos nós só do Althius (W2e) para o motor de workflows clonado do OpenBot: Sinal, Conta ou contato,
// Passo da cadência, Pergunta da cadência e as ações de conta (start_sequence, add_signal). Eles leem e escrevem os
// dados que o Althius já tem (sinais, contas/contatos, TargetSequence/TargetSequenceStep).
// Envio: um passo de cadência nunca envia direto. Ele só deixa o passo da sequência pronto (scheduledAt = agora) quando
// a sequência da empresa está ativa e aprovada por uma pessoa; quem envia continua sendo o dispatcher de sequências,
// com as regras de horário, dias e limites de sempre. Sequência proposta/pausada = nada é preparado.
import type { PrismaClient } from "@althius/db";
import { outcomesOf } from "@althius/db";
import type { WorkflowStepOutput } from "../workflow-runner.js";

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

function findId(
  upstream: Record<string, unknown> | string,
  key: "accountId" | "sequenceId",
): string | null {
  if (typeof upstream === "string") {
    const match = new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`).exec(upstream);
    return match?.[1] ?? null;
  }
  const direct = str(upstream[key]);
  if (direct) return direct;
  for (const value of Object.values(upstream)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const found = str((value as Record<string, unknown>)[key]);
      if (found) return found;
    }
    if (typeof value === "string") {
      const match = new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`).exec(value);
      if (match?.[1]) return match[1];
    }
  }
  const trigger = upstream.trigger;
  if (trigger && typeof trigger === "object") {
    const found = str((trigger as Record<string, unknown>)[key]);
    if (found) return found;
  }
  return null;
}

type SequenceWithSteps = {
  id: string;
  accountId: string;
  status: string;
  approvedByUserId: string | null;
  outcomes: unknown;
  steps: Array<{
    id: string;
    order: number;
    channel: string;
    linkedinKind: string;
    status: string;
    scheduledAt: Date | null;
    condition: string | null;
    branch: string | null;
    title: string;
  }>;
};

async function loadSequence(
  prisma: PrismaClient,
  spaceId: string,
  input: { sequenceId?: string | null; accountId?: string | null; stepId?: string | null },
): Promise<SequenceWithSteps | null> {
  const include = { steps: { orderBy: { order: "asc" as const } } };
  if (input.stepId) {
    const step = await prisma.targetSequenceStep.findFirst({
      where: { id: input.stepId, spaceId },
      select: { sequenceId: true },
    });
    if (step) {
      const row = await prisma.targetSequence.findFirst({
        where: { id: step.sequenceId, spaceId },
        include,
      });
      if (row) return row as unknown as SequenceWithSteps;
    }
  }
  if (input.sequenceId) {
    const row = await prisma.targetSequence.findFirst({
      where: { id: input.sequenceId, spaceId },
      include,
    });
    if (row) return row as unknown as SequenceWithSteps;
  }
  if (input.accountId) {
    const row = await prisma.targetSequence.findFirst({
      where: {
        accountId: input.accountId,
        spaceId,
        status: { in: ["active", "paused", "proposed"] },
      },
      orderBy: { updatedAt: "desc" },
      include,
    });
    if (row) return row as unknown as SequenceWithSteps;
  }
  // W2e: no company named anywhere (e.g. the "Cadencia" template run with Executar). If the workspace has exactly
  // one cadence, it is unambiguous and is used; with several, the node asks for a company as before.
  const candidates = await prisma.targetSequence.findMany({
    where: { spaceId, status: { in: ["active", "paused", "proposed"] } },
    orderBy: { updatedAt: "desc" },
    take: 2,
    include,
  });
  return candidates.length === 1 ? (candidates[0] as unknown as SequenceWithSteps) : null;
}

const STATUS_LABEL: Record<string, string> = {
  proposed: "proposta, aguardando aprovação",
  active: "ativa",
  paused: "pausada",
  ended: "encerrada",
};

export interface AlthiusNodeProviders {
  runAccountAction: (input: {
    spaceId: string;
    action: string;
    config: Record<string, unknown>;
    upstream: Record<string, unknown>;
  }) => Promise<WorkflowStepOutput>;
  evaluateCadenceCheck: (input: {
    spaceId: string;
    condition: string;
    config: Record<string, unknown>;
    upstream: string;
  }) => Promise<boolean>;
}

export function createAlthiusNodeProviders(deps: {
  prisma: PrismaClient;
  now?: () => Date;
  onAccountChange?: (spaceId: string) => Promise<void>;
}): AlthiusNodeProviders {
  const clock = deps.now ?? (() => new Date());

  return {
    runAccountAction: async (input) => {
      const { prisma } = deps;
      let accountId = str(input.config.accountId) || findId(input.upstream, "accountId");
      const sequenceId = str(input.config.sequenceId) || findId(input.upstream, "sequenceId");

      if (input.action === "signal") {
        const scope = str(input.config.scope) || "all";
        const typeId = str(input.config.signalTypeId);
        const rows = await prisma.targetAccountSignal.findMany({
          where: {
            spaceId: input.spaceId,
            ...(accountId ? { accountId } : {}),
            ...(scope === "type" && typeId ? { typeId } : {}),
          },
          orderBy: { firedAt: "desc" },
          take: 10,
          include: { account: { select: { name: true } } },
        });
        const lines = rows.map(
          (row) =>
            `- ${row.account?.name ?? "Conta"}: ${row.phrase}${row.snippet ? ` (${row.snippet})` : ""}`,
        );
        return {
          text:
            lines.length > 0 ? `Sinais recentes:\n${lines.join("\n")}` : "Nenhum sinal recente.",
          json: {
            signals: rows.map((row) => ({
              id: row.id,
              accountId: row.accountId,
              phrase: row.phrase,
            })),
          },
        };
      }

      if (input.action === "account") {
        if (!accountId) {
          // No company chosen on the node: use the workspace's only company when there is exactly one.
          const only = await prisma.targetAccount.findMany({
            where: { spaceId: input.spaceId, archivedAt: null },
            select: { id: true },
            take: 2,
          });
          if (only.length === 1) accountId = only[0]!.id;
        }
        if (!accountId) throw new Error('O nó "Conta ou contato" precisa de uma conta escolhida.');
        const account = await prisma.targetAccount.findFirst({
          where: { id: accountId, spaceId: input.spaceId },
          select: { id: true, name: true, domain: true, stage: true },
        });
        if (!account) throw new Error("Conta não encontrada neste workspace.");
        const contactId = str(input.config.contactId);
        const contact = contactId
          ? await prisma.targetContact.findFirst({
              where: { id: contactId, spaceId: input.spaceId, accountId },
              select: {
                id: true,
                name: true,
                role: true,
                email: true,
                phone: true,
                linkedinUrl: true,
              },
            })
          : null;
        const sequence = await loadSequence(prisma, input.spaceId, { sequenceId, accountId });
        const summary = [
          `Conta: ${account.name}${account.domain ? ` (${account.domain})` : ""}, etapa ${account.stage}`,
          contact ? `Contato: ${contact.name}${contact.role ? `, ${contact.role}` : ""}` : null,
          sequence
            ? `Cadência: ${STATUS_LABEL[sequence.status] ?? sequence.status}`
            : "Cadência: nenhuma",
        ]
          .filter(Boolean)
          .join("\n");
        // The ids travel as JSON in the text so the cadence steps and checks after this node find the company.
        const ids = {
          accountId: account.id,
          ...(contact ? { contactId: contact.id } : {}),
          ...(sequence ? { sequenceId: sequence.id } : {}),
        };
        return {
          text: `${summary}\n${JSON.stringify(ids)}`,
          json: { ...ids, account: account.name },
        };
      }

      if (input.action === "cadence_step") {
        const stepId = str(input.config.stepId) || null;
        const sequence = await loadSequence(prisma, input.spaceId, {
          sequenceId,
          accountId,
          stepId,
        });
        if (!sequence) {
          throw new Error(
            'O passo da cadência precisa da cadência de uma empresa. Abra "Cadência de uma empresa" no quadro ou ligue um nó "Conta ou contato".',
          );
        }
        const channel = str(input.config.channel);
        const linkedinKind = str(input.config.linkedinKind);
        const condition = str(input.config.condition);
        const branch = str(input.config.branch);
        const preparedStepIds = new Set<string>();
        const collectPrepared = (value: unknown): void => {
          if (!value || typeof value !== "object") return;
          if (Array.isArray(value)) {
            value.forEach(collectPrepared);
            return;
          }
          const record = value as Record<string, unknown>;
          if (record.prepared === true && typeof record.stepId === "string")
            preparedStepIds.add(record.stepId);
          Object.values(record).forEach(collectPrepared);
        };
        collectPrepared(input.upstream);
        const lastPreparedOrder = Math.max(
          -1,
          ...sequence.steps
            .filter((candidate) => preparedStepIds.has(candidate.id))
            .map((candidate) => candidate.order),
        );
        const step =
          (stepId ? sequence.steps.find((candidate) => candidate.id === stepId) : undefined) ??
          sequence.steps.find(
            (candidate) =>
              candidate.status === "pending" &&
              (!channel || candidate.channel === channel) &&
              (!linkedinKind || candidate.linkedinKind === linkedinKind) &&
              (!condition || candidate.condition === condition) &&
              (!branch || candidate.branch === branch) &&
              candidate.order > lastPreparedOrder,
          ) ??
          sequence.steps.find(
            (candidate) =>
              candidate.status === "pending" &&
              (!channel || candidate.channel === channel) &&
              (!linkedinKind || candidate.linkedinKind === linkedinKind) &&
              (!condition || candidate.condition === condition) &&
              (!branch || candidate.branch === branch),
          );
        const approved = sequence.status === "active" && Boolean(sequence.approvedByUserId);
        const base = {
          sequenceId: sequence.id,
          accountId: sequence.accountId,
          stepId: step?.id ?? null,
        };
        if (!step) {
          return {
            text: "Nenhum passo pendente nesta cadência.",
            json: { ...base, prepared: false },
          };
        }
        if (step.status !== "pending") {
          return {
            text: `Passo "${step.title}" já ${step.status === "sent" ? "enviado" : "pulado"}.`,
            json: { ...base, prepared: false, stepStatus: step.status },
          };
        }
        if (!approved) {
          return {
            text: `Passo "${step.title}" não preparado: a cadência está ${STATUS_LABEL[sequence.status] ?? sequence.status}. Nada foi enviado.`,
            json: { ...base, prepared: false, sequenceStatus: sequence.status },
          };
        }
        if (step.condition) {
          const answered = outcomesOf(sequence.outcomes)[
            step.condition as keyof ReturnType<typeof outcomesOf>
          ];
          if (answered !== (step.branch ?? "yes")) {
            return {
              text: `Passo "${step.title}" aguarda a resposta da pergunta da cadência.`,
              json: { ...base, prepared: false },
            };
          }
        }
        if (!step.scheduledAt || step.scheduledAt.getTime() > clock().getTime()) {
          await prisma.targetSequenceStep.updateMany({
            where: { id: step.id, spaceId: input.spaceId, status: "pending" },
            data: { scheduledAt: clock() },
          });
        }
        return {
          text: `Passo "${step.title}" pronto: sai pelo envio de sequências, dentro do horário e dos limites da cadência.`,
          json: { ...base, prepared: true },
        };
      }

      if (input.action === "start_sequence") {
        if (!accountId && !sequenceId) {
          throw new Error(
            'A ação "Iniciar cadência" precisa de uma conta (nó "Conta ou contato" ou gatilho com conta).',
          );
        }
        const sequence = await loadSequence(prisma, input.spaceId, { sequenceId, accountId });
        if (!sequence) {
          return {
            text: "Esta conta ainda não tem cadência. Crie a cadência da empresa no quadro de fluxos.",
            json: { accountId, started: false },
          };
        }
        const approved = sequence.status === "active" && Boolean(sequence.approvedByUserId);
        return {
          text: approved
            ? "Cadência ativa: os passos saem pelo envio de sequências."
            : `Cadência ${STATUS_LABEL[sequence.status] ?? sequence.status}. Nada é enviado antes da aprovação.`,
          json: { sequenceId: sequence.id, accountId: sequence.accountId, active: approved },
        };
      }

      throw new Error(`Ação de conta não suportada: "${input.action}".`);
    },

    evaluateCadenceCheck: async (input) => {
      const sequenceId = findId(input.upstream, "sequenceId");
      const accountId = findId(input.upstream, "accountId");
      const sequence = await loadSequence(deps.prisma, input.spaceId, { sequenceId, accountId });
      if (!sequence) return false;
      const outcomes = outcomesOf(sequence.outcomes) as Record<string, unknown>;
      return outcomes[input.condition] === "yes";
    },
  };
}
