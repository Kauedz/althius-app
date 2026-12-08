// Copiado do OpenBot (SHA 526becc), traduzido de SolidJS para React:
// - packages/ui/src/features/workflows/workflow-node-parts.tsx (Port, PortIcon)
// - packages/ui/src/features/workflows/WorkflowNoteNode.tsx (nota adesiva)
// - os cartões de passo (trigger, agent, llm, condition, approval, output) resumidos num cartão só: ícone, nome,
//   e o campo principal de cada tipo. Os editores completos de cada nó entram nas próximas fatias.
import type {
  AutomationStepStatus,
  PortRef,
  PortSide,
  WorkflowEdgeBranch,
  WorkflowNode,
  WorkflowNodeKind,
  WorkflowTriggerKind,
} from "@althius/contracts";
import {
  althiusNodeOf,
  nodePorts,
  WORKFLOW_EDGE_BRANCHES,
  WORKFLOW_OUTPUT_TARGETS,
  WORKFLOW_TRIGGER_KINDS,
} from "@althius/contracts";
import { Button, NativeSelect, NativeSelectOption, Textarea } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import {
  AlignLeft,
  Bot,
  Building2,
  CircleDot,
  Send,
  Shapes,
  Sparkles,
  Split,
  StickyNote,
  Trash2,
  UserCheck,
  Volume2,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  AlthiusNodeBody,
  AlthiusNodeIcon,
  AlthiusNodeSummary,
  useAlthiusNodeLabels,
} from "./workflow-althius-node";

export function useKindLabels(): Record<WorkflowNodeKind, string> {
  const { t } = useLingui();
  return {
    trigger: t`Trigger`,
    agent: t`Agent`,
    llm: t`AI step`,
    condition: t`Condition`,
    approval: t`Approval`,
    voice: t`Voice`,
    account_action: t`Account action`,
    output: t`Output`,
    media: t`Media`,
    note: t`Sticky note`,
    shape: t`Shape`,
    text: t`Text`,
  };
}

export function KindIcon({ kind, className }: { kind: WorkflowNodeKind; className?: string }) {
  const props = { className: className ?? "size-4", "aria-hidden": true } as const;
  switch (kind) {
    case "trigger":
      return <Zap {...props} />;
    case "agent":
      return <Bot {...props} />;
    case "llm":
      return <Sparkles {...props} />;
    case "condition":
      return <Split {...props} />;
    case "approval":
      return <UserCheck {...props} />;
    case "output":
      return <Send {...props} />;
    case "account_action":
      return <Building2 {...props} />;
    case "voice":
      return <Volume2 {...props} />;
    case "note":
      return <StickyNote {...props} />;
    case "shape":
      return <Shapes {...props} />;
    default:
      return <AlignLeft {...props} />;
  }
}

/** Port (OpenBot Port): a round button on the side of a node; drag or click to start a wire. */
function Port({
  port,
  label,
  connecting,
  armed,
  target,
  onPointerDown,
  onClick,
}: {
  port: PortRef;
  label: string;
  connecting: boolean;
  armed: boolean;
  target: boolean;
  onPointerDown: (port: PortRef, event: React.PointerEvent) => void;
  onClick: (port: PortRef) => void;
}) {
  const { t } = useLingui();
  return (
    <span className="wfc-port-slot" data-side={port.side}>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="wfc-port"
        data-wfc-port-side={port.side}
        data-wfc-port-node={port.node}
        data-wfc-port-type={port.type}
        data-wfc-port-branch={port.branch}
        data-armed={armed ? "" : undefined}
        data-target={target ? "" : undefined}
        aria-label={port.side === "in" ? t`Input: ${label}` : t`Output: ${label}`}
        aria-pressed={connecting ? (armed ? "true" : "false") : undefined}
        onPointerDown={(event) => onPointerDown(port, event)}
        onClick={() => onClick(port)}
      >
        <CircleDot className="size-3.5" aria-hidden="true" />
      </Button>
    </span>
  );
}

function text(config: Record<string, unknown>, key: string): string {
  const value = config[key];
  return typeof value === "string" ? value : "";
}

const MAIN_FIELD: Partial<Record<WorkflowNodeKind, string>> = {
  agent: "task",
  llm: "prompt",
  condition: "rule",
  approval: "question",
  output: "message",
  note: "text",
  text: "text",
  voice: "text",
};

