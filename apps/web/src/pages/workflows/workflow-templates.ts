import type { WorkflowGraph, WorkflowNode, WorkflowNodeKind } from "@althius/contracts";
import { isExecutableNodeKind, validateWorkflowGraph } from "@althius/core";

export type WorkflowTemplate = {
  id: string;
  name: string;
  description: string;
  graph: WorkflowGraph;
};

export function createWorkflowNode(
  kind: WorkflowNodeKind,
  x: number,
  y: number,
  defaultBotId?: string | null,
): WorkflowNode {
  const id = `${kind}-${Math.random().toString(36).slice(2, 8)}`;
  switch (kind) {
    case "trigger":
      return {
        id,
        kind,
        x,
        y,
        config: { triggerKind: "schedule", cron: "0 9 * * *", frequency: "daily", time: "09:00" },
      };
    case "agent":
      return {
        id,
        kind,
        x,
        y,
        config: { botId: defaultBotId ?? "", task: "" },
      };
    case "llm":
      return {
        id,
        kind,
        x,
        y,
        config: { prompt: "", effort: "medium" },
      };
    case "condition":
      return {
        id,
        kind,
        x,
        y,
        config: { mode: "llm", rule: "", operator: "contains", compareValue: "", effort: "medium" },
      };
    case "approval":
      return {
        id,
        kind,
        x,
        y,
        config: { question: "" },
      };
    case "voice":
      return {
        id,
        kind,
        x,
        y,
        config: { operation: "stt" },
      };
    case "account_action":
      return {
        id,
        kind,
        x,
        y,
        config: { action: "add_note", note: "{{input.text}}" },
      };
    case "output":
      return {
        id,
        kind,
        x,
        y,
        config: { target: "notify", title: "", message: "" },
      };
    case "media":
      return {
        id,
        kind,
        x,
        y,
        config: { caption: "", url: "" },
      };
    case "note":
      return {
        id,
        kind,
        x,
        y,
        width: 240,
        height: 200,
        config: { text: "", tone: "amber", bold: false, fontSize: 15 },
      };
    case "shape":
      return {
        id,
        kind,
        x,
        y,
        width: 140,
        height: 140,
        config: { shape: "diamond", text: "" },
      };
    case "text":
      return {
        id,
        kind,
        x,
        y,
        width: 220,
        config: { text: "" },
      };
  }
}

