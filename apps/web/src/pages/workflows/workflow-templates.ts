// Copiado do OpenBot (SHA 526becc): packages/ui/src/features/workflows/workflow-start.tsx
// (TemplateStep, WorkflowTemplate, NODE_HEIGHT, NODE_WIDTH, THUMB, link, MORNING_BRIEF, WEEKLY_REPORT,
// PRICE_WATCH, templateThumb).
// Adaptações ao Althius:
// - os textos vêm do catálogo Lingui (o chamador passa `t`), em vez das chaves de i18n do OpenBot;
// - os campos de cada passo viram `config` do nó do Althius (config.triggerKind, config.cron, config.task,
//   config.rule, config.question, config.target);
// - os modelos GitHub (answerIssues) e post com imagem (socialPost) não têm equivalente no Althius e ficaram de fora;
// - entram dois modelos do Althius: "Seguir sinais" e "Cadência".
import type {
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeKind,
} from "@althius/contracts";

type Translate = (key: TemplateTextKey) => string;

export type TemplateTextKey =
  | "morningBrief.title"
  | "morningBrief.brief"
  | "morningBrief.task"
  | "weeklyReport.title"
  | "weeklyReport.brief"
  | "weeklyReport.task"
  | "weeklyReport.question"
  | "priceWatch.title"
  | "priceWatch.brief"
  | "priceWatch.task"
  | "priceWatch.rule"
  | "priceWatch.alert"
  | "followSignals.title"
  | "followSignals.brief"
  | "followSignals.task"
  | "cadence.title"
  | "cadence.brief"
  | "cadence.invite"
  | "cadence.accepted"
  | "cadence.message"
  | "cadence.replied"
  | "cadence.handoff"
  | "cadence.retry";

interface TemplateStep {
  readonly id: string;
  readonly kind: WorkflowNodeKind;
  readonly at: { readonly x: number; readonly y: number };
  readonly label?: TemplateTextKey;
}

export interface WorkflowTemplate {
  readonly id: "morningBrief" | "weeklyReport" | "priceWatch" | "followSignals" | "cadence";
  readonly title: TemplateTextKey;
  readonly brief: TemplateTextKey;
  readonly steps: readonly TemplateStep[];
  readonly edges: readonly WorkflowEdge[];
  readonly fields: (t: Translate) => Record<string, Record<string, unknown>>;
}

const NODE_HEIGHT = 200;
const NODE_WIDTH: Partial<Record<WorkflowNodeKind, number>> = {
  agent: 350,
  llm: 350,
  trigger: 320,
  output: 320,
};
const THUMB = { width: 240, height: 100, margin: 14 };

const link = (from: string, to: string, branch?: WorkflowEdge["branch"]): WorkflowEdge =>
  branch == null
    ? { id: `${from}>${to}:text`, from, to, portType: "text" }
    : { id: `${from}.${branch}>${to}:text`, from, to, portType: "text", branch };

const MORNING_BRIEF: WorkflowTemplate = {
  id: "morningBrief",
  title: "morningBrief.title",
  brief: "morningBrief.brief",
  steps: [
    { id: "start", kind: "trigger", at: { x: 0, y: 40 } },
    { id: "collect", kind: "agent", at: { x: 440, y: 0 } },
    { id: "send", kind: "output", at: { x: 920, y: 40 } },
  ],
  edges: [link("start", "collect"), link("collect", "send")],
  fields: (t) => ({
    start: { triggerKind: "schedule", cron: "0 8 * * *" },
    collect: { task: t("morningBrief.task") },
    send: { target: "notify", title: t("morningBrief.title") },
  }),
};

const WEEKLY_REPORT: WorkflowTemplate = {
  id: "weeklyReport",
  title: "weeklyReport.title",
  brief: "weeklyReport.brief",
  steps: [
    { id: "friday", kind: "trigger", at: { x: 0, y: 40 } },
    { id: "sum", kind: "agent", at: { x: 440, y: 0 } },
    { id: "check", kind: "approval", at: { x: 920, y: 40 } },
    { id: "post", kind: "output", at: { x: 1360, y: 40 } },
  ],
  edges: [link("friday", "sum"), link("sum", "check"), link("check", "post", "approved")],
  fields: (t) => ({
    friday: { triggerKind: "schedule", cron: "0 16 * * 5" },
    sum: { task: t("weeklyReport.task") },
    check: { question: t("weeklyReport.question") },
    post: { target: "notify", title: t("weeklyReport.title") },
  }),
};

const PRICE_WATCH: WorkflowTemplate = {
  id: "priceWatch",
  title: "priceWatch.title",
  brief: "priceWatch.brief",
  steps: [
    { id: "morning", kind: "trigger", at: { x: 0, y: 40 } },
    { id: "read", kind: "agent", at: { x: 440, y: 0 } },
    { id: "lower", kind: "condition", at: { x: 920, y: 40 } },
    { id: "alert", kind: "output", at: { x: 1360, y: 40 } },
  ],
  edges: [link("morning", "read"), link("read", "lower"), link("lower", "alert", "yes")],
  fields: (t) => ({
    morning: { triggerKind: "schedule", cron: "0 9 * * *" },
    read: { task: t("priceWatch.task") },
    lower: { rule: t("priceWatch.rule") },
    alert: { target: "notify", title: t("priceWatch.alert") },
  }),
};

