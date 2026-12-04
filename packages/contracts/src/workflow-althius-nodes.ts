// Nós do Althius no canvas de workflows (W2c). Não há equivalente no OpenBot: estes nós leem e escrevem os dados
// que o Althius já tem (sinais, contas/contatos e as sequências/cadências por empresa, TargetSequence e
// TargetSequenceStep). São guardados nos tipos de nó que já existem, com `config.althiusNode`, para o grafo
// continuar válido no contrato e no motor de execução existentes, sem migração:
// - signal, account, cadence_step -> nó `account_action`;
// - cadence_check (pergunta da cadência com saídas Sim/Não) -> nó `condition`, porque só condition e approval
//   podem ter ligações com ramo (validateWorkflowGraph).
import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from "./automations.js";
import type {
  LinkedinKind,
  Sequence,
  SequenceChannel,
  SequenceCondition,
  SequenceStep,
} from "./sequences.js";

export const ALTHIUS_WORKFLOW_NODES = [
  "signal",
  "account",
  "cadence_step",
  "cadence_check",
] as const;
export type AlthiusWorkflowNode = (typeof ALTHIUS_WORKFLOW_NODES)[number];

/** What a signal node watches: the signals the space monitors, or a kind of signal. */
export const SIGNAL_NODE_SCOPES = ["all", "type"] as const;
export type SignalNodeScope = (typeof SIGNAL_NODE_SCOPES)[number];

/** The questions a cadence asks between steps (the same as TargetSequenceStep.condition). */
export const CADENCE_CHECKS: readonly SequenceCondition[] = [
  "connection_accepted",
  "replied",
  "opened",
];

const ALTHIUS_NODE_SET: ReadonlySet<string> = new Set(ALTHIUS_WORKFLOW_NODES);

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value : undefined;

export function althiusNodeOf(
  node: Pick<WorkflowNode, "kind" | "config">,
): AlthiusWorkflowNode | null {
  if (node.kind !== "account_action" && node.kind !== "condition") return null;
  const value = node.config.althiusNode;
  return typeof value === "string" && ALTHIUS_NODE_SET.has(value)
    ? (value as AlthiusWorkflowNode)
    : null;
}

export interface CadenceStepConfig {
  channel: SequenceChannel;
  linkedinKind?: LinkedinKind;
  delayDays: number;
  title?: string;
  body?: string;
  /** The TargetSequenceStep this node was read from, when the cadence belongs to a company. */
  stepId?: string;
  contactId?: string;
}

export interface CadenceCheckConfig {
  condition: SequenceCondition;
}

const CHANNELS: ReadonlySet<string> = new Set(["email", "linkedin", "whatsapp"]);
const LINKEDIN_KINDS: ReadonlySet<string> = new Set(["message", "connection", "connection_note"]);
const CONDITIONS: ReadonlySet<string> = new Set(CADENCE_CHECKS);

export function cadenceStepConfig(node: Pick<WorkflowNode, "config">): CadenceStepConfig {
  const channel = text(node.config.channel);
  const linkedinKind = text(node.config.linkedinKind);
  const delay = node.config.delayDays;
  return {
    channel: channel && CHANNELS.has(channel) ? (channel as SequenceChannel) : "email",
    ...(linkedinKind && LINKEDIN_KINDS.has(linkedinKind)
      ? { linkedinKind: linkedinKind as LinkedinKind }
      : {}),
    delayDays:
      typeof delay === "number" && Number.isFinite(delay) ? Math.max(0, Math.round(delay)) : 0,
    ...(text(node.config.title) ? { title: text(node.config.title) } : {}),
    ...(text(node.config.body) ? { body: text(node.config.body) } : {}),
    ...(text(node.config.stepId) ? { stepId: text(node.config.stepId) } : {}),
    ...(text(node.config.contactId) ? { contactId: text(node.config.contactId) } : {}),
  };
}

export function cadenceCheckConfig(node: Pick<WorkflowNode, "config">): CadenceCheckConfig {
  const condition = text(node.config.condition);
  return {
    condition:
      condition && CONDITIONS.has(condition) ? (condition as SequenceCondition) : "replied",
  };
}

/** The stored node kind of each Althius node. */
export function althiusNodeKind(kind: AlthiusWorkflowNode): WorkflowNode["kind"] {
  return kind === "cadence_check" ? "condition" : "account_action";
}

