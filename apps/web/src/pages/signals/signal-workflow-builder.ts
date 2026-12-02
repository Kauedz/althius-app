import type { WorkflowGraph } from "@althius/contracts";

/**
 * Builds a pre-wired visual automation graph starting from a buying signal (catalog or custom),
 * qualifying the account with a bot, pausing for human approval, and sending outreach.
 */
export function buildSignalAutomationGraph(options: {
  signalName: string;
  signalKind: string;
  customSignalId?: string | null;
  botId: string | null;
}): WorkflowGraph {
  return {
    version: 1,
    nodes: [
      {
        id: "trigger_1",
        kind: "trigger",
        label: options.signalName,
        x: 60,
        y: 120,
        config: {
          triggerKind: "signal",
          signalTypeId: options.signalKind,
          ...(options.customSignalId ? { customSignalId: options.customSignalId } : {}),
        },
      },
      {
        id: "agent_1",
        kind: "agent",
        label: "Qualificar conta",
        x: 420,
        y: 120,
        config: {
          botId: options.botId,
          task: `Analise o sinal "${options.signalName}" recebido em {{trigger_1.text}}, avalie aderência ao nosso ICP e sugira uma mensagem curta e personalizada para o decisor.`,
        },
      },
      {
        id: "approval_1",
        kind: "approval",
        label: "Aprovação humana",
        x: 780,
        y: 120,
        config: {
          question: `Revisar abordagem gerada para o sinal "${options.signalName}":\n\n{{agent_1.text}}`,
        },
      },
      {
        id: "output_1",
        kind: "output",
        label: "Enviar abordagem",
        x: 1140,
        y: 120,
        config: {
          target: "notify",
          message: "{{agent_1.text}}",
        },
      },
    ],
    edges: [
      { id: "e1", from: "trigger_1", to: "agent_1", portType: "text" },
      { id: "e2", from: "agent_1", to: "approval_1", portType: "text" },
      {
        id: "e3",
        from: "approval_1",
        to: "output_1",
        portType: "text",
        branch: "approved",
        label: "Aprovado",
      },
    ],
  };
}
