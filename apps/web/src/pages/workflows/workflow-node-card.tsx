import type {
  WorkflowEdgeBranch,
  WorkflowNode,
  WorkflowNodeKind,
  WorkflowPortType,
} from "@althius/contracts";
import { nextCronDateAcross } from "@althius/core";
import {
  Button,
  cn,
  Input,
  NativeSelect,
  NativeSelectOption,
  Spinner,
  Textarea,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import {
  AudioLines,
  Bell,
  Bot,
  Braces,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  GitBranch,
  Image as ImageIcon,
  Lock,
  LockOpen,
  Mic,
  Play,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { LiveNodeState } from "../../lib/workflows/use-workflows";

export type BotOption = {
  id: string;
  name: string;
  color?: string | null;
};

export type NodePortDescriptor = {
  portId: string;
  portType: WorkflowPortType;
  branch?: WorkflowEdgeBranch;
  label?: string;
};

export const NODE_CARD_WIDTH = 310;

export function getOutputPorts(node: WorkflowNode): NodePortDescriptor[] {
  if (node.kind === "condition") {
    return [
      { portId: "yes", portType: "text", branch: "yes", label: "Sim" },
      { portId: "no", portType: "text", branch: "no", label: "Não" },
    ];
  }
  if (node.kind === "approval") {
    return [
      { portId: "approved", portType: "text", branch: "approved", label: "Sim" },
      { portId: "rejected", portType: "text", branch: "rejected", label: "Não" },
    ];
  }
  if (node.kind === "voice") {
    const isTts = node.config.operation === "tts";
    return [{ portId: "out", portType: isTts ? "audio" : "text" }];
  }
  if (node.kind === "trigger" && node.config.triggerKind === "whatsapp") {
    return [{ portId: "out", portType: "audio" }];
  }
  if (
    node.kind === "output" ||
    node.kind === "note" ||
    node.kind === "shape" ||
    node.kind === "text"
  ) {
    return [];
  }
  return [{ portId: "out", portType: "text" }];
}

export function hasInputPort(kind: WorkflowNodeKind): boolean {
  return kind !== "trigger" && kind !== "note" && kind !== "shape" && kind !== "text";
}

function PortBadge({
  type,
  active,
  title,
  onClick,
}: {
  type: WorkflowPortType;
  active?: boolean;
  title: string;
  onClick: (event: React.MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={(event) => {
        event.stopPropagation();
        onClick(event);
      }}
      onPointerDown={(event) => event.stopPropagation()}
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-full border text-[11px] font-semibold shadow-xs transition-transform hover:scale-110",
        active
          ? "border-primary bg-primary text-primary-foreground ring-2 ring-ring"
          : "border-border bg-muted text-foreground hover:border-foreground/40",
      )}
    >
      {type === "audio" ? (
        <Mic className="size-3" aria-hidden="true" />
      ) : type === "image" ? (
        <ImageIcon className="size-3" aria-hidden="true" />
      ) : (
        "T"
      )}
    </button>
  );
}

function formatNextSchedule(cron: string, timezone: string, locale: string): string {
  try {
    const next = nextCronDateAcross([cron], new Date(), timezone || "America/Sao_Paulo");
    if (!next) return "—";
    return new Intl.DateTimeFormat(locale || "pt-BR", {
      timeZone: timezone || "America/Sao_Paulo",
      weekday: "short",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(next);
  } catch {
    return "—";
  }
}

function LiveStepTimer({ startedAtMs, durationMs }: { startedAtMs?: number; durationMs?: number }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAtMs || durationMs !== undefined) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(timer);
  }, [durationMs, startedAtMs]);

  const elapsedMs =
    durationMs !== undefined ? durationMs : startedAtMs ? Math.max(0, nowMs - startedAtMs) : null;
  if (elapsedMs === null) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
      <Clock className="size-3" aria-hidden="true" />
      {(elapsedMs / 1000).toFixed(1).replace(".", ",")} s
    </span>
  );
}