/** Default config of a new Althius node dropped on the canvas. */
export function defaultAlthiusNodeConfig(kind: AlthiusWorkflowNode): Record<string, unknown> {
  switch (kind) {
    case "signal":
      return { althiusNode: "signal", scope: "all" };
    case "account":
      return { althiusNode: "account" };
    case "cadence_step":
      return {
        althiusNode: "cadence_step",
        channel: "linkedin",
        linkedinKind: "connection",
        delayDays: 0,
      };
    case "cadence_check":
      return {
        althiusNode: "cadence_check",
        condition: "connection_accepted",
        mode: "deterministic",
      };
  }
}

// Cartões compactos da cadência (decisão do Renan, 03/12): o cartão dos nós do Althius tem 210px (era 320px) e a
// configuração aparece só com o nó selecionado, então a cadência da empresa cabe na tela com zoom >= 75% mesmo com a
// barra lateral larga. Coluna = 210 + 80 de folga (as portas ficam 40px para fora do cartão de cada lado).
export const ALTHIUS_NODE_WIDTH = 210;
export const CADENCE_COLUMN = ALTHIUS_NODE_WIDTH + 80;
export const CADENCE_ROW = 170;
/** Espaçamento das cadências desenhadas antes dos cartões compactos (320px + 120px de folga). */
const LEGACY_CADENCE_COLUMN = 440;
const LEGACY_CADENCE_ROW = 260;
const COLUMN = CADENCE_COLUMN;
const ROW = CADENCE_ROW;

const edge = (from: string, to: string, branch?: WorkflowEdge["branch"]): WorkflowEdge =>
  branch == null
    ? { id: `${from}>${to}:text`, from, to, portType: "text" }
    : { id: `${from}.${branch}>${to}:text`, from, to, portType: "text", branch };

/**
 * Draws a company's cadence (its TargetSequence) as workflow nodes:
 * - an account node for the company;
 * - one cadence_step node per step, in order;
 * - a cadence_check node before the first step that waits on a question ("convite aceito?", "respondeu?");
 *   the steps of the "no" answer go below, the "yes" answer keeps the main line.
 * Node ids carry the step id, so saving the drawing back finds the same steps.
 */
export function sequenceToCadenceGraph(
  sequence: Pick<Sequence, "id" | "accountId" | "accountName" | "steps">,
): WorkflowGraph {
  const nodes: WorkflowNode[] = [];
  const edges: WorkflowEdge[] = [];
  const account: WorkflowNode = {
    id: `account-${sequence.accountId}`.slice(0, 80),
    kind: "account_action",
    x: 0,
    y: 0,
    label: sequence.accountName,
    config: { althiusNode: "account", accountId: sequence.accountId, sequenceId: sequence.id },
  };
  nodes.push(account);

  const steps = [...sequence.steps].sort((a, b) => a.order - b.order);
  let column = 1;
  /** The column of the last node on the main line, so a "no" step can sit right below it instead of opening a column. */
  let mainColumn = 0;
  /** The last node of the main line, and whether the next edge leaving it is the "yes" of a question. */
  let mainTail = account.id;
  let mainBranch: WorkflowEdge["branch"] | undefined;
  /** For each question: its check node, and the last node of its "no" line (none yet = the check itself). */
  const checks = new Map<SequenceCondition, { checkId: string; noTail: string | null }>();

  for (const step of steps) {
    const stepNode: WorkflowNode = {
      id: `step-${step.id}`.slice(0, 80),
      kind: "account_action",
      x: column * COLUMN,
      y: step.condition && step.branch === "no" ? ROW : 0,
      label: step.title,
      config: {
        althiusNode: "cadence_step",
        channel: step.channel,
        linkedinKind: step.linkedinKind,
        delayDays: step.delayDays,
        stepId: step.id,
        ...(step.contactId ? { contactId: step.contactId } : {}),
        ...(step.body ? { body: step.body } : {}),
        ...(step.condition ? { condition: step.condition } : {}),
        ...(step.branch ? { branch: step.branch } : {}),
      },
    };

    if (step.condition && !checks.has(step.condition)) {
      const checkId = `check-${step.condition}`;
      checks.set(step.condition, { checkId, noTail: null });
      nodes.push({
        id: checkId,
        kind: "condition",
        x: column * COLUMN,
        y: 0,
        config: { althiusNode: "cadence_check", condition: step.condition, mode: "deterministic" },
      });
      edges.push(edge(mainTail, checkId, mainBranch));
      mainTail = checkId;
      mainBranch = "yes";
      column += 1;
      stepNode.x = column * COLUMN;
    }
    const isNoBranch = Boolean(step.condition && step.branch === "no");
    if (isNoBranch) stepNode.x = mainColumn * COLUMN;
    nodes.push(stepNode);

    if (step.condition && step.branch === "no") {
      const check = checks.get(step.condition)!;
      edges.push(
        check.noTail ? edge(check.noTail, stepNode.id) : edge(check.checkId, stepNode.id, "no"),
      );
      check.noTail = stepNode.id;
    } else {
      edges.push(edge(mainTail, stepNode.id, mainBranch));
      mainTail = stepNode.id;
      mainBranch = undefined;
    }
    // A "no" step goes below the main line in the column of the step it branches from: the drawing stays shorter,
    // so "fit to screen" keeps a readable zoom.
    if (!isNoBranch) {
      mainColumn = column;
      column += 1;
    }
  }
  return { version: 1, nodes, edges };
}

