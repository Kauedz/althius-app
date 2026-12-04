import type { RoutineCalendarRun, SpaceRoutineSummary, ThinkingLevel } from "@althius/contracts";
import {
  type CalendarDay,
  cronFromPreset,
  expandSpaceRoutineCalendar,
  MAX_CALENDAR_OCCURRENCES,
} from "@althius/core";
import {
  Badge,
  BrandPulse,
  Button,
  Dialog,
  DialogContent,
  NativeSelect,
  NativeSelectOption,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeft, Calendar, Clock, List, Zap } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { cronLabels } from "../../lib/cron";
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
import { AutomationRow } from "./automation-row";
import { FunnelTriggersPanel } from "./funnel-triggers-panel";
import { localTimeZone, RoutineCalendar, type RoutineCalendarEntryRun } from "./routine-calendar";

function formatInTimezone(iso: string | null, timezone: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: timezone || "America/Sao_Paulo",
      weekday: "short",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function AutomationsPage() {
  const { t, i18n } = useLingui();
  const tRef = useRef(t);
  tRef.current = t;
  const navigate = useNavigate();

  const [routines, setRoutines] = useState<SpaceRoutineSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "calendar" | "funnel">("list");
  const [pendingFunnelEditId, setPendingFunnelEditId] = useState<string | null>(null);
  const [calendarDays, setCalendarDays] = useState<{
    first: CalendarDay;
    last: CalendarDay;
  } | null>(null);
  const [pastRuns, setPastRuns] = useState<RoutineCalendarRun[] | null>(null);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [calendarReload, setCalendarReload] = useState(0);
  const [timeZone] = useState(localTimeZone);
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

  // The instants around the days shown, wide enough for any zone; the calendar places each run by day.
  const calendarWindow = useMemo(() => {
    if (!calendarDays) return null;
    const margin = 14 * 60 * 60 * 1000;
    return {
      start: new Date(Date.parse(`${calendarDays.first}T00:00:00.000Z`) - margin),
      end: new Date(Date.parse(`${calendarDays.last}T23:59:59.999Z`) + margin),
    };
  }, [calendarDays]);

  useEffect(() => {
    if (viewMode !== "calendar" || !calendarWindow) return;
    let cancelled = false;
    setCalendarError(null);
    rpc.routines
      .calendarRuns({
        from: calendarWindow.start.toISOString(),
        to: calendarWindow.end.toISOString(),
      })
      .then((runs) => {
        if (!cancelled) setPastRuns(runs);
      })
      .catch((cause: unknown) => {
        if (!cancelled)
          setCalendarError(errorText(cause, tRef.current`Could not load the calendar`));
      });
    return () => {
      cancelled = true;
    };
  }, [calendarReload, calendarWindow, viewMode]);

  const onCalendarRange = useCallback((first: CalendarDay, last: CalendarDay) => {
    setCalendarDays((current) =>
      current?.first === first && current.last === last ? current : { first, last },
    );
  }, []);

  /** What already ran comes from the server; what is ahead comes from each schedule, paused ones included. */
  const calendarRuns = useMemo((): RoutineCalendarEntryRun[] => {
    if (!calendarWindow) return [];
    const ids = new Set(filteredRoutines.map((r) => r.id));
    const past = (pastRuns ?? []).filter((run) => ids.has(run.routineId));
    const now = Date.now();
    const start = new Date(Math.max(now, calendarWindow.start.getTime()));
    const activeById = new Map(filteredRoutines.map((r) => [r.id, r.active]));
    const ahead = expandSpaceRoutineCalendar(
      filteredRoutines.map((r) => ({ ...r, active: true })),
      start,
      calendarWindow.end,
      MAX_CALENDAR_OCCURRENCES,
    ).map((item) => ({
      id: `${item.routineId}@${item.runAt.getTime()}`,
      routineId: item.routineId,
      at: item.runAt.toISOString(),
      status: activeById.get(item.routineId) ? ("active" as const) : ("paused" as const),
    }));
    return [...past, ...ahead];
  }, [calendarWindow, filteredRoutines, pastRuns]);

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
    if (routine.funnelTrigger) {
      setPendingFunnelEditId(routine.id);
      setViewMode("funnel");
      return;
    }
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

  /** "Dias úteis às 09:00": the routine's triggers in the person's language. */
  function humanSchedule(routine: SpaceRoutineSummary): string {
    return routineTriggerSummary({ ...routine, active: true }, cronLabels(i18n.locale));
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
          <h1 className="text-heading2 font-light tracking-wide text-foreground uppercase">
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
            <Button
              size="sm"
              className={viewMode === "funnel" ? "bg-panel shadow-sm hover:bg-panel" : undefined}
              variant="ghost"
              aria-pressed={viewMode === "funnel"}
              onClick={() => setViewMode("funnel")}
            >
              <Zap size={14} className="mr-1" aria-hidden="true" />
              <Trans>Funnel</Trans>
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
        ) : viewMode === "funnel" ? (
          <FunnelTriggersPanel
            routines={routines}
            initialEditRoutineId={pendingFunnelEditId}
            onClearInitialEdit={() => setPendingFunnelEditId(null)}
            onRoutinesChanged={loadRoutines}
          />
        ) : filteredRoutines.length === 0 ? (
          <div className="flex h-full items-center justify-center font-hand text-lg text-muted-foreground">
            <Trans>No automations match the current filters.</Trans>
          </div>
        ) : viewMode === "list" ? (
          <ul
            className="t-stagger ui-card mx-auto flex max-w-5xl flex-col divide-y divide-border/60 overflow-hidden p-0"
            data-testid="automations-list"
          >
            {filteredRoutines.map((routine) => (
              <AutomationRow
                key={routine.id}
                routine={routine}
                schedule={humanSchedule(routine)}
                nextRun={formatInTimezone(
                  routine.nextRunAt,
                  routine.timezone || "America/Sao_Paulo",
                )}
                toggling={togglingId === routine.id}
                onToggle={(checked) => void toggleActive(routine, checked)}
                onEdit={() => openEditor(routine)}
              />
            ))}
          </ul>
        ) : (
          <div className="mx-auto max-w-6xl">
            <RoutineCalendar
              routines={filteredRoutines}
              runs={calendarRuns}
              now={new Date()}
              timeZone={timeZone}
              state={calendarError ? "error" : pastRuns ? "ready" : "loading"}
              errorText={calendarError ?? undefined}
              onRetry={() => setCalendarReload((count) => count + 1)}
              onRangeChange={onCalendarRange}
              onOpen={openEditor}
            />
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