function strVal(config: Record<string, unknown>, key: string, fallback = ""): string {
  return typeof config[key] === "string" ? config[key] : fallback;
}

export function WorkflowNodeCard({
  node,
  selected,
  bots,
  timezone,
  liveState,
  connectingFrom,
  upstreamVariables,
  onSelect,
  onStartDrag,
  onPatchConfig,
  onDuplicate,
  onToggleLock,
  onDelete,
  onStartConnect,
  onCompleteConnect,
  onRunStep,
}: {
  node: WorkflowNode;
  selected: boolean;
  bots: BotOption[];
  timezone: string;
  liveState?: LiveNodeState;
  connectingFrom: { nodeId: string; branch?: WorkflowEdgeBranch } | null;
  upstreamVariables: string[];
  onSelect: () => void;
  onStartDrag: (event: React.PointerEvent) => void;
  onPatchConfig: (patch: Record<string, unknown>) => void;
  onDuplicate: () => void;
  onToggleLock: () => void;
  onDelete: () => void;
  onStartConnect: (port: NodePortDescriptor) => void;
  onCompleteConnect: () => void;
  onRunStep: () => void;
}) {
  const { t, i18n } = useLingui();
  const [showVars, setShowVars] = useState(false);

  const kindMeta: Record<WorkflowNodeKind, { label: string; Icon: typeof Zap }> = {
    trigger: { label: t`Trigger`, Icon: Zap },
    agent: { label: t`Agent`, Icon: Bot },
    llm: { label: t`Quick AI`, Icon: Sparkles },
    condition: { label: t`Condition`, Icon: GitBranch },
    approval: { label: t`Approval`, Icon: ShieldCheck },
    voice: { label: t`Voice`, Icon: AudioLines },
    account_action: { label: t`Account action`, Icon: Building2 },
    output: { label: t`Output`, Icon: Send },
    media: { label: t`Image`, Icon: ImageIcon },
    note: { label: t`Note`, Icon: Sparkles },
    shape: { label: t`Shape`, Icon: Sparkles },
    text: { label: t`Text`, Icon: Sparkles },
  };

  const { label: kindLabel, Icon: KindIcon } = kindMeta[node.kind];
  const outputPorts = getOutputPorts(node);
  const acceptsInput = hasInputPort(node.kind);
  const isRunning = liveState?.status === "running";
  const isCompleted = liveState?.status === "completed";
  const isFailed = liveState?.status === "failed";
  const isWaiting = liveState?.status === "waiting_approval";

  // Floating toolbar shared by selected nodes (Duplicate, Lock, Delete).
  const toolbar = selected ? (
    <div
      onPointerDown={(event) => event.stopPropagation()}
      className="absolute -top-11 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-border bg-popover px-1.5 py-1 shadow-md"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={t`Duplicate node`}
        onClick={onDuplicate}
      >
        <Copy className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={node.locked ? t`Unlock node` : t`Lock node`}
        onClick={onToggleLock}
      >
        {node.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={t`Delete node`}
        onClick={onDelete}
        className="text-muted-foreground hover:text-destructive"
      >
        <Trash2 className="size-3.5" />
      </Button>
    </div>
  ) : null;

  // Annotation: Sticky Note
  if (node.kind === "note") {
    const tone = strVal(node.config, "tone", "amber");
    const bold = Boolean(node.config.bold);
    const toneClass =
      tone === "mint"
        ? "bg-success/15 border-success/40"
        : tone === "slate"
          ? "bg-muted border-border"
          : "bg-warning/20 border-warning/45";
    return (
      <div
        data-testid={`workflow-node-${node.id}`}
        style={{ left: node.x, top: node.y, width: node.width ?? 240 }}
        onPointerDown={(event) => {
          onSelect();
          if (!node.locked) onStartDrag(event);
        }}
        className={cn(
          "absolute select-none rounded-2xl border p-3.5 shadow-sm transition-shadow",
          toneClass,
          selected && "ring-2 ring-ring",
        )}
      >
        {toolbar}
        <div
          onPointerDown={(event) => event.stopPropagation()}
          className="mb-2 flex items-center justify-between gap-1"
        >
          <div className="flex items-center gap-1">
            {(["amber", "mint", "slate"] as const).map((tKey) => (
              <button
                key={tKey}
                type="button"
                aria-label={tKey}
                onClick={() => onPatchConfig({ tone: tKey })}
                className={cn(
                  "size-3.5 rounded-full border",
                  tKey === "amber" && "border-warning bg-warning/60",
                  tKey === "mint" && "border-success bg-success/60",
                  tKey === "slate" && "border-border bg-muted-foreground/40",
                  tone === tKey && "ring-2 ring-foreground",
                )}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => onPatchConfig({ bold: !bold })}
            className={cn(
              "rounded px-1.5 py-0.5 text-xs font-semibold",
              bold
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            B
          </button>
        </div>
        <textarea
          value={strVal(node.config, "text")}
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => onPatchConfig({ text: event.target.value })}
          placeholder={t`Write a note`}
          rows={5}
          className={cn(
            "w-full resize-none bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none",
            bold && "font-semibold",
          )}
        />
      </div>
    );
  }

  // Annotation: Shape (diamond / rectangle)
  if (node.kind === "shape") {
    return (
      <div
        data-testid={`workflow-node-${node.id}`}
        style={{ left: node.x, top: node.y, width: 132, height: 132 }}
        onPointerDown={(event) => {
          onSelect();
          if (!node.locked) onStartDrag(event);
        }}
        className="absolute grid select-none place-items-center"
      >
        {toolbar}
        <div
          className={cn(
            "size-24 rotate-45 rounded-md border-2 border-border bg-card/80 shadow-xs",
            selected && "border-foreground ring-2 ring-ring",
          )}
        />
      </div>
    );
  }

  // Annotation: Free text
  if (node.kind === "text") {
    return (
      <div
        data-testid={`workflow-node-${node.id}`}
        style={{ left: node.x, top: node.y, width: 220 }}
        onPointerDown={(event) => {
          onSelect();
          if (!node.locked) onStartDrag(event);
        }}
        className={cn(
          "absolute select-none rounded-xl border border-transparent px-2 py-1",
          selected && "border-border bg-card/80 ring-2 ring-ring",
        )}
      >
        {toolbar}
        <input
          type="text"
          value={strVal(node.config, "text")}
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => onPatchConfig({ text: event.target.value })}
          placeholder={t`Section label`}
          className="w-full bg-transparent text-sm font-medium text-foreground placeholder:text-muted-foreground focus:outline-none"
        />
      </div>
    );
  }

  // Executable Step Card
  const triggerKind = strVal(node.config, "triggerKind", "schedule");
  const triggerTime = strVal(node.config, "time", "09:00");
  const triggerFreq = strVal(node.config, "frequency", "daily");
  const triggerCron = strVal(node.config, "cron", "0 9 * * *");

  const updateSchedule = (freq: string, time: string) => {
    const [hh = "09", mm = "00"] = time.split(":");
    const hour = Math.max(0, Math.min(23, Number(hh) || 9));
    const minute = Math.max(0, Math.min(59, Number(mm) || 0));
    const cron =
      freq === "weekdays"
        ? `${minute} ${hour} * * 1-5`
        : freq === "weekly"
          ? `${minute} ${hour} * * 1`
          : `${minute} ${hour} * * *`;
    onPatchConfig({ frequency: freq, time, cron });
  };

  return (
    <div
      data-testid={`workflow-node-${node.id}`}
      style={{ left: node.x, top: node.y, width: NODE_CARD_WIDTH }}
      onPointerDown={(event) => {
        onSelect();
        if (!node.locked) onStartDrag(event);
      }}
      className="absolute select-none"
    >
      {toolbar}

      {/* Floating caption header above the node card */}
      <div className="mb-1.5 flex items-center justify-between px-1">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <KindIcon className="size-3.5" aria-hidden="true" />
          <span>{node.label || kindLabel}</span>
          {node.locked ? <Lock className="size-3 opacity-60" aria-hidden="true" /> : null}
        </span>
        <div className="flex items-center gap-1.5">
          <LiveStepTimer startedAtMs={liveState?.startedAtMs} durationMs={liveState?.durationMs} />
          {isCompleted ? (
            <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
          ) : null}
        </div>
      </div>

      {/* Main Card Surface */}
      <div
        className={cn(
          "relative flex flex-col gap-2.5 rounded-2xl border bg-card p-3.5 shadow-sm transition-all",
          selected
            ? "border-foreground/50 ring-2 ring-ring"
            : "border-border hover:border-foreground/25",
          isRunning && "border-primary ring-2 ring-primary/30",
          isFailed && "border-destructive ring-2 ring-destructive/30",
          isWaiting && "border-warning ring-2 ring-warning/30",
        )}
      >
        {/* Left Input Port */}
        {acceptsInput ? (
          <div className="absolute top-1/2 -left-3.5 -translate-y-1/2">
            <PortBadge
              type={node.kind === "voice" && node.config.operation !== "tts" ? "audio" : "text"}
              active={Boolean(connectingFrom && connectingFrom.nodeId !== node.id)}
              title={t`Connect input`}
              onClick={() => onCompleteConnect()}
            />
          </div>
        ) : null}

        {/* Right Output Port(s) — single output centered; branched outputs aligned with rows */}
        {outputPorts.length === 1 ? (
          <div className="absolute top-1/2 -right-3.5 -translate-y-1/2">
            <PortBadge
              type={outputPorts[0]!.portType}
              active={connectingFrom?.nodeId === node.id}
              title={t`Connect output`}
              onClick={() => onStartConnect(outputPorts[0]!)}
            />
          </div>
        ) : null}

        {/* --- TRIGGER NODE BODY --- */}
        {node.kind === "trigger" ? (
          <>
            <NativeSelect
              aria-label={t`Trigger type`}
              value={triggerKind}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => onPatchConfig({ triggerKind: e.target.value })}
              className="w-full"
            >
              <NativeSelectOption value="schedule">{t`Schedule`}</NativeSelectOption>
              <NativeSelectOption value="signal">{t`Commercial signal`}</NativeSelectOption>
              <NativeSelectOption value="whatsapp">{t`WhatsApp message (text or voice)`}</NativeSelectOption>
              <NativeSelectOption value="email">{t`Email received`}</NativeSelectOption>
              <NativeSelectOption value="funnel_event">{t`Account / funnel event`}</NativeSelectOption>
              <NativeSelectOption value="webhook">{t`Webhook`}</NativeSelectOption>
              <NativeSelectOption value="manual">{t`Manual`}</NativeSelectOption>
            </NativeSelect>

            {triggerKind === "schedule" ? (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="flex flex-col gap-2 rounded-xl bg-muted/50 p-2.5 text-xs"
              >
                <div className="flex items-center gap-1.5">
                  <NativeSelect
                    aria-label={t`Frequency`}
                    value={triggerFreq}
                    onChange={(e) => updateSchedule(e.target.value, triggerTime)}
                    className="h-8 flex-1 text-xs"
                  >
                    <NativeSelectOption value="daily">{t`Daily`}</NativeSelectOption>
                    <NativeSelectOption value="weekdays">{t`Weekdays`}</NativeSelectOption>
                    <NativeSelectOption value="weekly">{t`Weekly`}</NativeSelectOption>
                  </NativeSelect>
                  <Input
                    type="time"
                    aria-label={t`Time`}
                    value={triggerTime}
                    onChange={(e) => updateSchedule(triggerFreq, e.target.value)}
                    className="h-8 w-24 text-xs tabular-nums"
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>{t`Next run`}</span>
                  <span className="font-medium text-foreground">
                    {formatNextSchedule(triggerCron, timezone, i18n.locale)}
                  </span>
                </div>
              </div>
            ) : triggerKind === "signal" ? (
              <NativeSelect
                aria-label={t`Signal type`}
                value={strVal(node.config, "signalTypeId", "vagas")}
                onPointerDown={(e) => e.stopPropagation()}
                onChange={(e) => onPatchConfig({ signalTypeId: e.target.value })}
                className="w-full text-xs"
              >
                <NativeSelectOption value="vagas">{t`Job openings`}</NativeSelectOption>
                <NativeSelectOption value="noticias">{t`Company news`}</NativeSelectOption>
                <NativeSelectOption value="licitacoes">{t`Public tenders (PNCP)`}</NativeSelectOption>
                <NativeSelectOption value="bndes">{t`BNDES financing`}</NativeSelectOption>
                <NativeSelectOption value="avaliacoes">{t`Reputation / Reclame Aqui`}</NativeSelectOption>
                <NativeSelectOption value="anuncios">{t`Active ads`}</NativeSelectOption>
                <NativeSelectOption value="custom">{t`Custom signal`}</NativeSelectOption>
              </NativeSelect>
            ) : triggerKind === "funnel_event" ? (
              <NativeSelect
                aria-label={t`Funnel event`}
                value={strVal(node.config, "eventType", "signal_added")}
                onPointerDown={(e) => e.stopPropagation()}
                onChange={(e) => onPatchConfig({ eventType: e.target.value })}
                className="w-full text-xs"
              >
                <NativeSelectOption value="signal_added">{t`New signal recorded`}</NativeSelectOption>
                <NativeSelectOption value="account_stage_changed">{t`Account stage changed`}</NativeSelectOption>
                <NativeSelectOption value="inbound_reply">{t`Prospect replied`}</NativeSelectOption>
                <NativeSelectOption value="sequence_no_reply">{t`Sequence no reply`}</NativeSelectOption>
                <NativeSelectOption value="meeting_booked">{t`Meeting booked`}</NativeSelectOption>
                <NativeSelectOption value="meeting_no_show">{t`Meeting no-show`}</NativeSelectOption>
              </NativeSelect>
            ) : null}

            <Button
              type="button"
              size="sm"
              disabled={isRunning}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onRunStep}
              className="w-full justify-center gap-1.5 rounded-xl"
            >
              {isRunning ? <Spinner className="size-3.5" /> : <Play className="size-3.5" />}
              <span>{isRunning ? t`Running` : t`Run now`}</span>
            </Button>
          </>
        ) : null}

        {/* --- AGENT NODE BODY --- */}
        {node.kind === "agent" ? (
          <>
            <div onPointerDown={(e) => e.stopPropagation()} className="relative">
              <Textarea
                value={strVal(node.config, "task")}
                onChange={(e) => onPatchConfig({ task: e.target.value })}
                placeholder={t`Tell the bot what to do in this step...`}
                rows={3}
                className="min-h-[76px] resize-none rounded-xl bg-muted/40 pr-8 text-xs leading-relaxed"
              />
              {upstreamVariables.length > 0 ? (
                <button
                  type="button"
                  title={t`Insert variable`}
                  aria-label={t`Insert variable`}
                  onClick={() => setShowVars((v) => !v)}
                  className="absolute right-2 bottom-2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Braces className="size-3.5" />
                </button>
              ) : null}
              {showVars && upstreamVariables.length > 0 ? (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {upstreamVariables.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        onPatchConfig({ task: `${strVal(node.config, "task")} {{${v}}}`.trim() });
                        setShowVars(false);
                      }}
                      className="rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground hover:border-foreground/40"
                    >
                      {`{{${v}}}`}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div onPointerDown={(e) => e.stopPropagation()} className="flex items-center gap-2">
              <NativeSelect
                aria-label={t`Assigned bot`}
                value={strVal(node.config, "botId")}
                onChange={(e) => onPatchConfig({ botId: e.target.value })}
                className="h-8 flex-1 text-xs"
              >
                <NativeSelectOption value="">{t`Select a bot`}</NativeSelectOption>
                {bots.map((b) => (
                  <NativeSelectOption key={b.id} value={b.id}>
                    {b.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>

            {liveState ? (
              <div className="rounded-xl bg-muted/50 px-2.5 py-2 text-xs">
                <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  {t`Result`}
                </div>
                {liveState.error ? (
                  <p className="text-destructive">{liveState.error}</p>
                ) : liveState.text ? (
                  <p className="line-clamp-4 whitespace-pre-wrap text-foreground">
                    {liveState.text}
                  </p>
                ) : (
                  <div className="space-y-1.5 py-1">
                    <div className="h-2 w-4/5 animate-pulse rounded bg-muted-foreground/20" />
                    <div className="h-2 w-3/5 animate-pulse rounded bg-muted-foreground/20" />
                  </div>
                )}
              </div>
            ) : null}

            <Button
              type="button"
              size="sm"
              disabled={isRunning}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onRunStep}
              className="w-full justify-center gap-1.5 rounded-xl"
            >
              {isRunning ? <Spinner className="size-3.5" /> : <Play className="size-3.5" />}
              <span>{isRunning ? t`Running` : t`Run step`}</span>
            </Button>
          </>
        ) : null}

        {/* --- QUICK LLM NODE BODY --- */}
        {node.kind === "llm" ? (
          <>
            <Textarea
              value={strVal(node.config, "prompt")}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => onPatchConfig({ prompt: e.target.value })}
              placeholder={t`Prompt to summarize, classify, or extract JSON...`}
              rows={3}
              className="min-h-[72px] resize-none rounded-xl bg-muted/40 text-xs"
            />
            {liveState?.text ? (
              <p className="line-clamp-3 rounded-xl bg-muted/50 px-2.5 py-2 text-xs text-foreground">
                {liveState.text}
              </p>
            ) : null}
            <Button
              type="button"
              size="sm"
              disabled={isRunning}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onRunStep}
              className="w-full justify-center gap-1.5 rounded-xl"
            >
              <Play className="size-3.5" />
              <span>{isRunning ? t`Running` : t`Run step`}</span>
            </Button>
          </>
        ) : null}

        {/* --- CONDITION NODE BODY --- */}
        {node.kind === "condition" ? (
          <>
            <div onPointerDown={(e) => e.stopPropagation()} className="flex flex-col gap-2">
              <NativeSelect
                aria-label={t`Condition mode`}
                value={strVal(node.config, "mode", "llm")}
                onChange={(e) => onPatchConfig({ mode: e.target.value })}
                className="h-8 w-full text-xs"
              >
                <NativeSelectOption value="llm">{t`AI rule (natural language)`}</NativeSelectOption>
                <NativeSelectOption value="deterministic">{t`Exact rule (zero cost)`}</NativeSelectOption>
              </NativeSelect>

              {strVal(node.config, "mode", "llm") === "deterministic" ? (
                <div className="flex gap-1.5">
                  <NativeSelect
                    aria-label={t`Operator`}
                    value={strVal(node.config, "operator", "contains")}
                    onChange={(e) => onPatchConfig({ operator: e.target.value })}
                    className="h-8 flex-1 text-xs"
                  >
                    <NativeSelectOption value="contains">{t`Contains`}</NativeSelectOption>
                    <NativeSelectOption value="equals">{t`Equals`}</NativeSelectOption>
                    <NativeSelectOption value="lt">{t`Less than`}</NativeSelectOption>
                    <NativeSelectOption value="gt">{t`Greater than`}</NativeSelectOption>
                    <NativeSelectOption value="has_audio">{t`Has voice audio`}</NativeSelectOption>
                    <NativeSelectOption value="is_not_empty">{t`Not empty`}</NativeSelectOption>
                  </NativeSelect>
                  {strVal(node.config, "operator", "contains") !== "has_audio" &&
                  strVal(node.config, "operator", "contains") !== "is_not_empty" ? (
                    <Input
                      value={String(node.config.compareValue ?? "")}
                      onChange={(e) => onPatchConfig({ compareValue: e.target.value })}
                      placeholder={t`Value`}
                      className="h-8 w-24 text-xs"
                    />
                  ) : null}
                </div>
              ) : (
                <Textarea
                  value={strVal(node.config, "rule")}
                  onChange={(e) => onPatchConfig({ rule: e.target.value })}
                  placeholder={t`Example: Price is below 100 or customer asked for a quote.`}
                  rows={2}
                  className="min-h-[54px] resize-none rounded-xl bg-muted/40 text-xs"
                />
              )}

              {/* Branch Rows with aligned right ports */}
              <div className="space-y-1.5">
                {outputPorts.map((port) => {
                  const taken = liveState?.branchTaken === port.branch;
                  return (
                    <div
                      key={port.portId}
                      className={cn(
                        "relative flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs font-medium",
                        taken
                          ? "border-success/50 bg-success/10 text-foreground"
                          : "border-border bg-muted/40 text-foreground",
                      )}
                    >
                      <span>{port.branch === "yes" ? t`Yes` : t`No`}</span>
                      <div className="absolute top-1/2 -right-5 -translate-y-1/2">
                        <PortBadge
                          type={port.portType}
                          active={
                            connectingFrom?.nodeId === node.id &&
                            connectingFrom?.branch === port.branch
                          }
                          title={
                            port.branch === "yes" ? t`Connect Yes branch` : t`Connect No branch`
                          }
                          onClick={() => onStartConnect(port)}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <Button
              type="button"
              size="sm"
              disabled={isRunning}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onRunStep}
              className="w-full justify-center gap-1.5 rounded-xl"
            >
              <Play className="size-3.5" />
              <span>{t`Run`}</span>
            </Button>
          </>
        ) : null}

        {/* --- APPROVAL NODE BODY --- */}
        {node.kind === "approval" ? (
          <div onPointerDown={(e) => e.stopPropagation()} className="flex flex-col gap-2">
            <Textarea
              value={strVal(node.config, "question")}
              onChange={(e) => onPatchConfig({ question: e.target.value })}
              placeholder={t`Question shown in Approvals before continuing...`}
              rows={2}
              className="min-h-[56px] resize-none rounded-xl bg-muted/40 text-xs"
            />
            <div className="space-y-1.5">
              {outputPorts.map((port) => (
                <div
                  key={port.portId}
                  className="relative flex items-center justify-between rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs font-medium"
                >
                  <span>{port.branch === "approved" ? t`Approved` : t`Rejected`}</span>
                  <div className="absolute top-1/2 -right-5 -translate-y-1/2">
                    <PortBadge
                      type="text"
                      active={
                        connectingFrom?.nodeId === node.id && connectingFrom?.branch === port.branch
                      }
                      title={t`Connect approval branch`}
                      onClick={() => onStartConnect(port)}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* --- VOICE (STT / TTS) NODE BODY --- */}
        {node.kind === "voice" ? (
          <div onPointerDown={(e) => e.stopPropagation()} className="flex flex-col gap-2">
            <NativeSelect
              aria-label={t`Voice operation`}
              value={strVal(node.config, "operation", "stt")}
              onChange={(e) => onPatchConfig({ operation: e.target.value })}
              className="w-full text-xs"
            >
              <NativeSelectOption value="stt">{t`Transcribe audio → text (STT)`}</NativeSelectOption>
              <NativeSelectOption value="tts">{t`Generate voice audio → WhatsApp (TTS)`}</NativeSelectOption>
            </NativeSelect>
            <Button
              type="button"
              size="sm"
              disabled={isRunning}
              onClick={onRunStep}
              className="w-full justify-center gap-1.5 rounded-xl"
            >
              <Play className="size-3.5" />
              <span>{t`Run`}</span>
            </Button>
          </div>
        ) : null}

        {/* --- ACCOUNT ACTION NODE BODY --- */}
        {node.kind === "account_action" ? (
          <div onPointerDown={(e) => e.stopPropagation()} className="flex flex-col gap-2">
            <NativeSelect
              aria-label={t`Account action`}
              value={strVal(node.config, "action", "add_note")}
              onChange={(e) => onPatchConfig({ action: e.target.value })}
              className="w-full text-xs"
            >
              <NativeSelectOption value="add_note">{t`Add note to account`}</NativeSelectOption>
              <NativeSelectOption value="add_signal">{t`Record signal on account`}</NativeSelectOption>
              <NativeSelectOption value="move_stage">{t`Move account stage`}</NativeSelectOption>
              <NativeSelectOption value="start_sequence">{t`Start sequence`}</NativeSelectOption>
            </NativeSelect>
            <Input
              value={strVal(node.config, "note")}
              onChange={(e) => onPatchConfig({ note: e.target.value })}
              placeholder="{{input.text}}"
              className="h-8 text-xs"
            />
          </div>
        ) : null}

        {/* --- OUTPUT NODE BODY --- */}
        {node.kind === "output" ? (
          <div onPointerDown={(e) => e.stopPropagation()} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <Bell className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <NativeSelect
                aria-label={t`Output target`}
                value={strVal(node.config, "target", "notify")}
                onChange={(e) => onPatchConfig({ target: e.target.value })}
                className="h-8 flex-1 text-xs"
              >
                <NativeSelectOption value="notify">{t`Notification`}</NativeSelectOption>
                <NativeSelectOption value="whatsapp">{t`WhatsApp (text or voice)`}</NativeSelectOption>
                <NativeSelectOption value="email">{t`Email`}</NativeSelectOption>
                <NativeSelectOption value="bot_chat">{t`Bot chat`}</NativeSelectOption>
                <NativeSelectOption value="webhook_http">{t`HTTP Webhook`}</NativeSelectOption>
              </NativeSelect>
            </div>
            {strVal(node.config, "target", "notify") === "webhook_http" ? (
              <Input
                value={strVal(node.config, "url")}
                onChange={(e) => onPatchConfig({ url: e.target.value })}
                placeholder="https://..."
                className="h-8 text-xs"
              />
            ) : (
              <Input
                value={strVal(node.config, "title")}
                onChange={(e) => onPatchConfig({ title: e.target.value })}
                placeholder={t`Title`}
                className="h-8 text-xs"
              />
            )}
            <Input
              value={strVal(node.config, "message")}
              onChange={(e) => onPatchConfig({ message: e.target.value })}
              placeholder={t`Empty: forwards upstream output`}
              className="h-8 text-xs"
            />
            <Button
              type="button"
              size="sm"
              disabled={isRunning}
              onClick={onRunStep}
              className="w-full justify-center gap-1.5 rounded-xl"
            >
              <Play className="size-3.5" />
              <span>{t`Run`}</span>
            </Button>
          </div>
        ) : null}

        {/* --- MEDIA NODE BODY --- */}
        {node.kind === "media" ? (
          <div onPointerDown={(e) => e.stopPropagation()} className="flex flex-col gap-2">
            <div className="grid h-28 place-items-center rounded-xl border border-dashed border-border bg-muted/30 text-muted-foreground">
              <ImageIcon className="size-6 opacity-60" aria-hidden="true" />
            </div>
            <Input
              value={strVal(node.config, "caption")}
              onChange={(e) => onPatchConfig({ caption: e.target.value })}
              placeholder={t`Image caption or prompt`}
              className="h-8 text-xs"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
