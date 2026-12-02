import type {
  AutomationPendingApproval,
  AutomationWorkflow,
  SpaceRoutineSummary,
  WorkflowGraph,
} from "@althius/contracts";
import { expandSpaceRoutineCalendar, MAX_CALENDAR_OCCURRENCES } from "@althius/core";
import {
  Badge,
  Button,
  Input,
  NativeSelect,
  NativeSelectOption,
  Spinner,
  Switch,
  toast,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Calendar, Copy, List, Network, Play, Plus, Sparkles, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useRegisterCopilotContext } from "../../lib/copilot-context";
import { rpc } from "../../lib/rpc";
import { errorText } from "../../lib/user-error";
import { useWorkflowExecution, useWorkflows } from "../../lib/workflows/use-workflows";
import type { CalendarSpan } from "../automations/automations-calendar";
import { AutomationsCalendar, calendarRange } from "../automations/automations-calendar";
import { WorkflowCanvas } from "./workflow-canvas";
import type { BotOption } from "./workflow-node-card";
import { starterWorkflowTemplates } from "./workflow-templates";

type WorkflowsViewMode = "canvas" | "list" | "calendar";

function workflowAsCalendarRoutine(
  wf: AutomationWorkflow,
  botById: Map<string, BotOption>,
): SpaceRoutineSummary {
  const bot = wf.defaultBotId ? botById.get(wf.defaultBotId) : undefined;
  return {
    id: wf.id,
    botId: wf.defaultBotId ?? "workflow",
    botName: bot?.name ?? wf.name,
    botColor: bot?.color ?? "",
    name: wf.name,
    prompt: wf.description ?? "",
    crons: wf.crons,
    timezone: wf.timezone,
    active: wf.active,
    notify: true,
    webhookEnabled: wf.webhookConfigured,
    githubEnabled: false,
    messageProvider: null,
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    watch: null,
    watchState: null,
    funnelTrigger: null,
    lastRunAt: wf.lastRunAt,
    nextRunAt: wf.nextRunAt,
    createdAt: wf.createdAt,
    lastRunStatus: null,
    editable: true,
  };
}