export function starterWorkflowTemplates(defaultBotId?: string | null): WorkflowTemplate[] {
  const botId = defaultBotId ?? "";
  return [
    {
      id: "signal-monitor",
      name: "Monitor de sinais → Bot → Alerta",
      description: "Monitora sinais comerciais, avalia aderência com o bot e dispara notificação.",
      graph: {
        version: 1,
        nodes: [
          {
            id: "trig-1",
            kind: "trigger",
            x: 60,
            y: 120,
            config: {
              triggerKind: "schedule",
              cron: "0 9 * * *",
              frequency: "daily",
              time: "09:00",
            },
          },
          {
            id: "agent-1",
            kind: "agent",
            x: 420,
            y: 260,
            config: {
              botId,
              task: "Verifique novos sinais das contas prioritárias e resuma apenas eventos reais confirmados com fonte.",
            },
          },
          {
            id: "cond-1",
            kind: "condition",
            x: 820,
            y: 120,
            config: {
              mode: "llm",
              rule: "Existe ao menos um sinal comercial recente e relevante para abordar hoje.",
              effort: "medium",
            },
          },
          {
            id: "out-1",
            kind: "output",
            x: 1200,
            y: 120,
            config: {
              target: "notify",
              title: "Sinal quente detectado",
              message: "{{agent-1.text}}",
            },
          },
        ],
        edges: [
          { id: "e-1", from: "trig-1", to: "agent-1", portType: "text" },
          { id: "e-2", from: "agent-1", to: "cond-1", portType: "text" },
          { id: "e-3", from: "cond-1", to: "out-1", portType: "text", branch: "yes", label: "Sim" },
        ],
      },
    },
    {
      id: "whatsapp-voice-ai",
      name: "IA de voz no WhatsApp",
      description: "Recebe áudio no WhatsApp, transcreve, consulta o bot e responde em áudio.",
      graph: {
        version: 1,
        nodes: [
          {
            id: "wa-in",
            kind: "trigger",
            x: 60,
            y: 180,
            config: { triggerKind: "whatsapp" },
          },
          {
            id: "has-audio",
            kind: "condition",
            x: 390,
            y: 180,
            config: { mode: "deterministic", operator: "has_audio" },
          },
          {
            id: "stt-1",
            kind: "voice",
            x: 720,
            y: 80,
            config: { operation: "stt" },
          },
          {
            id: "bot-1",
            kind: "agent",
            x: 1050,
            y: 180,
            config: {
              botId,
              task: "Responda de forma natural e objetiva à mensagem do cliente: {{stt-1.text}}{{wa-in.text}}",
            },
          },
          {
            id: "tts-1",
            kind: "voice",
            x: 1400,
            y: 180,
            config: { operation: "tts" },
          },
          {
            id: "wa-out",
            kind: "output",
            x: 1740,
            y: 180,
            config: { target: "whatsapp", mode: "audio", message: "{{bot-1.text}}" },
          },
        ],
        edges: [
          { id: "ve-1", from: "wa-in", to: "has-audio", portType: "audio" },
          {
            id: "ve-2",
            from: "has-audio",
            to: "stt-1",
            portType: "audio",
            branch: "yes",
            label: "Sim",
          },
          {
            id: "ve-3",
            from: "has-audio",
            to: "bot-1",
            portType: "text",
            branch: "no",
            label: "Não",
          },
          { id: "ve-4", from: "stt-1", to: "bot-1", portType: "text" },
          { id: "ve-5", from: "bot-1", to: "tts-1", portType: "text" },
          { id: "ve-6", from: "tts-1", to: "wa-out", portType: "audio" },
        ],
      },
    },
    {
      id: "signal-approval-outreach",
      name: "Sinal → Qualificação → Aprovação → WhatsApp",
      description: "Qualifica sinal da conta, pede aprovação humana e envia abordagem.",
      graph: {
        version: 1,
        nodes: [
          {
            id: "sig-trig",
            kind: "trigger",
            x: 60,
            y: 160,
            config: { triggerKind: "signal", signalTypeId: "vagas" },
          },
          {
            id: "bot-qual",
            kind: "agent",
            x: 410,
            y: 160,
            config: {
              botId,
              task: "Analise o sinal {{sig-trig.text}}, confirme fit com nosso ICP e escreva uma mensagem curta de abertura.",
            },
          },
          {
            id: "appr-1",
            kind: "approval",
            x: 780,
            y: 160,
            config: {
              question: "Aprovar envio desta mensagem para o decisor?\n\n{{bot-qual.text}}",
            },
          },
          {
            id: "out-wa",
            kind: "output",
            x: 1140,
            y: 160,
            config: { target: "whatsapp", message: "{{bot-qual.text}}" },
          },
        ],
        edges: [
          { id: "se-1", from: "sig-trig", to: "bot-qual", portType: "text" },
          { id: "se-2", from: "bot-qual", to: "appr-1", portType: "text" },
          {
            id: "se-3",
            from: "appr-1",
            to: "out-wa",
            portType: "text",
            branch: "approved",
            label: "Sim",
          },
        ],
      },
    },
  ];
}

/** Auto-arranges executable nodes into clean left-to-right topological columns while leaving annotations untouched. */
export function tidyWorkflowGraph(graph: WorkflowGraph): WorkflowGraph {
  const validation = validateWorkflowGraph(graph);
  const order = validation.ok
    ? validation.topologicalOrder
    : graph.nodes.filter((n) => isExecutableNodeKind(n.kind)).map((n) => n.id);

  const depth = new Map<string, number>();
  for (const id of order) {
    let maxParent = -1;
    for (const edge of graph.edges) {
      if (edge.to === id && depth.has(edge.from)) {
        maxParent = Math.max(maxParent, depth.get(edge.from) ?? 0);
      }
    }
    depth.set(id, maxParent + 1);
  }

  const columns = new Map<number, string[]>();
  for (const id of order) {
    const col = depth.get(id) ?? 0;
    const list = columns.get(col) ?? [];
    list.push(id);
    columns.set(col, list);
  }

  const nextPos = new Map<string, { x: number; y: number }>();
  for (const [col, ids] of columns.entries()) {
    ids.forEach((id, row) => {
      nextPos.set(id, { x: 80 + col * 360, y: 100 + row * 280 });
    });
  }

  return {
    ...graph,
    nodes: graph.nodes.map((node) => {
      if (node.locked || !nextPos.has(node.id)) return node;
      const pos = nextPos.get(node.id)!;
      return { ...node, x: pos.x, y: pos.y };
    }),
  };
}
