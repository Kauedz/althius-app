import type {
  AccountStage,
  FunnelActionKind,
  FunnelEventType,
  FunnelPlaybookId,
  FunnelPlaybookTemplate,
  FunnelSpaceConfig,
  FunnelTriggerConfig,
  FunnelTriggerRun,
  FunnelTriggerRunStatus,
  ProspectPlaybookMode,
  ProspectReplyDraft,
  ProspectReplyMode,
  SpaceRoutineSummary,
} from "@althius/contracts";
import {
  DEFAULT_FUNNEL_SPACE_CONFIG,
  FUNNEL_EVENT_TYPES,
  FUNNEL_NO_REPLY_DEFAULT_DAYS,
  FUNNEL_PLAYBOOK_TEMPLATES,
  FUNNEL_RESERVED_EVENT_TYPES,
  PROSPECT_DRAFTABLE_EVENTS,
} from "@althius/contracts";
import {
  Badge,
  BotAvatar,
  BrandPulse,
  Button,
  Dialog,
  DialogContent,
  NativeSelect,
  NativeSelectOption,
  Spinner,
  Switch,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  AlertTriangle,
  ArrowUpRight,
  OctagonAlert,
  Pencil,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { rpc } from "../../lib/rpc";
import { errorText } from "../../lib/user-error";
import { ChannelMark } from "../sequences/channel-mark";

const SELECTABLE_STAGES: readonly AccountStage[] = [
  "discovery",
  "fit",
  "hot",
  "reaching_out",
  "replied",
  "meeting",
  "no_show",
];

const RESERVED_SET = new Set<FunnelEventType>(FUNNEL_RESERVED_EVENT_TYPES);

interface BotOption {
  id: string;
  name: string;
  color: string;
}

interface EditorState {
  mode: "create" | "edit";
  routineId: string | null;
  botId: string;
  name: string;
  prompt: string;
  active: boolean;
  playbookId: FunnelPlaybookId;
  event: FunnelEventType;
  action: FunnelActionKind;
  replyMode: ProspectPlaybookMode;
  stages: AccountStage[];
  segmentsText: string;
  silenceDays: number;
  requireNoLiveSequence: boolean;
  allowInCrm: boolean;
}

function formatRunTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return iso;
  }
}

