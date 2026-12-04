// Copiado do OpenBot (SHA 526becc):
// - packages/ui/src/features/workflows/workflow-board.tsx (edgePath)
// - packages/ui/src/features/workflows/WorkflowAddMenu.tsx (NEW_PORTS, dropKinds, ADD_GROUPS)
// - packages/contracts/src/ipc-workflows.ts (WorkflowEdge.branch)
// Adaptado aos tipos de nó do Althius (packages/contracts/src/automations.ts): prompt -> sem equivalente,
// entram voice, account_action, media; os nós Althius de sinal e cadência chegam no W2c.
import type {
  WorkflowEdge,
  WorkflowEdgeBranch,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeKind,
  WorkflowPortType,
} from "./automations.js";
import { ALTHIUS_NODE_WIDTH, althiusNodeOf } from "./workflow-althius-nodes.js";

export interface CanvasPoint {
  x: number;
  y: number;
}

export function edgePath(from: CanvasPoint, to: CanvasPoint): string {
  const bend = Math.max(48, Math.abs(to.x - from.x) / 2);
  return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`;
}

type Ports = { in: readonly WorkflowPortType[]; out: readonly WorkflowPortType[] };

/** Which ports a new node of each kind has (OpenBot NEW_PORTS). Annotations have none. */
export const NEW_PORTS: Partial<Record<WorkflowNodeKind, Ports>> = {
  trigger: { in: [], out: ["text"] },
  llm: { in: ["text", "image", "file"], out: ["text"] },
  agent: { in: ["text", "image", "file"], out: ["text"] },
  media: { in: ["text", "image"], out: ["image", "file"] },
  voice: { in: ["text", "audio"], out: ["text", "audio"] },
  condition: { in: ["text"], out: ["text"] },
  approval: { in: ["text"], out: ["text"] },
  account_action: { in: ["text"], out: ["text"] },
  output: { in: ["text", "image", "file"], out: [] },
};

export type CanvasAddGroup = "inputs" | "steps" | "flow" | "althius";

/** The add menu, grouped like OpenBot (Entradas / Etapas / Fluxo) plus a group for Althius steps. */
export const ADD_GROUPS: readonly { group: CanvasAddGroup; kinds: readonly WorkflowNodeKind[] }[] =
  [
    { group: "inputs", kinds: ["trigger"] },
    { group: "steps", kinds: ["llm", "agent", "media"] },
    { group: "flow", kinds: ["condition", "approval", "output"] },
    { group: "althius", kinds: ["account_action", "voice"] },
  ];

export type PortSide = "in" | "out";
export interface PortRef {
  node: string;
  side: PortSide;
  type: WorkflowPortType;
  branch?: WorkflowEdgeBranch;
}

const opposite = (side: PortSide): PortSide => (side === "out" ? "in" : "out");

export function nodePorts(kind: WorkflowNodeKind, side: PortSide): readonly WorkflowPortType[] {
  return NEW_PORTS[kind]?.[side] ?? [];
}

/** Kinds a wire dropped on empty canvas can add and connect to (OpenBot dropKinds). */
export function dropKinds(
  start: PortRef,
  allowed: readonly WorkflowNodeKind[],
): WorkflowNodeKind[] {
  return ADD_GROUPS.flatMap((group) => group.kinds).filter(
    (kind) => allowed.includes(kind) && nodePorts(kind, opposite(start.side)).includes(start.type),
  );
}

const samePort = (a: PortRef, b: PortRef) =>
  a.node === b.node &&
  a.side === b.side &&
  a.type === b.type &&
  (a.branch ?? null) === (b.branch ?? null);

/** Whether a wire from `from` may end on `to`: opposite sides, same type, different nodes, not already linked. */
export function canLink(
  graph: Pick<WorkflowGraph, "nodes" | "edges">,
  from: PortRef,
  to: PortRef,
): boolean {
  if (from.side === to.side || from.node === to.node) return false;
  if (from.type !== to.type) return false;
  const source = from.side === "out" ? from : to;
  const target = from.side === "in" ? from : to;
  const kindOf = (id: string) => graph.nodes.find((node) => node.id === id)?.kind;
  const sourceKind = kindOf(source.node);
  const targetKind = kindOf(target.node);
  if (!sourceKind || !targetKind) return false;
  if (!nodePorts(sourceKind, "out").includes(source.type)) return false;
  if (!nodePorts(targetKind, "in").includes(target.type)) return false;
  if (source.branch !== undefined) {
    if (sourceKind === "condition" && source.branch !== "yes" && source.branch !== "no")
      return false;
    if (sourceKind === "approval" && source.branch !== "approved" && source.branch !== "rejected")
      return false;
    if (sourceKind !== "condition" && sourceKind !== "approval") return false;
  }
  return !graph.edges.some(
    (edge) =>
      edge.from === source.node &&
      edge.to === target.node &&
      (edge.branch ?? null) === (source.branch ?? null),
  );
}

export function linkEdge(from: PortRef, to: PortRef): WorkflowEdge {
  const source = from.side === "out" ? from : to;
  const target = from.side === "in" ? from : to;
  const branch = source.branch;
  return {
    id:
      branch === undefined
        ? `${source.node}>${target.node}:text`
        : `${source.node}.${branch}>${target.node}:text`,
    from: source.node,
    to: target.node,
    portType: source.type,
    ...(branch === undefined ? {} : { branch }),
  };
}

export { samePort };

export function removeNode(graph: WorkflowGraph, id: string): WorkflowGraph {
  return {
    ...graph,
    nodes: graph.nodes.filter((node) => node.id !== id),
    edges: graph.edges.filter((edge) => edge.from !== id && edge.to !== id),
  };
}

export function nodeSize(
  node: Pick<WorkflowNode, "kind" | "width" | "height"> & Partial<Pick<WorkflowNode, "config">>,
): {
  width: number;
  height: number;
} {
  if (node.width && node.height) return { width: node.width, height: node.height };
  // Cartões compactos da cadência (W2c): nós do Althius (sinal, conta, passo e pergunta) têm 200px, igual ao CSS
  // `.wfc-node[data-althius]`, para o "ajustar à tela" usar a largura desenhada.
  if (node.config && althiusNodeOf({ kind: node.kind, config: node.config })) {
    return { width: node.width ?? ALTHIUS_NODE_WIDTH, height: node.height ?? 72 };
  }
  switch (node.kind) {
    case "agent":
    case "llm":
      return { width: node.width ?? 350, height: node.height ?? 180 };
    case "note":
      return { width: node.width ?? 240, height: node.height ?? 240 };
    case "text":
    case "shape":
      return { width: node.width ?? 240, height: node.height ?? 80 };
    default:
      return { width: node.width ?? 320, height: node.height ?? 150 };
  }
}