/** Visual Automations workspace (`/app/automacoes`): Canvas editor, List, and Schedule Calendar — cleanly separated from Routines. */
export function WorkflowsPage() {
  const { t } = useLingui();
  const [searchParams] = useSearchParams();
  const requestedWorkflowId = searchParams.get("workflow");
  const { workflows, loading, error, create, update, remove, duplicate } = useWorkflows();

  const [viewMode, setViewMode] = useState<WorkflowsViewMode>("canvas");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [bots, setBots] = useState<BotOption[]>([]);
  const [saving, setSaving] = useState(false);

  // List filters
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState<"all" | "active" | "paused">("all");
  const [botFilter, setBotFilter] = useState("all");

  // Calendar state
  const [calendarSpan, setCalendarSpan] = useState<CalendarSpan>("month");
  const [calendarCursor, setCalendarCursor] = useState(() => new Date());

  useEffect(() => {
    void rpc.bots
      .list()
      .then((list) =>
        setBots(
          list.map((b) => ({
            id: b.id,
            name: b.name,
            color: b.color ?? null,
          })),
        ),
      )
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (workflows.length === 0) return;
    if (requestedWorkflowId && workflows.some((w) => w.id === requestedWorkflowId)) {
      setActiveId(requestedWorkflowId);
      setOpenTabIds((prev) =>
        prev.includes(requestedWorkflowId) ? prev : [requestedWorkflowId, ...prev],
      );
      setViewMode("canvas");
      return;
    }
    if (!activeId || !workflows.some((w) => w.id === activeId)) {
      const first = workflows[0]!;
      setActiveId(first.id);
      setOpenTabIds((prev) => (prev.includes(first.id) ? prev : [first.id, ...prev]));
    }
  }, [activeId, workflows, requestedWorkflowId]);

  const activeWorkflow = useMemo(
    () => workflows.find((w) => w.id === activeId) ?? workflows[0] ?? null,
    [activeId, workflows],
  );

  useRegisterCopilotContext(
    activeWorkflow
      ? {
          entityId: activeWorkflow.id,
          entityName: activeWorkflow.name,
          summary: `Active automation workflow: "${activeWorkflow.name}" (${activeWorkflow.active ? "active" : "paused"}, ${activeWorkflow.graph.nodes.length} nodes: ${activeWorkflow.graph.nodes.map((n) => `${n.kind}:${n.label || n.id}`).join(", ")}).`,
        }
      : null,
  );

  const execution = useWorkflowExecution(activeWorkflow?.id ?? null);
  const [pendingApprovals, setPendingApprovals] = useState<AutomationPendingApproval[]>([]);
  const [resolvingApproval, setResolvingApproval] = useState(false);

  const loadPendingApprovals = useCallback(async () => {
    if (typeof rpc.automations?.listPendingApprovals !== "function") return;
    try {
      const rows = await rpc.automations.listPendingApprovals();
      setPendingApprovals(rows);
    } catch {
      // Ignore transient approval polling errors.
    }
  }, []);

  useEffect(() => {
    void loadPendingApprovals();
  }, [loadPendingApprovals, execution.liveRun?.status]);

  const activeApproval = useMemo(
    () =>
      activeWorkflow
        ? (pendingApprovals.find((item) => item.workflowId === activeWorkflow.id) ?? null)
        : null,
    [activeWorkflow, pendingApprovals],
  );

  const handleResolveActiveApproval = useCallback(
    async (decision: "approved" | "rejected") => {
      if (!activeApproval || typeof rpc.automations?.resolveApproval !== "function") return;
      setResolvingApproval(true);
      try {
        await rpc.automations.resolveApproval({ runId: activeApproval.runId, decision });
        setPendingApprovals((prev) => prev.filter((item) => item.runId !== activeApproval.runId));
        toast.success(decision === "approved" ? t`Automation resumed` : t`Automation rejected`);
      } catch (cause) {
        toast.error(errorText(cause, t`Could not update approval`));
      } finally {
        setResolvingApproval(false);
      }
    },
    [activeApproval, t],
  );

  const botById = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots]);
  const templates = useMemo(() => starterWorkflowTemplates(bots[0]?.id ?? null), [bots]);

  const openInCanvas = useCallback((id: string) => {
    setActiveId(id);
    setOpenTabIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setViewMode("canvas");
  }, []);

  const handleCloseTab = useCallback(
    (id: string) => {
      setOpenTabIds((prev) => {
        const next = prev.filter((item) => item !== id);
        if (activeId === id) {
          setActiveId(next[0] ?? workflows.find((w) => w.id !== id)?.id ?? null);
        }
        return next;
      });
    },
    [activeId, workflows],
  );

  const handleCreateFromTemplate = useCallback(
    async (templateIndex: number) => {
      const tpl = templates[templateIndex];
      if (!tpl) return;
      try {
        const created = await create({
          name: tpl.name,
          description: tpl.description,
          defaultBotId: bots[0]?.id ?? null,
          active: false,
          graph: tpl.graph,
        });
        openInCanvas(created.id);
      } catch (cause) {
        toast.error(errorText(cause, t`Could not create workflow`));
      }
    },
    [bots, create, openInCanvas, t, templates],
  );

  const handleCreateBlank = useCallback(async () => {
    try {
      const created = await create({
        name: t`Untitled workflow`,
        defaultBotId: bots[0]?.id ?? null,
        active: false,
        graph: templates[0]?.graph,
      });
      openInCanvas(created.id);
    } catch (cause) {
      toast.error(errorText(cause, t`Could not create workflow`));
    }
  }, [bots, create, openInCanvas, t, templates]);

  const handleSaveGraph = useCallback(
    async (graph: WorkflowGraph) => {
      if (!activeWorkflow) return;
      setSaving(true);
      try {
        await update({ id: activeWorkflow.id, graph });
      } catch (cause) {
        toast.error(errorText(cause, t`Could not save workflow`));
      } finally {
        setSaving(false);
      }
    },
    [activeWorkflow, t, update],
  );

  const filteredWorkflows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workflows.filter((wf) => {
      if (stateFilter === "active" && !wf.active) return false;
      if (stateFilter === "paused" && wf.active) return false;
      if (botFilter !== "all" && wf.defaultBotId !== botFilter) return false;
      if (
        q &&
        !wf.name.toLowerCase().includes(q) &&
        !(wf.description ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [botFilter, search, stateFilter, workflows]);

  const calendarWindow = useMemo(
    () => calendarRange(calendarCursor, calendarSpan),
    [calendarCursor, calendarSpan],
  );

  const calendarEvents = useMemo(() => {
    const asRoutines = filteredWorkflows
      .filter((wf) => wf.crons.length > 0)
      .map((wf) => workflowAsCalendarRoutine(wf, botById));
    const byId = new Map(asRoutines.map((r) => [r.id, r]));
    return expandSpaceRoutineCalendar(
      asRoutines,
      calendarWindow.start,
      calendarWindow.end,
      MAX_CALENDAR_OCCURRENCES,
    ).map((occ) => ({
      ...occ,
      routine: byId.get(occ.routineId)!,
    }));
  }, [botById, calendarWindow.end, calendarWindow.start, filteredWorkflows]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Sub-header toolbar: Canvas / List / Calendar switcher + link to Routines */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 pb-3">
        <div className="inline-flex rounded-xl border border-border bg-muted/40 p-0.5">
          <Button
            type="button"
            variant={viewMode === "canvas" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setViewMode("canvas")}
            className="h-8 gap-1.5 rounded-lg text-xs"
          >
            <Network className="size-3.5" aria-hidden="true" />
            <Trans>Canvas</Trans>
          </Button>
          <Button
            type="button"
            variant={viewMode === "list" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setViewMode("list")}
            className="h-8 gap-1.5 rounded-lg text-xs"
          >
            <List className="size-3.5" aria-hidden="true" />
            <Trans>List</Trans>
            <span className="text-muted-foreground tabular-nums">{workflows.length}</span>
          </Button>
          <Button
            type="button"
            variant={viewMode === "calendar" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => setViewMode("calendar")}
            className="h-8 gap-1.5 rounded-lg text-xs"
          >
            <Calendar className="size-3.5" aria-hidden="true" />
            <Trans>Calendar</Trans>
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/app/rotinas"
            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            <Trans>Bot routines</Trans>
          </Link>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleCreateBlank()}
            className="h-8 gap-1.5 rounded-lg text-xs"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <Trans>New workflow</Trans>
          </Button>
        </div>
      </div>

      {activeApproval ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/40 px-6 py-2.5"
          data-testid="workflow-inline-approval-bar"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-foreground">
              {activeApproval.question}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={resolvingApproval}
              onClick={() => void handleResolveActiveApproval("rejected")}
            >
              <Trans>Reject</Trans>
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={resolvingApproval}
              onClick={() => void handleResolveActiveApproval("approved")}
            >
              <Trans>Approve</Trans>
            </Button>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="px-6 py-4 text-sm text-destructive">{error}</div>
      ) : loading ? (
        <div className="grid flex-1 place-items-center">
          <Spinner className="size-5 text-muted-foreground" />
        </div>
      ) : viewMode === "canvas" ? (
        activeWorkflow ? (
          <WorkflowCanvas
            workflows={workflows}
            activeWorkflow={activeWorkflow}
            openTabIds={openTabIds.length > 0 ? openTabIds : [activeWorkflow.id]}
            bots={bots}
            runs={execution.runs}
            liveRun={execution.liveRun}
            saving={saving}
            onSelectWorkflow={openInCanvas}
            onCloseTab={handleCloseTab}
            onCreateBlank={() => void handleCreateBlank()}
            onSaveGraph={(graph) => void handleSaveGraph(graph)}
            onRename={(name) => void update({ id: activeWorkflow.id, name })}
            onToggleActive={(active) => void update({ id: activeWorkflow.id, active })}
            onRunWorkflow={(opts) =>
              void execution
                .triggerRun({
                  workflowId: activeWorkflow.id,
                  ...(opts?.triggerNodeId ? { triggerNodeId: opts.triggerNodeId } : {}),
                  ...(opts?.fromNodeId ? { fromNodeId: opts.fromNodeId } : {}),
                })
                .catch((cause) => toast.error(errorText(cause, t`Could not run workflow`)))
            }
            onCancelRun={() => void execution.cancelRun()}
          />
        ) : (
          <div className="mx-auto flex max-w-3xl flex-1 flex-col items-center justify-center gap-6 px-6 py-12 text-center">
            <div className="grid size-12 place-items-center rounded-2xl border border-border bg-card">
              <Sparkles className="size-5 text-foreground" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-medium text-foreground">
                <Trans>Build your first automation</Trans>
              </h2>
              <p className="text-sm text-muted-foreground">
                <Trans>
                  Connect triggers, bots, signals, conditions, WhatsApp and voice in one visual
                  flow.
                </Trans>
              </p>
            </div>
            <div className="grid w-full gap-3 text-start sm:grid-cols-3">
              {templates.map((tpl, index) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => void handleCreateFromTemplate(index)}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-foreground/30 hover:bg-muted/40"
                >
                  <div className="space-y-1">
                    <div className="text-sm font-medium text-foreground">{tpl.name}</div>
                    <p className="text-xs text-muted-foreground">{tpl.description}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
                    <Plus className="size-3.5" aria-hidden="true" />
                    <Trans>Use template</Trans>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )
      ) : viewMode === "list" ? (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-6 py-5">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t`Search automations...`}
              className="h-9 max-w-xs text-sm"
            />
            <NativeSelect
              aria-label={t`Filter by status`}
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value as "all" | "active" | "paused")}
              className="h-9 text-xs"
            >
              <NativeSelectOption value="all">{t`All statuses`}</NativeSelectOption>
              <NativeSelectOption value="active">{t`Active`}</NativeSelectOption>
              <NativeSelectOption value="paused">{t`Paused`}</NativeSelectOption>
            </NativeSelect>
            <NativeSelect
              aria-label={t`Filter by bot`}
              value={botFilter}
              onChange={(e) => setBotFilter(e.target.value)}
              className="h-9 text-xs"
            >
              <NativeSelectOption value="all">{t`All bots`}</NativeSelectOption>
              {bots.map((b) => (
                <NativeSelectOption key={b.id} value={b.id}>
                  {b.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>

          {filteredWorkflows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
              <Trans>No automations found.</Trans>
            </div>
          ) : (
            <div className="divide-y divide-border rounded-2xl border border-border bg-card">
              {filteredWorkflows.map((wf) => {
                const assignedBot = wf.defaultBotId ? botById.get(wf.defaultBotId) : null;
                return (
                  <div
                    key={wf.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <button
                      type="button"
                      onClick={() => openInCanvas(wf.id)}
                      className="min-w-0 flex-1 text-start"
                    >
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {wf.name}
                        </span>
                        {assignedBot ? (
                          <Badge variant="outline" className="text-[11px]">
                            {assignedBot.name}
                          </Badge>
                        ) : null}
                        {wf.triggerKinds.map((kind) => (
                          <Badge key={kind} variant="secondary" className="text-[10px]">
                            {kind}
                          </Badge>
                        ))}
                      </div>
                      {wf.description ? (
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {wf.description}
                        </p>
                      ) : null}
                    </button>

                    <div className="flex items-center gap-2">
                      <Switch
                        checked={wf.active}
                        aria-label={t`Toggle workflow ${wf.name}`}
                        onCheckedChange={(checked) =>
                          void update({ id: wf.id, active: Boolean(checked) })
                        }
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openInCanvas(wf.id)}
                        className="h-8 gap-1 rounded-lg text-xs"
                      >
                        <Play className="size-3" />
                        <Trans>Open</Trans>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t`Duplicate workflow`}
                        onClick={() => void duplicate(wf.id)}
                      >
                        <Copy className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t`Delete workflow`}
                        onClick={() => void remove(wf.id)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-auto px-6 py-5">
          <AutomationsCalendar
            events={calendarEvents}
            cursor={calendarCursor}
            span={calendarSpan}
            onCursorChange={setCalendarCursor}
            onSpanChange={setCalendarSpan}
            onOpen={(item) => openInCanvas(item.id)}
          />
        </div>
      )}
    </div>
  );
}