/** Althius: a new signal on a monitored company becomes a short summary and a notification. */
const FOLLOW_SIGNALS: WorkflowTemplate = {
  id: "followSignals",
  title: "followSignals.title",
  brief: "followSignals.brief",
  steps: [
    { id: "signal", kind: "trigger", at: { x: 0, y: 40 } },
    { id: "explain", kind: "agent", at: { x: 440, y: 0 } },
    { id: "notify", kind: "output", at: { x: 920, y: 40 } },
  ],
  edges: [link("signal", "explain"), link("explain", "notify")],
  fields: (t) => ({
    signal: { triggerKind: "signal" },
    explain: { task: t("followSignals.task") },
    notify: { target: "notify", title: t("followSignals.title") },
  }),
};

/**
 * Althius: the cadence as drawn steps. Invite on LinkedIn, then: accepted -> message; not accepted -> second try.
 * After the message: replied -> hand to the person. Each company keeps its own cadence (TargetSequence) in W2c.
 */
const CADENCE: WorkflowTemplate = {
  id: "cadence",
  title: "cadence.title",
  brief: "cadence.brief",
  steps: [
    { id: "start", kind: "trigger", at: { x: 0, y: 200 } },
    { id: "invite", kind: "account_action", at: { x: 440, y: 200 }, label: "cadence.invite" },
    { id: "accepted", kind: "condition", at: { x: 880, y: 200 }, label: "cadence.accepted" },
    { id: "message", kind: "account_action", at: { x: 1320, y: 40 }, label: "cadence.message" },
    { id: "retry", kind: "account_action", at: { x: 1320, y: 400 }, label: "cadence.retry" },
    { id: "replied", kind: "condition", at: { x: 1760, y: 40 }, label: "cadence.replied" },
    { id: "handoff", kind: "output", at: { x: 2200, y: 40 }, label: "cadence.handoff" },
  ],
  edges: [
    link("start", "invite"),
    link("invite", "accepted"),
    link("accepted", "message", "yes"),
    link("accepted", "retry", "no"),
    link("message", "replied"),
    link("replied", "handoff", "yes"),
  ],
  // W2e: the drawn cadence steps are the Althius cadence nodes (config.althiusNode), so the cloned engine runs them
  // as cadence steps/checks of the company's TargetSequence instead of a generic account action / LLM condition.
  fields: () => ({
    start: { triggerKind: "manual" },
    invite: {
      althiusNode: "cadence_step",
      channel: "linkedin",
      linkedinKind: "connection",
      delayDays: 0,
    },
    accepted: {
      althiusNode: "cadence_check",
      condition: "connection_accepted",
      mode: "deterministic",
    },
    message: {
      althiusNode: "cadence_step",
      channel: "linkedin",
      linkedinKind: "message",
      delayDays: 0,
    },
    retry: { althiusNode: "cadence_step", channel: "email", delayDays: 0 },
    replied: { althiusNode: "cadence_check", condition: "replied", mode: "deterministic" },
    handoff: { target: "notify" },
  }),
};

export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  MORNING_BRIEF,
  WEEKLY_REPORT,
  PRICE_WATCH,
  FOLLOW_SIGNALS,
  CADENCE,
];

/** The graph a template puts on the canvas. Node ids get a suffix so two copies never collide. */
export function templateGraph(
  template: WorkflowTemplate,
  t: Translate,
  idSuffix = "",
): WorkflowGraph {
  const fields = template.fields(t);
  const id = (stepId: string) => (idSuffix ? `${stepId}-${idSuffix}` : stepId);
  const nodes: WorkflowNode[] = template.steps.map((step) => ({
    id: id(step.id),
    kind: step.kind,
    x: step.at.x,
    y: step.at.y,
    config: { ...(fields[step.id] ?? {}) },
    ...(step.label ? { label: t(step.label) } : {}),
  }));
  const edges: WorkflowEdge[] = template.edges.map((edge) => ({
    ...edge,
    id: id(edge.id),
    from: id(edge.from),
    to: id(edge.to),
  }));
  return { version: 1, nodes, edges };
}

export function templateThumb(template: WorkflowTemplate) {
  const boxes = template.steps.map((step) => ({
    id: step.id,
    kind: step.kind,
    x: step.at.x,
    y: step.at.y,
    width: NODE_WIDTH[step.kind] ?? 300,
    height: NODE_HEIGHT,
  }));
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  const room = { width: THUMB.width - THUMB.margin * 2, height: THUMB.height - THUMB.margin * 2 };
  const scale = Math.min(room.width / (right - left), room.height / (bottom - top));
  const offset = {
    x: (THUMB.width - (right - left) * scale) / 2,
    y: (THUMB.height - (bottom - top) * scale) / 2,
  };
  const nodes = boxes.map((box) => ({
    id: box.id,
    kind: box.kind,
    x: offset.x + (box.x - left) * scale,
    y: offset.y + (box.y - top) * scale,
    width: box.width * scale,
    height: box.height * scale,
  }));
  const placed = new Map(nodes.map((box) => [box.id, box]));
  const links = template.edges.flatMap((edge) => {
    const from = placed.get(edge.from);
    const to = placed.get(edge.to);
    if (!from || !to) return [];
    const start = { x: from.x + from.width, y: from.y + from.height / 2 };
    const end = { x: to.x, y: to.y + to.height / 2 };
    const bend = Math.max(6, (end.x - start.x) / 2);
    return [
      {
        id: edge.id,
        d: `M ${start.x} ${start.y} C ${start.x + bend} ${start.y}, ${end.x - bend} ${end.y}, ${end.x} ${end.y}`,
      },
    ];
  });
  return { nodes, links };
}

export const TEMPLATE_THUMB = THUMB;
