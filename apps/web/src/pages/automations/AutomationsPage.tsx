import type { SpaceRoutineSummary, ThinkingLevel } from "@althius/contracts";
import {
  cronFromPreset,
  expandSpaceRoutineCalendar,
  MAX_CALENDAR_OCCURRENCES,
} from "@althius/core";
import {
  Badge,
  BrandPulse,
  Button,
  Card,
  Dialog,
  DialogContent,
  NativeSelect,
  NativeSelectOption,
  Switch,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeft, Calendar, ChevronLeft, ChevronRight, Clock, List, Pencil } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { parseModelOptionKey } from "../../lib/model-catalog";
import { rpc } from "../../lib/rpc";
import { errorText } from "../../lib/user-error";
import {
  draftFromRoutine,
  type RoutineDraftState,
  RoutineEditor,
  routineNeedsOneShotArm,
  routineTriggerSummary,
  watchFromDraft,
} from "../RoutineEditor";

function formatInTimezone(iso: string | null, timezone: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: timezone || "America/Sao_Paulo",
      dateStyle: "short",
      timeStyle: "short",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function triggerKinds(routine: SpaceRoutineSummary): string[] {
  const kinds: string[] = [];
  if (routine.crons.length > 0) kinds.push("schedule");
  if (routine.webhookEnabled) kinds.push("webhook");
  if (routine.githubEnabled) kinds.push("github");
  if (routine.messageProvider) kinds.push(routine.messageProvider);
  if (routine.watch) kinds.push("watch");
  return kinds;
}

function startOfMonthUtc(anchor: Date): Date {
  return new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1, 0, 0, 0, 0));
}

function endOfMonthUtc(anchor: Date): Date {
  return new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0, 23, 59, 59, 999));
}

function startOfWeekUtc(anchor: Date): Date {
  const day = anchor.getUTCDay();
  const d = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - day);
  return d;
}