export interface CadenceStepPatch {
  stepId: string;
  channel: SequenceChannel;
  linkedinKind?: LinkedinKind;
  delayDays: number;
}

/**
 * What changed in the drawing of a company's cadence, for the steps it came from. Only steps that exist in the
 * sequence are written back; nodes added on the canvas are left for a later slice.
 */
export function cadenceGraphStepPatches(
  graph: Pick<WorkflowGraph, "nodes">,
  sequence: Pick<Sequence, "steps">,
): CadenceStepPatch[] {
  const known = new Map(sequence.steps.map((step) => [step.id, step]));
  const patches: CadenceStepPatch[] = [];
  for (const node of graph.nodes) {
    if (althiusNodeOf(node) !== "cadence_step") continue;
    const config = cadenceStepConfig(node);
    if (!config.stepId) continue;
    const step: SequenceStep | undefined = known.get(config.stepId);
    if (!step) continue;
    const changed =
      step.channel !== config.channel ||
      step.delayDays !== config.delayDays ||
      (step.linkedinKind ?? undefined) !== (config.linkedinKind ?? step.linkedinKind ?? undefined);
    if (!changed) continue;
    patches.push({
      stepId: step.id,
      channel: config.channel,
      ...(config.linkedinKind ? { linkedinKind: config.linkedinKind } : {}),
      delayDays: config.delayDays,
    });
  }
  return patches;
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.5;

/**
 * Redesenha no espaçamento compacto uma cadência de empresa salva com o espaçamento antigo (colunas de 440px),
 * mantendo a ordem das colunas e a linha de baixo das respostas "não". Só mexe quando o desenho ainda é o gerado:
 * todos os nós são nós do Althius e cada coluna e linha cai na grade antiga. Devolve o mesmo grafo quando nada muda.
 * A vista salva é descartada para o quadro abrir ajustado à tela.
 */
export function compactCadenceLayout(graph: WorkflowGraph): WorkflowGraph {
  if (graph.nodes.length === 0 || !graph.nodes.every((node) => althiusNodeOf(node) !== null))
    return graph;
  const xs = [...new Set(graph.nodes.map((node) => node.x))].sort((a, b) => a - b);
  const left = xs[0] ?? 0;
  const onLegacyGrid = xs.every((x, index) => near(x - left, index * LEGACY_CADENCE_COLUMN));
  const usesOldSpacing = xs.some(
    (x, index) => index > 0 && near(x - (xs[index - 1] ?? 0), LEGACY_CADENCE_COLUMN),
  );
  if (!onLegacyGrid || !usesOldSpacing) return graph;
  const columnOf = (x: number) => Math.round((x - left) / LEGACY_CADENCE_COLUMN);
  const { viewport: _savedView, ...rest } = graph;
  return {
    ...rest,
    nodes: graph.nodes.map((node) => ({
      ...node,
      x: left + columnOf(node.x) * COLUMN,
      y: near(node.y, LEGACY_CADENCE_ROW) ? ROW : node.y,
    })),
  };
}
