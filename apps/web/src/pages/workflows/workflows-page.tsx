// OpenBot: src/renderer/src/features/workflows/WorkflowsPage.tsx (lista de workflows + canvas aberto).
// No Althius os workflows são os AutomationWorkflow já existentes (mesma tabela, RLS por spaceId), acessados pelo
// oRPC automations.list/get/create/update/run.
import type { AutomationRun, AutomationStepStatus, WorkflowGraph } from "@althius/contracts";
import { althiusNodeOf, compactCadenceLayout, sequenceToCadenceGraph } from "@althius/contracts";
import { Badge, Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Building2, Play, Plus, Workflow } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { rpc } from "../../lib/rpc";
import { errorText } from "../../lib/user-error";
import { CadencePicker, CadenceStatus, useSequencesList } from "./workflow-cadence-panel";
import { WorkflowCanvas } from "./workflow-canvas";
import { WorkflowStart } from "./workflow-start";
import { useTemplateTexts } from "./workflow-template-texts";
import { templateGraph, type WorkflowTemplate } from "./workflow-templates";

import "./workflow-start.css";

/** The sequence drawn on the canvas, if the graph has the company node of a cadence. */
function cadenceSequenceIdOfGraph(graph: WorkflowGraph): string | null {
  for (const node of graph.nodes) {
    if (althiusNodeOf(node) !== "account") continue;
    const id = (node.config as Record<string, unknown> | undefined)?.sequenceId;
    if (typeof id === "string" && id) return id;
  }
  return null;
}

const EMPTY_GRAPH: WorkflowGraph = { version: 1, nodes: [], edges: [] };

function useWorkflows() {
  return useQuery({ queryKey: ["workflows", "list"], queryFn: () => rpc.automations.list() });
}

export function WorkflowsPage() {
  // Module routes are splats (/app/workflows/*), so the open workflow comes from the path.
  const { pathname } = useLocation();
  const segment = pathname.split("/")[3];
  const workflowId = segment ? decodeURIComponent(segment) : undefined;
  return workflowId ? <WorkflowEditor workflowId={workflowId} /> : <WorkflowsList />;
}