function parseSegments(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function effectiveTriggerMode(
  spaceConfig: FunnelSpaceConfig,
  replyMode: ProspectPlaybookMode | undefined,
): ProspectReplyMode {
  if (!spaceConfig.enabled || spaceConfig.prospectReplyMode === "off") return "off";
  const ceiling: ProspectReplyMode =
    spaceConfig.prospectReplyMode === "autopilot" &&
    spaceConfig.autopilotSendEnabled &&
    !spaceConfig.autopilotKillSwitch
      ? "autopilot"
      : "suggest";
  if (replyMode === "off") return "off";
  if (replyMode === "suggest") return "suggest";
  return ceiling;
}

export interface FunnelTriggersPanelProps {
  routines: SpaceRoutineSummary[];
  initialEditRoutineId?: string | null;
  onClearInitialEdit?: () => void;
  onRoutinesChanged: () => Promise<void>;
}

export function FunnelTriggersPanel({
  routines,
  initialEditRoutineId,
  onClearInitialEdit,
  onRoutinesChanged,
}: FunnelTriggersPanelProps) {
  const { t } = useLingui();
  const loadErrorTextRef = useRef("");
  loadErrorTextRef.current = t`Could not load funnel triggers`;

  const [config, setConfig] = useState<FunnelSpaceConfig>(DEFAULT_FUNNEL_SPACE_CONFIG);
  const [runs, setRuns] = useState<FunnelTriggerRun[]>([]);
  const [autopilotLog, setAutopilotLog] = useState<ProspectReplyDraft[]>([]);
  const [bots, setBots] = useState<BotOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [confirmAutopilotOpen, setConfirmAutopilotOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [savingEditor, setSavingEditor] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  const funnelRoutines = useMemo(
    () => routines.filter((routine) => Boolean(routine.funnelTrigger)),
    [routines],
  );

  const allBots = useMemo(() => {
    const map = new Map<string, BotOption>();
    for (const bot of bots) map.set(bot.id, bot);
    for (const routine of routines) {
      if (!map.has(routine.botId)) {
        map.set(routine.botId, {
          id: routine.botId,
          name: routine.botName,
          color: routine.botColor,
        });
      }
    }
    return [...map.values()];
  }, [bots, routines]);

  const loadPanel = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [spaceConfig, recentRuns, spaceBots, autoSent] = await Promise.all([
        rpc.funnelTriggers.config(),
        rpc.funnelTriggers.runs({ limit: 30 }),
        typeof rpc.bots?.list === "function"
          ? rpc.bots.list().catch(() => [])
          : Promise.resolve([]),
        typeof rpc.approvals?.prospectDrafts?.list === "function"
          ? rpc.approvals.prospectDrafts
              .list({ mode: "autopilot", status: "sent", limit: 20 })
              .catch(() => [])
          : Promise.resolve([]),
      ]);
      setConfig({
        ...DEFAULT_FUNNEL_SPACE_CONFIG,
        ...spaceConfig,
        prospectReplyEvents: spaceConfig.prospectReplyEvents ?? [
          ...DEFAULT_FUNNEL_SPACE_CONFIG.prospectReplyEvents,
        ],
      });
      setRuns(recentRuns);
      setAutopilotLog(autoSent);
      setBots(
        spaceBots.map((bot) => ({
          id: bot.id,
          name: bot.name,
          color: bot.color,
        })),
      );
    } catch (cause) {
      setError(errorText(cause, loadErrorTextRef.current));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPanel();
  }, [loadPanel]);

  const eventLabel = useCallback(
    (event: FunnelEventType): string => {
      switch (event) {
        case "account_stage_changed":
          return t`Stage changed`;
        case "signal_added":
          return t`Signal added`;
        case "sequence_no_reply":
          return t`Sequence without reply`;
        case "inbound_reply":
          return t`Reply received`;
        case "meeting_logged":
          return t`Meeting logged`;
        case "meeting_booked":
          return t`Meeting booked`;
        case "meeting_cancelled":
          return t`Meeting cancelled`;
        case "meeting_no_show":
          return t`Meeting no-show`;
        case "form_submitted":
          return t`Form submitted`;
      }
    },
    [t],
  );

  const actionLabel = useCallback(
    (action: FunnelActionKind): string => {
      switch (action) {
        case "propose_sequence":
          return t`Propose sequence`;
        case "draft_message":
          return t`Draft message for approval`;
        case "internal_note":
          return t`Internal reminder`;
      }
    },
    [t],
  );

  const modeLabel = useCallback(
    (mode: ProspectReplyMode): string => {
      switch (mode) {
        case "off":
          return t`Off`;
        case "suggest":
          return t`Suggest`;
        case "autopilot":
          return t`Autopilot`;
      }
    },
    [t],
  );

  const stageLabel = useCallback(
    (stage: AccountStage): string => {
      switch (stage) {
        case "discovery":
          return t`Discovery`;
        case "fit":
          return t`Fit`;
        case "hot":
          return t`Hot`;
        case "reaching_out":
          return t`Reaching out`;
        case "replied":
          return t`Replied`;
        case "meeting":
          return t`Meeting`;
        case "no_show":
          return t`NoShow`;
        case "in_crm":
          return t`Handed off`;
        case "discarded":
          return t`Discarded`;
      }
    },
    [t],
  );

  const templateCopy = useCallback(
    (tpl: FunnelPlaybookTemplate): { title: string; summary: string; prompt: string } => {
      switch (tpl.id) {
        case "propose_sequence_on_stage":
          return {
            title: t`Propose sequence on Outreach`,
            summary: t`Drafts a cadence when an account enters Reaching out without an active sequence.`,
            prompt: t`When an account enters Reaching out without an active sequence, propose a short personalized cadence using its contacts and signals. Always submit for human approval before sending.`,
          };
        case "signal_touch_draft":
          return {
            title: t`Touch draft on new signal`,
            summary: t`Prepares a short message citing the new signal on Fit, Hot, or Outreach accounts.`,
            prompt: t`When a new signal lands on a Fit, Hot, or Reaching out account, draft a short message citing the signal and save it for human approval.`,
          };
        case "sequence_no_reply_nudge":
          return {
            title: t`No-reply follow-up nudge`,
            summary: t`After silent days with no inbound reply, drafts a brief nudge or suggests pausing.`,
            prompt: t`When a sent sequence step goes unanswered for the configured days with no inbound reply, draft a short follow-up nudge for human approval or suggest pausing.`,
          };
        case "inbound_reply_draft":
          return {
            title: t`Draft response on inbound reply`,
            summary: t`Suggests moving to Replied and prepares a reply draft for review.`,
            prompt: t`When an inbound reply arrives from an account, suggest updating its stage to Replied and prepare a concise response draft for human approval.`,
          };
        case "meeting_followup_note":
          return {
            title: t`Internal meeting reminder`,
            summary: t`Suggests Meeting stage and posts an internal note in chat, with no cold email.`,
            prompt: t`When a meeting is logged or booked, suggest moving the account to Meeting and post a short internal reminder in chat. Never send cold outbound messages.`,
          };
        case "form_submitted_first_touch":
          return {
            title: t`First touch on form submission`,
            summary: t`Drafts a first touch for approval and suggests advancing the account stage.`,
            prompt: t`When a form submission is recorded for an account, prepare a first-touch draft for human approval and suggest moving the account to Hot or Reaching out.`,
          };
        default:
          return {
            title: tpl.defaultName,
            summary: tpl.defaultPrompt,
            prompt: tpl.defaultPrompt,
          };
      }
    },
    [t],
  );

  const runStatusBadge = useCallback(
    (status: FunnelTriggerRunStatus): { label: string; className: string } => {
      switch (status) {
        case "awaiting_approval":
          return {
            label: t`Awaiting approval`,
            className: "border-warning/40 bg-warning/10 text-warning",
          };
        case "succeeded":
          return {
            label: t`Succeeded`,
            className: "border-success/40 bg-success/10 text-success",
          };
        case "ignored_filter":
          return {
            label: t`Filtered out`,
            className: "border-border bg-muted text-muted-foreground",
          };
        case "ignored_duplicate":
          return {
            label: t`Already drafted`,
            className: "border-border bg-muted text-muted-foreground",
          };
        case "failed":
          return {
            label: t`Failed`,
            className: "border-destructive/40 bg-destructive/10 text-destructive",
          };
      }
    },
    [t],
  );

  const openEditRoutine = useCallback((routine: SpaceRoutineSummary) => {
    const cfg = routine.funnelTrigger;
    if (!cfg) return;
    setEditorError(null);
    setEditor({
      mode: "edit",
      routineId: routine.id,
      botId: routine.botId,
      name: routine.name,
      prompt: routine.prompt,
      active: routine.active,
      playbookId: cfg.playbookId,
      event: cfg.event,
      action: cfg.action,
      replyMode: cfg.replyMode ?? "inherit",
      stages: [...(cfg.filters.stages ?? [])],
      segmentsText: (cfg.filters.segments ?? []).join(", "),
      silenceDays: cfg.filters.silenceDays ?? FUNNEL_NO_REPLY_DEFAULT_DAYS,
      requireNoLiveSequence: Boolean(cfg.filters.requireNoLiveSequence),
      allowInCrm: Boolean(cfg.filters.allowInCrm),
    });
  }, []);

  useEffect(() => {
    if (!initialEditRoutineId) return;
    const target = funnelRoutines.find((item) => item.id === initialEditRoutineId);
    if (target) {
      openEditRoutine(target);
      onClearInitialEdit?.();
    }
  }, [funnelRoutines, initialEditRoutineId, onClearInitialEdit, openEditRoutine]);

  function openCreateFromTemplate(template?: FunnelPlaybookTemplate) {
    const defaultBotId = allBots[0]?.id ?? "";
    setEditorError(null);
    if (template) {
      const copy = templateCopy(template);
      setEditor({
        mode: "create",
        routineId: null,
        botId: defaultBotId,
        name: copy.title,
        prompt: copy.prompt,
        active: true,
        playbookId: template.id,
        event: template.event,
        action: template.action,
        replyMode: "inherit",
        stages: [...(template.defaultFilters.stages ?? [])],
        segmentsText: (template.defaultFilters.segments ?? []).join(", "),
        silenceDays: template.defaultFilters.silenceDays ?? FUNNEL_NO_REPLY_DEFAULT_DAYS,
        requireNoLiveSequence: Boolean(template.defaultFilters.requireNoLiveSequence),
        allowInCrm: Boolean(template.defaultFilters.allowInCrm),
      });
      return;
    }
    setEditor({
      mode: "create",
      routineId: null,
      botId: defaultBotId,
      name: t`Custom funnel trigger`,
      prompt: t`Prepare the recommended next step in draft form for human approval before sending.`,
      active: true,
      playbookId: "custom",
      event: "account_stage_changed",
      action: "draft_message",
      replyMode: "inherit",
      stages: ["reaching_out"],
      segmentsText: "",
      silenceDays: FUNNEL_NO_REPLY_DEFAULT_DAYS,
      requireNoLiveSequence: false,
      allowInCrm: false,
    });
  }

  async function patchSpaceConfig(patch: Parameters<typeof rpc.funnelTriggers.updateConfig>[0]) {
    if (savingConfig) return;
    setSavingConfig(true);
    setError(null);
    try {
      const updated = await rpc.funnelTriggers.updateConfig(patch);
      setConfig({
        ...DEFAULT_FUNNEL_SPACE_CONFIG,
        ...updated,
        prospectReplyEvents: updated.prospectReplyEvents ?? [
          ...DEFAULT_FUNNEL_SPACE_CONFIG.prospectReplyEvents,
        ],
      });
    } catch (cause) {
      setError(errorText(cause, t`Could not update funnel triggers setting`));
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleKillAutopilot() {
    if (savingConfig) return;
    setSavingConfig(true);
    setError(null);
    try {
      const updated =
        typeof rpc.funnelTriggers.killAutopilot === "function"
          ? await rpc.funnelTriggers.killAutopilot()
          : await rpc.funnelTriggers.updateConfig({ autopilotKillSwitch: true });
      setConfig({
        ...DEFAULT_FUNNEL_SPACE_CONFIG,
        ...updated,
        prospectReplyEvents: updated.prospectReplyEvents ?? [
          ...DEFAULT_FUNNEL_SPACE_CONFIG.prospectReplyEvents,
        ],
      });
    } catch (cause) {
      setError(errorText(cause, t`Could not stop autopilot`));
    } finally {
      setSavingConfig(false);
    }
  }

  function requestModeChange(nextMode: ProspectReplyMode) {
    if (savingConfig) return;
    if (nextMode === "autopilot" && !config.autopilotSendEnabled) {
      setConfirmAutopilotOpen(true);
      return;
    }
    void patchSpaceConfig({ prospectReplyMode: nextMode });
  }

  function toggleDraftEvent(ev: FunnelEventType) {
    if (savingConfig) return;
    const current = config.prospectReplyEvents;
    const exists = current.includes(ev);
    const next = exists ? current.filter((item) => item !== ev) : [...current, ev];
    void patchSpaceConfig({ prospectReplyEvents: next });
  }

  async function toggleRoutine(routine: SpaceRoutineSummary, nextActive: boolean) {
    if (togglingId) return;
    setTogglingId(routine.id);
    setError(null);
    try {
      await rpc.routines.update({ routineId: routine.id, active: nextActive });
      await onRoutinesChanged();
    } catch (cause) {
      setError(errorText(cause, t`Could not update trigger`));
    } finally {
      setTogglingId(null);
    }
  }

  async function deleteRoutine(routine: SpaceRoutineSummary) {
    if (deletingId) return;
    setDeletingId(routine.id);
    setError(null);
    try {
      await rpc.routines.remove({ routineId: routine.id });
      await onRoutinesChanged();
      await loadPanel();
    } catch (cause) {
      setError(errorText(cause, t`Could not delete trigger`));
    } finally {
      setDeletingId(null);
    }
  }

  async function handleRewritePrompt() {
    if (!editor || rewriting || !editor.prompt.trim()) return;
    setRewriting(true);
    setEditorError(null);
    try {
      const result = await rpc.funnelTriggers.rewritePrompt({
        description: editor.prompt.trim(),
        event: editor.event,
        playbookId: editor.playbookId,
      });
      setEditor((prev) => (prev ? { ...prev, prompt: result.prompt } : prev));
    } catch (cause) {
      setEditorError(errorText(cause, t`Could not rewrite instruction`));
    } finally {
      setRewriting(false);
    }
  }

  async function handleSaveEditor() {
    if (!editor || savingEditor) return;
    if (!editor.name.trim()) {
      setEditorError(t`Enter a name for this trigger.`);
      return;
    }
    if (!editor.prompt.trim()) {
      setEditorError(t`Enter an instruction for this trigger.`);
      return;
    }
    if (editor.mode === "create" && !editor.botId) {
      setEditorError(t`Select an assistant for this trigger.`);
      return;
    }

    const segments = parseSegments(editor.segmentsText);
    const funnelTrigger: FunnelTriggerConfig = {
      event: editor.event,
      ...(editor.playbookId === "meeting_followup_note" && editor.event === "meeting_logged"
        ? { additionalEvents: ["meeting_booked" as const] }
        : {}),
      playbookId: editor.playbookId,
      action: editor.action,
      ...(editor.action === "draft_message" && editor.replyMode !== "inherit"
        ? { replyMode: editor.replyMode }
        : {}),
      filters: {
        ...(editor.stages.length > 0 ? { stages: editor.stages } : {}),
        ...(segments.length > 0 ? { segments } : {}),
        ...(editor.event === "sequence_no_reply"
          ? { silenceDays: Math.max(1, Math.min(60, Math.round(editor.silenceDays || 3))) }
          : {}),
        ...(editor.requireNoLiveSequence ? { requireNoLiveSequence: true } : {}),
        ...(editor.allowInCrm ? { allowInCrm: true } : {}),
      },
    };

    setSavingEditor(true);
    setEditorError(null);
    try {
      if (editor.mode === "create") {
        await rpc.routines.create({
          botId: editor.botId,
          name: editor.name.trim(),
          prompt: editor.prompt.trim(),
          crons: [],
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo",
          active: editor.active,
          notify: true,
          webhookEnabled: false,
          githubEnabled: false,
          messageProvider: null,
          modelProvider: null,
          modelId: null,
          thinkingLevel: null,
          funnelTrigger,
        });
      } else if (editor.routineId) {
        await rpc.routines.update({
          routineId: editor.routineId,
          name: editor.name.trim(),
          prompt: editor.prompt.trim(),
          active: editor.active,
          funnelTrigger,
        });
      }
      setEditor(null);
      await onRoutinesChanged();
      await loadPanel();
    } catch (cause) {
      setEditorError(errorText(cause, t`Could not save funnel trigger`));
    } finally {
      setSavingEditor(false);
    }
  }

  function toggleStageChip(stage: AccountStage) {
    setEditor((prev) => {
      if (!prev) return prev;
      const exists = prev.stages.includes(stage);
      return {
        ...prev,
        stages: exists ? prev.stages.filter((item) => item !== stage) : [...prev.stages, stage],
      };
    });
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <BrandPulse size="md" />
      </div>
    );
  }

  const autopilotLive =
    config.enabled &&
    config.prospectReplyMode === "autopilot" &&
    config.autopilotSendEnabled &&
    !config.autopilotKillSwitch;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6" data-testid="funnel-triggers-panel">
      {error ? (
        <div role="alert" className="ui-card border-destructive/40 p-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <section className="ui-card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <Switch
            checked={config.enabled}
            disabled={savingConfig}
            aria-label={t`Enable funnel triggers for this space`}
            onCheckedChange={(checked) => void patchSpaceConfig({ enabled: checked })}
          />
          <div className="flex items-center gap-2">
            <Zap size={16} className="text-muted-foreground" aria-hidden="true" />
            <span className="text-sm font-medium">
              <Trans>Funnel triggers</Trans>
            </span>
          </div>
          <Badge variant="secondary" className="rounded-full text-xs">
            {autopilotLive ? (
              <Trans>Autopilot active</Trans>
            ) : config.prospectReplyMode === "off" ? (
              <Trans>Drafting off</Trans>
            ) : (
              <Trans>Approval required</Trans>
            )}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/app/aprovacoes"
            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Trans>Approvals</Trans>
            <ArrowUpRight size={13} aria-hidden="true" />
          </Link>
          <Button
            size="sm"
            disabled={allBots.length === 0}
            onClick={() => openCreateFromTemplate()}
          >
            <Plus size={14} className="mr-1" aria-hidden="true" />
            <Trans>New trigger</Trans>
          </Button>
        </div>
      </section>

      <section className="ui-card flex flex-col gap-4 p-4" data-testid="prospect-bot-settings">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-sm font-medium text-foreground">
              <Trans>Bot in prospect conversations</Trans>
            </h2>
            <p className="text-xs text-muted-foreground">
              <Trans>
                Uses your connected model in Settings → Models (billed to your provider). By
                default, messages wait for your review and edits in Approvals before sending.
              </Trans>
            </p>
          </div>

          {autopilotLive ? (
            <Button
              size="sm"
              variant="destructive"
              disabled={savingConfig}
              data-testid="autopilot-kill-switch"
              onClick={() => void handleKillAutopilot()}
            >
              <OctagonAlert size={14} className="mr-1.5" aria-hidden="true" />
              <Trans>Stop autopilot now</Trans>
            </Button>
          ) : null}
        </div>

        {config.autopilotKillSwitch ? (
          <div
            role="status"
            data-testid="kill-switch-active-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0 text-warning" aria-hidden="true" />
              <Trans>
                Kill switch active — automatic sends are paused and new messages go to Approvals.
              </Trans>
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={savingConfig}
              onClick={() => void patchSpaceConfig({ prospectReplyMode: "suggest" })}
            >
              <Trans>Return to Suggest</Trans>
            </Button>
          </div>
        ) : null}

        <fieldset
          className="m-0 grid grid-cols-1 gap-2 border-0 p-0 sm:grid-cols-3"
          aria-label={t`Prospect bot mode`}
        >
          {(
            [
              {
                id: "off" as const,
                title: t`Off`,
                desc: t`Keep internal steps and sequence proposals, without drafting prospect messages.`,
              },
              {
                id: "suggest" as const,
                title: t`Suggest (default)`,
                desc: t`Drafts replies in Approvals so you can edit and approve before sending.`,
              },
              {
                id: "autopilot" as const,
                title: t`Autopilot (opt-in)`,
                desc: t`Sends automatically on allowed inbound replies and silence follow-ups.`,
              },
            ] as const
          ).map((option) => {
            const active =
              option.id === "autopilot"
                ? autopilotLive
                : option.id === "suggest"
                  ? config.prospectReplyMode === "suggest" ||
                    (config.prospectReplyMode === "autopilot" && config.autopilotKillSwitch)
                  : config.prospectReplyMode === "off";
            return (
              <button
                key={option.id}
                type="button"
                disabled={savingConfig}
                aria-pressed={active}
                data-testid={`prospect-mode-${option.id}`}
                onClick={() => requestModeChange(option.id)}
                className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors ${
                  active
                    ? "border-foreground bg-muted/50 text-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted/30 hover:text-foreground"
                }`}
              >
                <span className="text-xs font-medium text-foreground">{option.title}</span>
                <span className="text-[11px] leading-snug text-muted-foreground">
                  {option.desc}
                </span>
              </button>
            );
          })}
        </fieldset>

        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            <Trans>Events that generate prospect drafts</Trans>
          </span>
          <div className="flex flex-wrap gap-1.5" data-testid="prospect-events-selector">
            {PROSPECT_DRAFTABLE_EVENTS.map((ev) => {
              const selected = config.prospectReplyEvents.includes(ev);
              return (
                <Button
                  key={ev}
                  type="button"
                  size="sm"
                  variant={selected ? "default" : "outline"}
                  aria-pressed={selected}
                  disabled={savingConfig}
                  data-testid={`prospect-event-${ev}`}
                  onClick={() => toggleDraftEvent(ev)}
                >
                  {eventLabel(ev)}
                </Button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-foreground">
            <Trans>Active triggers</Trans>
          </h2>
          <span className="text-xs text-muted-foreground tabular-nums">
            {funnelRoutines.length}
          </span>
        </div>

        {funnelRoutines.length === 0 ? (
          <div className="ui-card px-4 py-6 text-center text-sm text-muted-foreground">
            <Trans>No funnel triggers configured yet. Pick a template below to start.</Trans>
          </div>
        ) : (
          <ul
            className="ui-card flex flex-col divide-y divide-border/60 overflow-hidden p-0"
            data-testid="funnel-triggers-list"
          >
            {funnelRoutines.map((routine) => {
              const cfg = routine.funnelTrigger!;
              const effectiveMode =
                cfg.action === "draft_message" ? effectiveTriggerMode(config, cfg.replyMode) : null;
              return (
                <li
                  key={routine.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  data-testid="funnel-trigger-row"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <BotAvatar color={routine.botColor} identity={routine.botId} size={32} />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {routine.name}
                        </span>
                        <Badge variant="outline" className="text-xs">
                          {eventLabel(cfg.event)}
                        </Badge>
                        <Badge variant="secondary" className="text-xs">
                          {actionLabel(cfg.action)}
                        </Badge>
                        {effectiveMode ? (
                          <Badge
                            variant="outline"
                            className={
                              effectiveMode === "autopilot"
                                ? "border-warning/40 bg-warning/10 text-xs text-warning"
                                : "text-xs text-muted-foreground"
                            }
                          >
                            {modeLabel(effectiveMode)}
                          </Badge>
                        ) : null}
                        {RESERVED_SET.has(cfg.event) ? (
                          <Badge variant="outline" className="text-xs text-muted-foreground">
                            <Trans>Reserved</Trans>
                          </Badge>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>{routine.botName}</span>
                        {cfg.filters.stages && cfg.filters.stages.length > 0 ? (
                          <span>· {cfg.filters.stages.map((s) => stageLabel(s)).join(", ")}</span>
                        ) : null}
                        {cfg.event === "sequence_no_reply" ? (
                          <span>· {cfg.filters.silenceDays ?? FUNNEL_NO_REPLY_DEFAULT_DAYS}d</span>
                        ) : null}
                        {cfg.filters.requireNoLiveSequence ? (
                          <span>
                            · <Trans>No live sequence</Trans>
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Switch
                      checked={routine.active}
                      disabled={!routine.editable || togglingId === routine.id}
                      aria-label={t`Toggle ${routine.name}`}
                      onCheckedChange={(checked) => void toggleRoutine(routine, checked)}
                    />
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={!routine.editable}
                      aria-label={t`Edit ${routine.name}`}
                      onClick={() => openEditRoutine(routine)}
                    >
                      <Pencil size={14} aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={!routine.editable || deletingId === routine.id}
                      aria-label={t`Delete ${routine.name}`}
                      onClick={() => void deleteRoutine(routine)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2.5">
        <h2 className="text-sm font-medium text-foreground">
          <Trans>Ready-to-use templates</Trans>
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-testid="funnel-templates-grid">
          {FUNNEL_PLAYBOOK_TEMPLATES.map((tpl) => {
            const copy = templateCopy(tpl);
            const alreadyInstalled = funnelRoutines.some(
              (item) => item.funnelTrigger?.playbookId === tpl.id,
            );
            return (
              <div key={tpl.id} className="ui-card flex flex-col justify-between gap-3 p-4">
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">{copy.title}</span>
                    <Badge variant="outline" className="text-xs">
                      {eventLabel(tpl.event)}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{copy.summary}</p>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">{actionLabel(tpl.action)}</span>
                  <Button
                    size="sm"
                    variant={alreadyInstalled ? "ghost" : "outline"}
                    disabled={allBots.length === 0}
                    onClick={() => openCreateFromTemplate(tpl)}
                  >
                    <Plus size={13} className="mr-1" aria-hidden="true" />
                    {alreadyInstalled ? <Trans>Add another</Trans> : <Trans>Use template</Trans>}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {autopilotLog.length > 0 ? (
        <section className="flex flex-col gap-2.5" data-testid="autopilot-send-log">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              <Send size={14} className="text-muted-foreground" aria-hidden="true" />
              <Trans>Autopilot send log</Trans>
            </h2>
            <span className="text-xs text-muted-foreground tabular-nums">
              {autopilotLog.length}
            </span>
          </div>
          <ul className="ui-card flex flex-col divide-y divide-border/60 overflow-hidden p-0">
            {autopilotLog.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-2.5 text-xs"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary" className="text-xs">
                      <Trans>Autopilot</Trans>
                    </Badge>
                    {entry.channel ? <ChannelMark channel={entry.channel} size={13} /> : null}
                    <Link
                      to={`/app/contas/${entry.accountId}`}
                      className="font-medium text-foreground hover:underline"
                    >
                      {entry.accountName}
                    </Link>
                    {entry.contactName ? (
                      <span className="text-muted-foreground">· {entry.contactName}</span>
                    ) : null}
                    <span className="text-muted-foreground">
                      · {entry.botName}
                      {entry.senderUserName ? ` (${entry.senderUserName})` : ""}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-muted-foreground">{entry.body}</p>
                </div>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {formatRunTime(entry.sentAt ?? entry.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-foreground">
            <Trans>Recent executions</Trans>
          </h2>
          <span className="text-xs text-muted-foreground tabular-nums">{runs.length}</span>
        </div>

        {runs.length === 0 ? (
          <div className="ui-card px-4 py-5 text-center text-xs text-muted-foreground">
            <Trans>No funnel trigger executions yet.</Trans>
          </div>
        ) : (
          <ul
            className="ui-card flex flex-col divide-y divide-border/60 overflow-hidden p-0"
            data-testid="funnel-runs-list"
          >
            {runs.map((run) => {
              const badge = runStatusBadge(run.status);
              const approvalHref =
                run.approvalKind === "sequence" && run.sequenceId
                  ? `/app/sequencias/${run.sequenceId}`
                  : "/app/aprovacoes";
              const detailText =
                run.status === "failed" && run.reason === "model_not_connected"
                  ? t`Failed: connect a model in Settings → Models.`
                  : run.summary;
              return (
                <li
                  key={run.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className={badge.className}>
                        {badge.label}
                      </Badge>
                      <Link
                        to={`/app/contas/${run.accountId}`}
                        className="font-medium text-foreground hover:underline"
                      >
                        {run.accountName}
                      </Link>
                      <span className="text-muted-foreground">· {run.routineName}</span>
                      <span className="text-muted-foreground">· {eventLabel(run.eventType)}</span>
                    </div>
                    {detailText ? (
                      <span
                        className={
                          run.status === "failed"
                            ? "truncate text-destructive"
                            : "truncate text-muted-foreground"
                        }
                      >
                        {detailText}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2.5 text-muted-foreground">
                    {run.status === "awaiting_approval" ? (
                      <Link
                        to={approvalHref}
                        className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
                      >
                        <Trans>Review</Trans>
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </Link>
                    ) : null}
                    <span className="tabular-nums">{formatRunTime(run.createdAt)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Dialog open={confirmAutopilotOpen} onOpenChange={setConfirmAutopilotOpen}>
        <DialogContent className="max-w-md">
          <div className="flex flex-col gap-4" data-testid="autopilot-confirm-dialog">
            <div className="flex items-start gap-2.5">
              <ShieldAlert size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
              <div className="flex flex-col gap-1">
                <h3 className="text-base font-medium text-foreground">
                  <Trans>Enable Autopilot for this space?</Trans>
                </h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  <Trans>
                    With Autopilot enabled, the bot sends replies automatically on allowed events
                    (inbound replies and silence follow-ups) using your connected model and sender
                    account.
                  </Trans>
                </p>
              </div>
            </div>
            <ul className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
              <li>
                <Trans>
                  LinkedIn connection requests, cold first touches, and discarded accounts are never
                  sent automatically.
                </Trans>
              </li>
              <li>
                <Trans>
                  Every automatic send is recorded in the send log and uses your own connected model
                  in Settings → Models.
                </Trans>
              </li>
              <li>
                <Trans>
                  You can stop new automatic sends at any moment with the Kill switch button.
                </Trans>
              </li>
            </ul>
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmAutopilotOpen(false)}
              >
                <Trans>Cancel</Trans>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={savingConfig}
                data-testid="confirm-enable-autopilot"
                onClick={() => {
                  setConfirmAutopilotOpen(false);
                  void patchSpaceConfig({ prospectReplyMode: "autopilot" });
                }}
              >
                <Trans>Enable Autopilot</Trans>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editor)}
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
      >
        <DialogContent className="max-h-[88vh] max-w-xl overflow-y-auto">
          {editor ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-medium text-foreground">
                  {editor.mode === "create" ? (
                    <Trans>New funnel trigger</Trans>
                  ) : (
                    <Trans>Edit funnel trigger</Trans>
                  )}
                </h3>
              </div>

              {editorError ? (
                <div
                  role="alert"
                  className="rounded-md bg-destructive/10 p-2.5 text-xs text-destructive"
                >
                  {editorError}
                </div>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="funnel-trigger-name"
                  className="text-xs font-medium text-muted-foreground"
                >
                  <Trans>Name</Trans>
                </label>
                <input
                  id="funnel-trigger-name"
                  type="text"
                  value={editor.name}
                  onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                  className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {editor.mode === "create" ? (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="funnel-trigger-bot"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      <Trans>Assistant</Trans>
                    </label>
                    <NativeSelect
                      id="funnel-trigger-bot"
                      value={editor.botId}
                      onChange={(e) => setEditor({ ...editor, botId: e.target.value })}
                    >
                      {allBots.map((bot) => (
                        <NativeSelectOption key={bot.id} value={bot.id}>
                          {bot.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </div>
                ) : null}

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="funnel-trigger-event"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    <Trans>Event</Trans>
                  </label>
                  <NativeSelect
                    id="funnel-trigger-event"
                    value={editor.event}
                    onChange={(e) =>
                      setEditor({ ...editor, event: e.target.value as FunnelEventType })
                    }
                  >
                    {FUNNEL_EVENT_TYPES.map((ev) => (
                      <NativeSelectOption key={ev} value={ev}>
                        {eventLabel(ev)}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="funnel-trigger-action"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    <Trans>Action</Trans>
                  </label>
                  <NativeSelect
                    id="funnel-trigger-action"
                    value={editor.action}
                    onChange={(e) =>
                      setEditor({ ...editor, action: e.target.value as FunnelActionKind })
                    }
                  >
                    <NativeSelectOption value="propose_sequence">
                      {actionLabel("propose_sequence")}
                    </NativeSelectOption>
                    <NativeSelectOption value="draft_message">
                      {actionLabel("draft_message")}
                    </NativeSelectOption>
                    <NativeSelectOption value="internal_note">
                      {actionLabel("internal_note")}
                    </NativeSelectOption>
                  </NativeSelect>
                </div>

                {editor.action === "draft_message" ? (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="funnel-trigger-reply-mode"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      <Trans>Reply mode</Trans>
                    </label>
                    <NativeSelect
                      id="funnel-trigger-reply-mode"
                      value={editor.replyMode}
                      onChange={(e) =>
                        setEditor({
                          ...editor,
                          replyMode: e.target.value as ProspectPlaybookMode,
                        })
                      }
                    >
                      <NativeSelectOption value="inherit">
                        {t`Follow space setting`}
                      </NativeSelectOption>
                      <NativeSelectOption value="suggest">{t`Always suggest`}</NativeSelectOption>
                      <NativeSelectOption value="off">{t`Off`}</NativeSelectOption>
                    </NativeSelect>
                  </div>
                ) : null}

                {editor.event === "sequence_no_reply" ? (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="funnel-trigger-silence"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      <Trans>Days without reply</Trans>
                    </label>
                    <input
                      id="funnel-trigger-silence"
                      type="number"
                      min={1}
                      max={60}
                      value={editor.silenceDays}
                      onChange={(e) =>
                        setEditor({
                          ...editor,
                          silenceDays: Number.parseInt(e.target.value || "3", 10),
                        })
                      }
                      className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground tabular-nums focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                  </div>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  <Trans>Stages filter</Trans>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {SELECTABLE_STAGES.map((stage) => {
                    const selected = editor.stages.includes(stage);
                    return (
                      <Button
                        key={stage}
                        size="sm"
                        variant={selected ? "default" : "outline"}
                        aria-pressed={selected}
                        onClick={() => toggleStageChip(stage)}
                      >
                        {stageLabel(stage)}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="funnel-trigger-segments"
                  className="text-xs font-medium text-muted-foreground"
                >
                  <Trans>Segments (optional, comma-separated)</Trans>
                </label>
                <input
                  id="funnel-trigger-segments"
                  type="text"
                  value={editor.segmentsText}
                  onChange={(e) => setEditor({ ...editor, segmentsText: e.target.value })}
                  className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                {editor.action === "propose_sequence" ? (
                  <label className="inline-flex items-center gap-2 text-foreground">
                    <input
                      type="checkbox"
                      checked={editor.requireNoLiveSequence}
                      onChange={(e) =>
                        setEditor({ ...editor, requireNoLiveSequence: e.target.checked })
                      }
                    />
                    <Trans>Only without active sequence</Trans>
                  </label>
                ) : null}
                {editor.event === "inbound_reply" ? (
                  <label className="inline-flex items-center gap-2 text-foreground">
                    <input
                      type="checkbox"
                      checked={editor.allowInCrm}
                      onChange={(e) => setEditor({ ...editor, allowInCrm: e.target.checked })}
                    />
                    <Trans>Include handed-off accounts</Trans>
                  </label>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="funnel-trigger-prompt"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    <Trans>Instruction</Trans>
                  </label>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={rewriting || !editor.prompt.trim()}
                    onClick={() => void handleRewritePrompt()}
                  >
                    {rewriting ? (
                      <Spinner />
                    ) : (
                      <Sparkles size={13} className="mr-1" aria-hidden="true" />
                    )}
                    <Trans>Rewrite with AI</Trans>
                  </Button>
                </div>
                <textarea
                  id="funnel-trigger-prompt"
                  rows={4}
                  value={editor.prompt}
                  onChange={(e) => setEditor({ ...editor, prompt: e.target.value })}
                  className="w-full rounded-md border border-border bg-background p-2.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button variant="ghost" size="sm" onClick={() => setEditor(null)}>
                  <Trans>Cancel</Trans>
                </Button>
                <Button size="sm" disabled={savingEditor} onClick={() => void handleSaveEditor()}>
                  {savingEditor ? <Spinner /> : <Trans>Save trigger</Trans>}
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
