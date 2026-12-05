// Adaptador Althius -> motor de workflows clonado do OpenBot: converte o grafo do Althius (automation_workflows.graph)
// para o grafo do motor. O Althius continua dono do grafo; o motor só recebe uma cópia espelhada a cada execução.
// Nós só do Althius (signal, account, cadence_step, cadence_check, voice, media, ações de conta e saídas por
// WhatsApp/e-mail/chat do bot/webhook) são espelhados no tipo de nó do OpenBot mais próximo e guardam o tipo original
// em `fields.althiusNode` (e a configuração inteira em `fields.althiusConfig`, JSON).
import type {
  WorkflowEdge as AlthiusEdge,
  WorkflowGraph as AlthiusGraph,
  WorkflowNode as AlthiusNode,
} from "@althius/contracts";
import { althiusNodeOf } from "@althius/contracts";
import type {
  WorkflowEdge,
  WorkflowFields,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeKind,
} from "@openbot/contracts/ipc";

/** Marker read by the adapter's generateText to evaluate an Althius deterministic condition without a model. */
export const ALTHIUS_DETERMINISTIC_PREFIX = "[althius:deterministic] ";
/** Marker read by the adapter's generateText to evaluate a cadence check (connection_accepted | replied | opened). */
export const ALTHIUS_CADENCE_CHECK_PREFIX = "[althius:cadence-check] ";
/** Agent id given to mirrored Althius steps that are not real agents (the adapter dispatches by althiusNode). */
export const ALTHIUS_STEP_AGENT = "althius";

const ANNOTATIONS: ReadonlySet<string> = new Set(["note", "shape", "text"]);

export interface GraphConversion {
  graph: WorkflowGraph;
  /** Althius node id -> mirrored engine kind. */
  kinds: Map<string, WorkflowNodeKind>;
  /** Edges dropped because they touch an annotation or a node that was not mirrored. */
  droppedEdges: string[];
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

function primitiveFields(config: Record<string, unknown>): WorkflowFields {
  const fields: WorkflowFields = {};
  for (const [key, value] of Object.entries(config)) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
      fields[key] = value;
  }
  return fields;
}

function triggerType(node: AlthiusNode): "manual" | "schedule" | "webhook" {
  const kind = str(node.config.triggerKind) || "manual";
  if (kind === "schedule") return str(node.config.cron) ? "schedule" : "manual";
  if (kind === "manual") return "manual";
  // signal, whatsapp, email, funnel_event, webhook: external events arrive through receiveWebhook.
  return "webhook";
}

function mirrorNode(node: AlthiusNode, defaultBotId: string | null | undefined): WorkflowNode {
  const althius = althiusNodeOf(node);
  const config = node.config ?? {};
  const fields: WorkflowFields = {
    ...primitiveFields(config),
    althiusKind: node.kind,
    ...(althius ? { althiusNode: althius } : {}),
    althiusConfig: JSON.stringify(config),
  };
  let kind: WorkflowNodeKind;
  let schedule: WorkflowNode["schedule"];

  switch (node.kind) {
    case "trigger": {
      kind = "trigger";
      const trigger = triggerType(node);
      fields.trigger = trigger;
      if (trigger === "schedule") schedule = { kind: "custom", expression: str(config.cron) };
      break;
    }
    case "agent":
      kind = "agent";
      fields.agentId = str(config.botId) || defaultBotId || ALTHIUS_STEP_AGENT;
      fields.task = str(config.task);
      break;
    case "llm":
      kind = "llm";
      fields.prompt = str(config.prompt);
      if (str(config.system)) fields.system = str(config.system);
      break;
    case "condition": {
      kind = "condition";
      if (althius === "cadence_check") {
        fields.rule = `${ALTHIUS_CADENCE_CHECK_PREFIX}${str(config.condition) || "replied"}`;
      } else {
        const mode = str(config.mode) || (str(config.operator) ? "deterministic" : "llm");
        if (mode === "deterministic") {
          fields.rule = `${ALTHIUS_DETERMINISTIC_PREFIX}${JSON.stringify({
            operator: str(config.operator) || "is_not_empty",
            field: str(config.field) || null,
            compareValue:
              typeof config.compareValue === "string" ||
              typeof config.compareValue === "number" ||
              typeof config.compareValue === "boolean"
                ? config.compareValue
                : null,
          })}`;
        } else {
          fields.rule = str(config.rule);
        }
      }
      break;
    }
    case "approval":
      kind = "approval";
      fields.question = str(config.question);
      break;
    case "output":
      // Every Althius output goes through the adapter (notify, WhatsApp, e-mail, chat do bot, webhook) with the node id,
      // so it is mirrored as an agent step whose handoff the adapter completes itself.
      kind = "agent";
      fields.agentId = ALTHIUS_STEP_AGENT;
      fields.althiusNode = "output";
      break;
    case "voice":
    case "account_action":
      kind = "agent";
      fields.agentId = ALTHIUS_STEP_AGENT;
      if (!althius) fields.althiusNode = node.kind;
      break;
    case "media":
      // Agent step whose handoff the adapter completes with the caption and the media url (no model call).
      kind = "agent";
      fields.agentId = ALTHIUS_STEP_AGENT;
      fields.althiusNode = "media";
      break;
    default:
      kind = node.kind as WorkflowNodeKind; // note | shape | text
      fields.text = str(config.text);
  }

  return {
    id: node.id,
    kind,
    at: { x: node.x, y: node.y },
    ...(node.width && node.height ? { size: { width: node.width, height: node.height } } : {}),
    ...(node.locked ? { locked: true } : {}),
    fields,
    ...(schedule ? { schedule } : {}),
  };
}