export function AutomationsPage() {
  const { t } = useLingui();
  const tRef = useRef(t);
  tRef.current = t;
  const navigate = useNavigate();

  const [routines, setRoutines] = useState<SpaceRoutineSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [calendarSpan, setCalendarSpan] = useState<"month" | "week">("month");
  const [calendarCursor, setCalendarCursor] = useState(() => new Date());
  const [botFilter, setBotFilter] = useState("all");
  const [stateFilter, setStateFilter] = useState<"all" | "active" | "paused">("all");
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Inline editor state delegating to the existing RoutineEditor component
  const [editing, setEditing] = useState<SpaceRoutineSummary | null>(null);
  const [draft, setDraft] = useState<RoutineDraftState | null>(null);
  const [webhookSecret, setWebhookSecret] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  const loadRoutines = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await rpc.routines.listSpace();
      setRoutines(items);
    } catch (cause) {
      setError(errorText(cause, tRef.current`Could not load automations`));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRoutines();
  }, [loadRoutines]);

  const botOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of routines) map.set(r.botId, r.botName);
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [routines]);

  const filteredRoutines = useMemo(() => {
    return routines.filter((r) => {
      if (botFilter !== "all" && r.botId !== botFilter) return false;
      if (stateFilter === "active" && !r.active) return false;
      if (stateFilter === "paused" && r.active) return false;
      return true;
    });
  }, [botFilter, routines, stateFilter]);

  const calendarWindow = useMemo(() => {
    if (calendarSpan === "week") {
      const start = startOfWeekUtc(calendarCursor);
      const end = new Date(start.getTime() + 7 * 86_400_000 - 1);
      return { start, end };
    }
    return {
      start: startOfMonthUtc(calendarCursor),
      end: endOfMonthUtc(calendarCursor),
    };
  }, [calendarCursor, calendarSpan]);

  const calendarEvents = useMemo(() => {
    const routineById = new Map(filteredRoutines.map((r) => [r.id, r]));
    const occurrences = expandSpaceRoutineCalendar(
      filteredRoutines,
      calendarWindow.start,
      calendarWindow.end,
      MAX_CALENDAR_OCCURRENCES,
    );
    return occurrences.map((item) => ({
      ...item,
      routine: routineById.get(item.routineId)!,
    }));
  }, [calendarWindow.end, calendarWindow.start, filteredRoutines]);

  async function toggleActive(routine: SpaceRoutineSummary, nextActive: boolean) {
    if (togglingId) return;
    setTogglingId(routine.id);
    try {
      const updated = await rpc.routines.update({ routineId: routine.id, active: nextActive });
      setRoutines((prev) =>
        prev.map((item) => (item.id === routine.id ? { ...item, ...updated } : item)),
      );
    } catch (cause) {
      setError(errorText(cause, t`Could not update automation`));
    } finally {
      setTogglingId(null);
    }
  }

  function openEditor(routine: SpaceRoutineSummary) {
    setEditing(routine);
    setDraft(draftFromRoutine(routine));
    setWebhookSecret(null);
    setEditorError(null);
  }

  async function handleSaveEditor() {
    if (!editing || !draft || saving) return;
    if (
      !draft.schedules.length &&
      !draft.webhookEnabled &&
      !draft.githubEnabled &&
      !draft.messageProvider &&
      !draft.watch
    ) {
      setEditorError(t`Add a trigger to run this routine.`);
      return;
    }
    const watchResult = draft.watch ? watchFromDraft(draft.watch) : null;
    if (watchResult && "error" in watchResult) {
      setEditorError(watchResult.error);
      return;
    }
    setSaving(true);
    setEditorError(null);
    try {
      const crons = draft.schedules.map(cronFromPreset);
      const model = draft.modelKey ? parseModelOptionKey(draft.modelKey) : null;
      const armOneShot = routineNeedsOneShotArm(editing, crons);
      let runAt: string | undefined;
      if (armOneShot && draft.runAtLocal) {
        runAt = new Date(draft.runAtLocal).toISOString();
      }
      const saved = await rpc.routines.update({
        routineId: editing.id,
        name: draft.name || editing.name,
        prompt: draft.prompt || editing.prompt,
        crons,
        active: armOneShot ? true : draft.active,
        webhookEnabled: draft.webhookEnabled,
        githubEnabled: draft.githubEnabled,
        messageProvider: draft.messageProvider,
        watch: watchResult?.watch ?? null,
        modelProvider: model?.provider ?? null,
        modelId: model?.modelId ?? null,
        thinkingLevel: (model && draft.thinkingLevel
          ? draft.thinkingLevel
          : null) as ThinkingLevel | null,
        ...(runAt ? { runAt } : {}),
      });
      setRoutines((prev) =>
        prev.map((item) => (item.id === saved.id ? { ...item, ...saved } : item)),
      );
      setEditing(null);
      setDraft(null);
    } catch (cause) {
      setEditorError(errorText(cause, t`Could not save routine`));
    } finally {
      setSaving(false);
    }
  }

  function shiftCalendar(delta: number) {
    setCalendarCursor((prev) => {
      const next = new Date(prev);
      if (calendarSpan === "week") {
        next.setUTCDate(next.getUTCDate() + delta * 7);
      } else {
        next.setUTCMonth(next.getUTCMonth() + delta);
      }
      return next;
    });
  }

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <header className="flex flex-wrap items-center justify-between gap-3 px-6 pt-6 pb-4 md:pt-8">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t`Back`}
            onClick={() => navigate("/app")}
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </Button>
          <Clock
            size={22}
            strokeWidth={1.5}
            className="shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <h1 className="text-heading2 font-light tracking-wide uppercase text-brand-gradient">
            <Trans>Automations</Trans>
          </h1>
          <Badge variant="secondary" className="rounded-full tabular-nums">
            {filteredRoutines.length}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect
            aria-label={t`Filter by assistant`}
            value={botFilter}
            onChange={(event) => setBotFilter(event.target.value)}
          >
            <NativeSelectOption value="all">{t`All assistants`}</NativeSelectOption>
            {botOptions.map((bot) => (
              <NativeSelectOption key={bot.id} value={bot.id}>
                {bot.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>

          <NativeSelect
            aria-label={t`Filter by state`}
            value={stateFilter}
            onChange={(event) => setStateFilter(event.target.value as "all" | "active" | "paused")}
          >
            <NativeSelectOption value="all">{t`All states`}</NativeSelectOption>
            <NativeSelectOption value="active">{t`Active`}</NativeSelectOption>
            <NativeSelectOption value="paused">{t`Paused`}</NativeSelectOption>
          </NativeSelect>

          <div className="flex items-center gap-0.5 rounded-full bg-foreground/[0.06] p-1">
            <Button
              size="sm"
              className={viewMode === "list" ? "bg-panel shadow-sm hover:bg-panel" : undefined}
              variant="ghost"
              aria-pressed={viewMode === "list"}
              onClick={() => setViewMode("list")}
            >
              <List size={14} className="mr-1" aria-hidden="true" />
              <Trans>List</Trans>
            </Button>
            <Button
              size="sm"
              className={viewMode === "calendar" ? "bg-panel shadow-sm hover:bg-panel" : undefined}
              variant="ghost"
              aria-pressed={viewMode === "calendar"}
              onClick={() => setViewMode("calendar")}
            >
              <Calendar size={14} className="mr-1" aria-hidden="true" />
              <Trans>Calendar</Trans>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-auto px-6 pt-2 pb-8">
        {loading ? (
          <div className="flex h-full items-center justify-center">
            <BrandPulse size="md" />
          </div>
        ) : error ? (
          <div role="alert" className="mx-auto max-w-md ui-card p-4 text-sm text-destructive">
            {error}
          </div>
        ) : filteredRoutines.length === 0 ? (
          <div className="flex h-full items-center justify-center font-hand text-lg text-muted-foreground">
            <Trans>No automations match the current filters.</Trans>
          </div>
        ) : viewMode === "list" ? (
          <div className="t-stagger mx-auto max-w-5xl space-y-2" data-testid="automations-list">
            {filteredRoutines.map((routine) => (
              <Card
                key={routine.id}
                className="flex flex-wrap items-center justify-between gap-4 p-4"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-sm">{routine.name}</span>
                    <Badge variant="outline">{routine.botName}</Badge>
                    {triggerKinds(routine).map((kind) => (
                      <Badge key={kind} variant="secondary">
                        {kind}
                      </Badge>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">{routineTriggerSummary(routine)}</p>
                  <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                    <span>
                      <Trans>Next run:</Trans>{" "}
                      {formatInTimezone(routine.nextRunAt, routine.timezone || "America/Sao_Paulo")}
                    </span>
                    <span>
                      <Trans>Last result:</Trans> {routine.lastRunStatus ?? "—"}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Switch
                    checked={routine.active}
                    disabled={togglingId === routine.id || routine.editable === false}
                    aria-label={t`Toggle ${routine.name}`}
                    onCheckedChange={(checked) => void toggleActive(routine, checked)}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={routine.editable === false}
                    onClick={() => openEditor(routine)}
                  >
                    <Pencil size={13} className="mr-1" aria-hidden="true" />
                    <Trans>Edit</Trans>
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <div className="mx-auto max-w-5xl space-y-4" data-testid="automations-calendar">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label={t`Previous period`}
                  onClick={() => shiftCalendar(-1)}
                >
                  <ChevronLeft size={14} aria-hidden="true" />
                </Button>
                <span className="text-sm font-medium">
                  {calendarWindow.start.toISOString().slice(0, 10)} –{" "}
                  {calendarWindow.end.toISOString().slice(0, 10)}
                </span>
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label={t`Next period`}
                  onClick={() => shiftCalendar(1)}
                >
                  <ChevronRight size={14} aria-hidden="true" />
                </Button>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant={calendarSpan === "month" ? "secondary" : "ghost"}
                  onClick={() => setCalendarSpan("month")}
                >
                  <Trans>Month</Trans>
                </Button>
                <Button
                  size="sm"
                  variant={calendarSpan === "week" ? "secondary" : "ghost"}
                  onClick={() => setCalendarSpan("week")}
                >
                  <Trans>Week</Trans>
                </Button>
              </div>
            </div>

            {calendarEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                <Trans>No scheduled occurrences in this period.</Trans>
              </p>
            ) : (
              <div className="space-y-2">
                {calendarEvents.map((event) => (
                  <Card
                    key={`${event.routineId}:${event.runAt.toISOString()}`}
                    className="flex items-center justify-between gap-3 p-3"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-mono text-muted-foreground">
                        {formatInTimezone(
                          event.runAt.toISOString(),
                          event.routine.timezone || "America/Sao_Paulo",
                        )}
                      </span>
                      <span className="text-sm font-medium">{event.routine.name}</span>
                      <Badge variant="outline">{event.routine.botName}</Badge>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={event.routine.editable === false}
                      onClick={() => openEditor(event.routine)}
                    >
                      <Trans>Edit</Trans>
                    </Button>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <Dialog
        open={Boolean(editing && draft)}
        onOpenChange={(open) => {
          if (!open) {
            setEditing(null);
            setDraft(null);
          }
        }}
      >
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto p-0">
          {editing && draft ? (
            <RoutineEditor
              draft={draft}
              onChange={setDraft}
              editing={editing}
              timezone={editing.timezone || "America/Sao_Paulo"}
              webhook={{
                path: `/api/v1/bots/${editing.botId}/webhook`,
                secret: webhookSecret,
                configured: editing.webhookEnabled,
              }}
              githubPath={`/api/v1/bots/${editing.botId}/github`}
              messageProviders={editing.messageProvider ? [editing.messageProvider] : []}
              saving={saving}
              running={running}
              error={editorError}
              onBack={() => {
                setEditing(null);
                setDraft(null);
              }}
              onClose={() => {
                setEditing(null);
                setDraft(null);
              }}
              onEnsureWebhook={async () => {
                const res = await rpc.bots.rotateWebhookSecret({ botId: editing.botId });
                setWebhookSecret(res.secret);
              }}
              onSave={() => void handleSaveEditor()}
              onTestRun={async () => {
                setRunning(true);
                try {
                  await rpc.routines.testRun({ routineId: editing.id });
                } finally {
                  setRunning(false);
                }
              }}
              onDelete={async () => {
                await rpc.routines.remove({ routineId: editing.id });
                setRoutines((prev) => prev.filter((item) => item.id !== editing.id));
                setEditing(null);
                setDraft(null);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