export function WorkflowCanvasNode({
  node,
  selected,
  connecting,
  portState,
  onPortPointerDown,
  onPortClick,
  onConfig,
  onDelete,
  runStatus,
}: {
  node: WorkflowNode;
  runStatus?: AutomationStepStatus;
  selected: boolean;
  connecting: PortRef | null;
  portState: (port: PortRef) => "armed" | "target" | "none";
  onPortPointerDown: (port: PortRef, event: React.PointerEvent) => void;
  onPortClick: (port: PortRef) => void;
  onConfig: (patch: Record<string, unknown>) => void;
  onDelete: () => void;
}) {
  const { t } = useLingui();
  const labels = useKindLabels();
  const althiusLabels = useAlthiusNodeLabels();
  const runStatusLabels: Record<AutomationStepStatus, string> = {
    pending: t`Na fila`,
    running: t`Rodando`,
    completed: t`Concluído`,
    failed: t`Falhou`,
    skipped: t`Pulado`,
    waiting_approval: t`Aguardando aprovação`,
  };
  const althius = althiusNodeOf(node);
  const config = node.config ?? {};
  const triggerLabels: Record<WorkflowTriggerKind, string> = {
    manual: t`Manual`,
    schedule: t`Schedule`,
    signal: t`Signal`,
    whatsapp: "WhatsApp",
    email: t`Email`,
    funnel_event: t`Funnel event`,
    webhook: "Webhook",
  };
  const outputLabels: Record<(typeof WORKFLOW_OUTPUT_TARGETS)[number], string> = {
    whatsapp: "WhatsApp",
    email: t`Email`,
    notify: t`Notification`,
    bot_chat: t`Bot chat`,
    webhook_http: "Webhook",
  };
  const branchLabels: Record<WorkflowEdgeBranch, string> = {
    yes: t`Yes`,
    no: t`No`,
    approved: t`Approved`,
    rejected: t`Rejected`,
  };
  const placeholders: Partial<Record<WorkflowNodeKind, string>> = {
    agent: t`What should the bot do?`,
    llm: t`Write the prompt`,
    condition: t`When is this true? Example: the price is below 100`,
    approval: t`Question to approve`,
    output: t`Message to send (empty: what came before)`,
    note: t`Write a note`,
    text: t`Text`,
    voice: t`Text to speak`,
  };

  const ports = (side: PortSide): ReactNode => {
    const types = nodePorts(node.kind, side);
    if (types.length === 0) return null;
    const branches: (WorkflowEdgeBranch | undefined)[] =
      side === "out" && node.kind === "condition"
        ? ["yes", "no"]
        : side === "out" && node.kind === "approval"
          ? ["approved", "rejected"]
          : [undefined];
    return (
      <div className="wfc-ports" data-side={side}>
        {branches.map((branch) => {
          const port: PortRef = {
            node: node.id,
            side,
            type: types[0] ?? "text",
            ...(branch ? { branch } : {}),
          };
          const state = portState(port);
          return (
            <Port
              key={`${side}-${branch ?? ""}`}
              port={port}
              label={branch ? branchLabels[branch] : side === "in" ? t`Input` : t`Output`}
              connecting={connecting !== null}
              armed={state === "armed"}
              target={state === "target"}
              onPointerDown={onPortPointerDown}
              onClick={onPortClick}
            />
          );
        })}
      </div>
    );
  };

  const field = MAIN_FIELD[node.kind];
  const branches: readonly WorkflowEdgeBranch[] =
    node.kind === "condition"
      ? WORKFLOW_EDGE_BRANCHES.filter((branch) => branch === "yes" || branch === "no")
      : node.kind === "approval"
        ? WORKFLOW_EDGE_BRANCHES.filter((branch) => branch === "approved" || branch === "rejected")
        : [];

  return (
    <div
      className="wfc-node"
      data-node-id={node.id}
      data-kind={node.kind}
      data-althius={althius ?? undefined}
      data-selected={selected ? "" : undefined}
      data-run-status={runStatus}
      style={{ left: node.x, top: node.y }}
    >
      {ports("in")}
      <div className="wfc-card">
        {runStatus ? (
          <span
            className="wfc-run-badge"
            data-run-status={runStatus}
            data-testid="workflow-node-run-status"
          >
            {runStatusLabels[runStatus]}
          </span>
        ) : null}
        <div className="flex items-center gap-2 px-1">
          {althius ? (
            <AlthiusNodeIcon kind={althius} className="size-4 text-muted-foreground" />
          ) : (
            <KindIcon kind={node.kind} className="size-4 text-muted-foreground" />
          )}
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
            {node.label || (althius ? althiusLabels[althius] : labels[node.kind])}
          </span>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t`Delete node`}
            className={selected ? "" : "opacity-0 group-hover:opacity-100"}
            onClick={onDelete}
            data-wfc-no-drag
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
        {node.kind === "trigger" ? (
          <NativeSelect
            aria-label={t`How it starts`}
            data-wfc-no-drag
            value={text(config, "triggerKind") || "manual"}
            onChange={(event) => onConfig({ triggerKind: event.target.value })}
          >
            {WORKFLOW_TRIGGER_KINDS.map((kind) => (
              <NativeSelectOption key={kind} value={kind}>
                {triggerLabels[kind]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
        {node.kind === "output" ? (
          <NativeSelect
            aria-label={t`Where it goes`}
            data-wfc-no-drag
            value={text(config, "target") || "notify"}
            onChange={(event) => onConfig({ target: event.target.value })}
          >
            {WORKFLOW_OUTPUT_TARGETS.map((target) => (
              <NativeSelectOption key={target} value={target}>
                {outputLabels[target]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
        {althius && selected ? (
          <AlthiusNodeBody kind={althius} config={config} onConfig={onConfig} />
        ) : null}
        {althius && !selected ? <AlthiusNodeSummary kind={althius} config={config} /> : null}
        {!althius && field ? (
          <Textarea
            data-wfc-no-drag
            aria-label={labels[node.kind]}
            placeholder={placeholders[node.kind]}
            className="min-h-16 resize-none border-0 bg-foreground/[0.04] text-[13px] shadow-none"
            value={text(config, field)}
            onChange={(event) => onConfig({ [field]: event.target.value })}
          />
        ) : null}
        {!althius && branches.length > 0 ? (
          <div className="grid gap-1">
            {branches.map((branch) => (
              <div
                key={branch}
                className="flex items-center justify-between rounded-md bg-foreground/[0.04] px-2 py-1 text-[12px] text-muted-foreground"
              >
                <span>{branchLabels[branch]}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {ports("out")}
    </div>
  );
}