function portType(port: AlthiusEdge["portType"]): WorkflowEdge["type"] {
  return port === "audio" ? "file" : port;
}

export function convertAlthiusGraph(
  graph: AlthiusGraph,
  options: { defaultBotId?: string | null } = {},
): GraphConversion {
  const nodes = graph.nodes.map((node) => mirrorNode(node, options.defaultBotId));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const kinds = new Map(nodes.map((node) => [node.id, node.kind]));
  const althiusById = new Map(graph.nodes.map((node) => [node.id, node]));

  // Approvals that have a "Rejeitado" edge connected route by the decision (engine exception); approvals with only an
  // "Aprovado" edge keep the OpenBot behaviour: approved continues, rejected stops the run.
  const approvalsWithRejected = new Set(
    graph.edges.filter((edge) => edge.branch === "rejected").map((edge) => edge.from),
  );

  const edges: WorkflowEdge[] = [];
  const droppedEdges: string[] = [];
  const seen = new Set<string>();
  for (const edge of graph.edges) {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    const fromAlthius = althiusById.get(edge.from);
    const toAlthius = althiusById.get(edge.to);
    if (
      !from ||
      !to ||
      !fromAlthius ||
      !toAlthius ||
      ANNOTATIONS.has(fromAlthius.kind) ||
      ANNOTATIONS.has(toAlthius.kind) ||
      from.id === to.id
    ) {
      droppedEdges.push(edge.id);
      continue;
    }
    const type = portType(edge.portType);
    let branch: WorkflowEdge["branch"];
    if (edge.branch === "yes" || edge.branch === "no") branch = edge.branch;
    else if (edge.branch === "approved" || edge.branch === "rejected") {
      if (approvalsWithRejected.has(edge.from)) branch = edge.branch === "approved" ? "yes" : "no";
    }
    const key = `${edge.from}\u0000${edge.to}\u0000${type}\u0000${branch ?? ""}`;
    if (seen.has(key)) {
      droppedEdges.push(edge.id);
      continue;
    }
    seen.add(key);
    edges.push({ id: edge.id, from: edge.from, to: edge.to, type, ...(branch ? { branch } : {}) });
  }

  const strokes = (graph.strokes ?? []).map((stroke) => ({
    id: stroke.id,
    brush: stroke.brush,
    color: stroke.color,
    width: stroke.width,
    points: stroke.points.map((point) => ({ x: point.x, y: point.y })),
  }));

  return { graph: { nodes, edges, strokes }, kinds, droppedEdges };
}

/** Reads back the Althius configuration stored on a mirrored engine node. */
export function althiusConfigOf(node: Pick<WorkflowNode, "fields">): Record<string, unknown> {
  const raw = node.fields.althiusConfig;
  if (typeof raw !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