function WorkflowsList() {
  const { t, i18n } = useLingui();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const list = useWorkflows();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const templateTexts = useTemplateTexts();

  async function create(template?: WorkflowTemplate) {
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      const created = await rpc.automations.create({
        name: template ? templateTexts(template.title) : t`Untitled workflow`,
        graph: template ? templateGraph(template, templateTexts) : EMPTY_GRAPH,
      });
      await queryClient.invalidateQueries({ queryKey: ["workflows", "list"] });
      navigate(`/app/workflows/${created.id}`);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setCreating(false);
    }
  }

  const workflows = list.data ?? [];
  return (
    <div
      className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-6 py-8"
      data-testid="workflows-list"
    >
      <div className="flex items-center justify-between gap-4">
        <span className="wfc-list-chip" data-testid="workflows-all-chip">
          <Trans>All workflows</Trans>
          {list.isPending ? null : <span className="wfc-list-chip-count">{workflows.length}</span>}
        </span>
        <Button
          type="button"
          onClick={() => void create()}
          disabled={creating}
          data-testid="workflows-new"
        >
          <Plus aria-hidden="true" />
          <Trans>New workflow</Trans>
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
      {list.isPending ? (
        <p className="text-[14px] text-muted-foreground">
          <Trans>Loading…</Trans>
        </p>
      ) : workflows.length === 0 ? (
        <div className="wfc-empty-page" data-testid="workflows-empty-templates">
          <WorkflowStart
            onTemplate={(template) => void create(template)}
            onBlank={() => void create()}
          />
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {workflows.map((workflow) => (
            <li key={workflow.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-accent"
                onClick={() => navigate(`/app/workflows/${workflow.id}`)}
                data-testid="workflow-row"
              >
                <Workflow className="size-4 flex-none text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] text-foreground">
                    {workflow.name}
                  </span>
                  <span className="block text-[12px] text-muted-foreground">
                    {t`${workflow.graph.nodes.length} nodes`} ·{" "}
                    {i18n.date(new Date(workflow.updatedAt), {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </span>
                </span>
                <Badge variant={workflow.active ? "secondary" : "neutral"} className="text-[11px]">
                  {workflow.active ? <Trans>On</Trans> : <Trans>Off</Trans>}
                </Badge>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type SaveState = "saved" | "saving" | "error";

function WorkflowEditor({ workflowId }: { workflowId: string }) {
  const { t } = useLingui();
  const templateTexts = useTemplateTexts();
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ["workflows", "get", workflowId],
    queryFn: () => rpc.automations.get({ id: workflowId }),
  });
  const runsQuery = useQuery({
    queryKey: ["workflows", "runs", workflowId],
    queryFn: () => rpc.automations.listRuns({ workflowId, limit: 1 }),
  });
  const workflow = query.data;
  const [graph, setGraph] = useState<WorkflowGraph | null>(null);
  const [name, setName] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [running, setRunning] = useState(false);
  const [runMessage, setRunMessage] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<AutomationRun | null>(null);
  const [deciding, setDeciding] = useState(false);
  // W2c: the company cadence drawn on this canvas (read from the existing sequences data).
  const [cadencePickerOpen, setCadencePickerOpen] = useState(false);
  const [cadenceSequenceId, setCadenceSequenceId] = useState<string | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const cadenceFromUrl = useRef(new URLSearchParams(window.location.search).get("sequence"));
  const pending = useRef<{ graph?: WorkflowGraph; name?: string }>({});
  const timer = useRef<number | undefined>(undefined);

  const flush = useCallback(async () => {
    const change = pending.current;
    pending.current = {};
    if (change.graph === undefined && change.name === undefined) return;
    setSaveState("saving");
    try {
      await rpc.automations.update({ id: workflowId, ...change });
      setSaveState("saved");
    } catch {
      pending.current = { ...change, ...pending.current };
      setSaveState("error");
    }
  }, [workflowId]);

  const schedule = useCallback(
    (change: { graph?: WorkflowGraph; name?: string }) => {
      pending.current = { ...pending.current, ...change };
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), 700);
    },
    [flush],
  );

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      void flush();
    },
    [flush],
  );

  const onGraph = useCallback(
    (next: WorkflowGraph) => {
      setGraph(next);
      schedule({ graph: next });
    },
    [schedule],
  );

  useEffect(() => {
    if (!workflow || graph) return;
    // Cartões compactos da cadência: uma cadência de empresa salva com o espaçamento antigo abre no espaçamento novo.
    const compacted = compactCadenceLayout(workflow.graph);
    setGraph(compacted);
    if (compacted !== workflow.graph) schedule({ graph: compacted });
    setName(workflow.name);
  }, [workflow, graph, schedule]);

  // Runs may be started by a webhook, schedule, signal, or funnel event while this
  // editor is open, so do not rely on the Run button to establish the displayed run.
  useEffect(() => {
    const latest = runsQuery.data?.[0];
    if (!latest) return;
    setLastRun((current) => {
      if (
        !current ||
        new Date(latest.createdAt).getTime() > new Date(current.createdAt).getTime()
      ) {
        return latest;
      }
      return current.id === latest.id ? latest : current;
    });
  }, [runsQuery.data]);

  const sequencesForCadence = useSequencesList();

  // W2c: the company chip comes back after a reload from the company node stored in the graph.
  const cadenceRestored = useRef(false);
  useEffect(() => {
    if (cadenceRestored.current || !graph) return;
    cadenceRestored.current = true;
    const linked = cadenceSequenceIdOfGraph(graph);
    if (linked && !cadenceFromUrl.current) setCadenceSequenceId(linked);
  }, [graph]);

  // W2c: deep link /app/workflows/<id>?sequence=<id> (from the company's Sequences tab) draws that cadence once,
  // on an empty canvas only, so an existing drawing is never replaced.
  useEffect(() => {
    const wanted = cadenceFromUrl.current;
    if (!wanted || !graph) return;
    const linked = cadenceSequenceIdOfGraph(graph);
    if (linked) {
      cadenceFromUrl.current = null;
      setCadenceSequenceId(linked);
      return;
    }
    if (graph.nodes.length > 0 || !sequencesForCadence.data) return;
    const sequence = sequencesForCadence.data.find((candidate) => candidate.id === wanted);
    cadenceFromUrl.current = null;
    if (!sequence) return;
    onGraph(sequenceToCadenceGraph(sequence));
    setFitKey((key) => key + 1);
    setCadenceSequenceId(sequence.id);
  }, [graph, sequencesForCadence.data, onGraph]);

  async function run() {
    if (running) return;
    setRunning(true);
    setRunMessage(null);
    try {
      window.clearTimeout(timer.current);
      await flush();
      const started = await rpc.automations.run({ workflowId });
      setLastRun(started);
      setRunMessage(t`Workflow started.`);
    } catch (cause) {
      setRunMessage(errorText(cause));
    } finally {
      setRunning(false);
    }
  }

  async function decide(approved: boolean) {
    if (!lastRun || deciding) return;
    setDeciding(true);
    try {
      const updated = await rpc.automations.decideRun({ runId: lastRun.id, approved });
      setLastRun(updated);
    } catch (cause) {
      setRunMessage(errorText(cause));
    } finally {
      setDeciding(false);
    }
  }

  // W2e: follow the run on the canvas (status of each node) until it ends or waits for an approval.
  const lastRunId = lastRun?.id ?? null;
  const lastRunStatus = lastRun?.status ?? null;
  useEffect(() => {
    if (!lastRunId || (lastRunStatus !== "running" && lastRunStatus !== "queued")) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const fresh = await rpc.automations.getRun({ runId: lastRunId });
        if (!cancelled) setLastRun(fresh);
      } catch {
        // Keep the last known state; the next tick tries again.
      }
    };
    const handle = window.setInterval(() => void tick(), 4000);
    return () => {
      cancelled = true;
      window.clearInterval(handle);
    };
  }, [lastRunId, lastRunStatus]);

  const runStatuses: Record<string, AutomationStepStatus> = {};
  for (const step of lastRun?.steps ?? []) runStatuses[step.nodeId] = step.status;
  const runStatusText =
    lastRunStatus === "running" || lastRunStatus === "queued"
      ? t`Running…`
      : lastRunStatus === "waiting_approval"
        ? t`Waiting for your approval`
        : lastRunStatus === "completed"
          ? t`Run completed`
          : lastRunStatus === "failed"
            ? t`Run failed`
            : lastRunStatus === "cancelled"
              ? t`Run cancelled`
              : null;

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="workflow-editor">
      <header className="flex h-12 flex-none items-center gap-2 border-b border-edge px-3">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={t`Back to workflows`}
          onClick={() => {
            void flush();
            navigate("/app/workflows");
          }}
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
        <Input
          aria-label={t`Workflow name`}
          className="h-8 w-64 max-w-full border-0 bg-transparent text-[14px] font-medium shadow-none"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (event.target.value.trim()) schedule({ name: event.target.value.trim() });
          }}
        />
        <span
          className="text-[12px] text-muted-foreground"
          aria-live="polite"
          data-testid="workflow-save-state"
        >
          {saveState === "saving"
            ? t`Saving…`
            : saveState === "error"
              ? t`Could not save`
              : t`All changes saved`}
        </span>
        <div className="ms-auto flex items-center gap-2">
          {(runStatusText ?? runMessage) ? (
            <span className="text-[12px] text-muted-foreground" data-testid="workflow-run-status">
              {runStatusText ?? runMessage}
            </span>
          ) : null}
          {lastRunStatus === "waiting_approval" ? (
            <>
              <Button
                type="button"
                size="sm"
                disabled={deciding}
                data-testid="workflow-approve-run"
                onClick={() => void decide(true)}
              >
                <Trans>Approve</Trans>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={deciding}
                data-testid="workflow-reject-run"
                onClick={() => void decide(false)}
              >
                <Trans>Reject</Trans>
              </Button>
            </>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-testid="workflow-open-cadence"
            onClick={() => setCadencePickerOpen((open) => !open)}
          >
            <Building2 aria-hidden="true" />
            <Trans>Company cadence</Trans>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={running || !graph}
            onClick={() => void run()}
          >
            <Play aria-hidden="true" />
            <Trans>Run</Trans>
          </Button>
        </div>
      </header>
      <div className="relative min-h-0 flex-1">
        {cadencePickerOpen && graph ? (
          <CadencePicker
            onClose={() => setCadencePickerOpen(false)}
            onPick={(sequence) => {
              onGraph(sequenceToCadenceGraph(sequence));
              setFitKey((key) => key + 1);
              setCadenceSequenceId(sequence.id);
              setCadencePickerOpen(false);
            }}
          />
        ) : null}
        {!cadencePickerOpen && cadenceSequenceId && graph ? (
          <CadenceStatus
            sequenceId={cadenceSequenceId}
            graph={graph}
            onClose={() => setCadenceSequenceId(null)}
          />
        ) : null}
        {graph ? (
          <WorkflowCanvas
            graph={graph}
            onChange={onGraph}
            fitKey={fitKey}
            runStatuses={runStatuses}
            onTemplate={(template) => {
              const untitled = t`Untitled workflow`;
              if (name === untitled) {
                const next = templateTexts(template.title);
                setName(next);
                schedule({ name: next });
              }
            }}
          />
        ) : query.isError ? (
          <p className="p-6 text-[14px] text-destructive">
            <Trans>Could not open this workflow.</Trans>
          </p>
        ) : (
          <p className="p-6 text-[14px] text-muted-foreground">
            <Trans>Loading…</Trans>
          </p>
        )}
      </div>
    </div>
  );
}
