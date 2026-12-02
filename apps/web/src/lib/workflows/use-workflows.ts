import type {
  AutomationRun,
  AutomationRunEvent,
  AutomationWorkflow,
  CreateAutomationWorkflowInput,
  TriggerAutomationRunInput,
  UpdateAutomationWorkflowInput,
} from "@althius/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { rpc } from "../rpc";

export type LiveNodeState = {
  status: "pending" | "running" | "waiting_approval" | "completed" | "failed" | "skipped";
  text: string;
  branchTaken?: string | null;
  startedAtMs?: number;
  durationMs?: number;
  error?: string | null;
};

export type LiveRunState = {
  runId: string;
  workflowId: string;
  status: AutomationRun["status"];
  currentNodeId: string | null;
  stepIndex: number;
  totalSteps: number;
  nodes: Record<string, LiveNodeState>;
  error: string | null;
};

/** Loads and mutates visual automation workflows for the active workspace. */
export function useWorkflows() {
  const [workflows, setWorkflows] = useState<AutomationWorkflow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await rpc.automations.list();
      setWorkflows(items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load automations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const create = useCallback(async (input: CreateAutomationWorkflowInput) => {
    const created = await rpc.automations.create(input);
    setWorkflows((prev) => [created, ...prev]);
    return created;
  }, []);

  const update = useCallback(async (input: UpdateAutomationWorkflowInput) => {
    const updated = await rpc.automations.update(input);
    setWorkflows((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    return updated;
  }, []);

  const remove = useCallback(async (id: string) => {
    await rpc.automations.delete({ id });
    setWorkflows((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const duplicate = useCallback(async (id: string, name?: string) => {
    const copy = await rpc.automations.duplicate({ id, ...(name ? { name } : {}) });
    setWorkflows((prev) => [copy, ...prev]);
    return copy;
  }, []);

  return {
    workflows,
    loading,
    error,
    reload,
    create,
    update,
    remove,
    duplicate,
  };
}

/** Loads execution history and streams live step progress for the active automation workflow. */
export function useWorkflowExecution(workflowId: string | null) {
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [liveRun, setLiveRun] = useState<LiveRunState | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);

  const loadRuns = useCallback(async () => {
    if (!workflowId) {
      setRuns([]);
      return;
    }
    try {
      const list = await rpc.automations.listRuns({ workflowId, limit: 25 });
      setRuns(list);
    } catch {
      // Keep previous list if history fetch fails transiently.
    }
  }, [workflowId]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
    };
  }, []);

  const applyEvent = useCallback((event: AutomationRunEvent) => {
    setLiveRun((prev) => {
      if (!prev || prev.runId !== event.runId) return prev;
      const nodes = { ...prev.nodes };
      switch (event.type) {
        case "run_started":
          return {
            ...prev,
            status: "running",
            totalSteps: event.totalSteps,
          };
        case "step_started":
          nodes[event.nodeId] = {
            status: "running",
            text: "",
            startedAtMs: Date.now(),
            error: null,
          };
          return {
            ...prev,
            status: "running",
            currentNodeId: event.nodeId,
            stepIndex: event.stepIndex,
            totalSteps: event.totalSteps,
            nodes,
          };
        case "step_delta": {
          const existing = nodes[event.nodeId] ?? { status: "running" as const, text: "" };
          nodes[event.nodeId] = { ...existing, text: `${existing.text}${event.textDelta}` };
          return { ...prev, nodes };
        }
        case "step_completed": {
          const existing = nodes[event.nodeId];
          const outputText =
            event.output &&
            typeof event.output === "object" &&
            "text" in event.output &&
            typeof (event.output as { text?: unknown }).text === "string"
              ? (event.output as { text: string }).text
              : (existing?.text ?? "");
          nodes[event.nodeId] = {
            status: "completed",
            text: outputText,
            branchTaken: event.branchTaken,
            durationMs: event.durationMs,
            error: null,
          };
          return { ...prev, nodes };
        }
        case "step_skipped":
          nodes[event.nodeId] = { status: "skipped", text: event.reason };
          return { ...prev, nodes };
        case "step_failed":
          nodes[event.nodeId] = {
            status: "failed",
            text: "",
            durationMs: event.durationMs,
            error: event.error,
          };
          return { ...prev, nodes };
        case "run_waiting_approval":
          nodes[event.nodeId] = { status: "waiting_approval", text: "" };
          return {
            ...prev,
            status: "waiting_approval",
            currentNodeId: event.nodeId,
            nodes,
          };
        case "run_completed":
          return {
            ...prev,
            status: event.status,
            currentNodeId: null,
            error: event.error,
            nodes,
          };
      }
    });
  }, []);

  const triggerRun = useCallback(
    async (input: TriggerAutomationRunInput) => {
      streamAbortRef.current?.abort();
      const abortController = new AbortController();
      streamAbortRef.current = abortController;

      const run = await rpc.automations.run(input);
      setLiveRun({
        runId: run.id,
        workflowId: run.workflowId,
        status: "running",
        currentNodeId: null,
        stepIndex: 0,
        totalSteps: 0,
        nodes: {},
        error: null,
      });

      void (async () => {
        try {
          const iterator = await rpc.automations.subscribeRun(
            { runId: run.id },
            { signal: abortController.signal },
          );
          for await (const event of iterator) {
            if (abortController.signal.aborted) break;
            applyEvent(event);
          }
        } catch {
          // Stream closed or aborted cleanly.
        } finally {
          await loadRuns();
        }
      })();

      return run;
    },
    [applyEvent, loadRuns],
  );

  const cancelRun = useCallback(async () => {
    if (!liveRun) return;
    await rpc.automations.cancelRun({ runId: liveRun.runId });
    streamAbortRef.current?.abort();
    setLiveRun((prev) => (prev ? { ...prev, status: "cancelled", currentNodeId: null } : null));
    await loadRuns();
  }, [liveRun, loadRuns]);

  return {
    runs,
    liveRun,
    loadRuns,
    triggerRun,
    cancelRun,
  };
}
