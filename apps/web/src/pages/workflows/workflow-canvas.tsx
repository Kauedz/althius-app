import type {
  AutomationRun,
  AutomationWorkflow,
  WorkflowEdge,
  WorkflowEdgeBranch,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeKind,
  WorkflowPortType,
} from "@althius/contracts";
import {
  Badge,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Spinner,
  Switch,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import {
  AudioLines,
  Bot,
  Building2,
  ChevronDown,
  Diamond,
  GitBranch,
  Hand,
  History,
  Image as ImageIcon,
  LayoutGrid,
  Map as MapIcon,
  Maximize2,
  Minus,
  MousePointer2,
  Network,
  Play,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  StickyNote,
  Type,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LiveRunState } from "../../lib/workflows/use-workflows";
import type { BotOption, NodePortDescriptor } from "./workflow-node-card";
import { NODE_CARD_WIDTH, WorkflowNodeCard } from "./workflow-node-card";
import { createWorkflowNode, tidyWorkflowGraph } from "./workflow-templates";

type CanvasTool = "select" | "pan";

type PendingConnection = {
  nodeId: string;
  portType: WorkflowPortType;
  branch?: WorkflowEdgeBranch;
  label?: string;
};

function portAnchor(node: WorkflowNode, side: "in" | "out", branch?: WorkflowEdgeBranch | null) {
  const x = side === "in" ? node.x : node.x + NODE_CARD_WIDTH;
  if (side === "out" && (node.kind === "condition" || node.kind === "approval")) {
    const offset = branch === "no" || branch === "rejected" ? 215 : 175;
    return { x, y: node.y + offset };
  }
  return { x, y: node.y + 115 };
}

function bezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(64, Math.abs(x2 - x1) * 0.5);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function WorkflowCanvas({
  workflows,
  activeWorkflow,
  openTabIds,
  bots,
  runs,
  liveRun,
  saving,
  onSelectWorkflow,
  onCloseTab,
  onCreateBlank,
  onSaveGraph,
  onRename,
  onToggleActive,
  onRunWorkflow,
  onCancelRun,
}: {
  workflows: AutomationWorkflow[];
  activeWorkflow: AutomationWorkflow;
  openTabIds: string[];
  bots: BotOption[];
  runs: AutomationRun[];
  liveRun: LiveRunState | null;
  saving: boolean;
  onSelectWorkflow: (id: string) => void;
  onCloseTab: (id: string) => void;
  onCreateBlank: () => void;
  onSaveGraph: (graph: WorkflowGraph) => void;
  onRename: (name: string) => void;
  onToggleActive: (active: boolean) => void;
  onRunWorkflow: (options?: { triggerNodeId?: string; fromNodeId?: string }) => void;
  onCancelRun: () => void;
}) {
  const { t } = useLingui();
  const [graph, setGraph] = useState<WorkflowGraph>(activeWorkflow.graph);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [tool, setTool] = useState<CanvasTool>("select");
  const [camera, setCamera] = useState<{ x: number; y: number; zoom: number }>(
    activeWorkflow.graph.viewport ?? { x: 40, y: 40, zoom: 1 },
  );
  const [connectingFrom, setConnectingFrom] = useState<PendingConnection | null>(null);
  const [showMinimap, setShowMinimap] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [editingName, setEditingName] = useState(activeWorkflow.name);

  const dragRef = useRef<
    | { kind: "node"; nodeId: string; startX: number; startY: number; origX: number; origY: number }
    | { kind: "pan"; startX: number; startY: number; origX: number; origY: number }
    | null
  >(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setGraph(activeWorkflow.graph);
    setEditingName(activeWorkflow.name);
    setSelectedNodeId(null);
    setConnectingFrom(null);
    setCamera(activeWorkflow.graph.viewport ?? { x: 40, y: 40, zoom: 1 });
  }, [activeWorkflow.id]);

  const scheduleSave = useCallback(
    (nextGraph: WorkflowGraph) => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        onSaveGraph(nextGraph);
      }, 450);
    },
    [onSaveGraph],
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const commitGraph = useCallback(
    (updater: (prev: WorkflowGraph) => WorkflowGraph) => {
      setGraph((prev) => {
        const next = updater(prev);
        scheduleSave(next);
        return next;
      });
    },
    [scheduleSave],
  );

  const openTabs = useMemo(
    () =>
      openTabIds
        .map((id) => workflows.find((w) => w.id === id))
        .filter((w): w is AutomationWorkflow => Boolean(w)),
    [openTabIds, workflows],
  );

  const nodeById = useMemo(
    () => new Map(graph.nodes.map((node) => [node.id, node])),
    [graph.nodes],
  );

  const addNode = (kind: WorkflowNodeKind) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    const centerX = rect ? (rect.width / 2 - camera.x) / camera.zoom - 140 : 180;
    const centerY = rect ? (rect.height / 2 - camera.y) / camera.zoom - 90 : 140;
    const jitter = (graph.nodes.length % 5) * 28;
    const created = createWorkflowNode(
      kind,
      Math.round(centerX + jitter),
      Math.round(centerY + jitter),
      activeWorkflow.defaultBotId ?? bots[0]?.id ?? null,
    );
    commitGraph((prev) => ({ ...prev, nodes: [...prev.nodes, created] }));
    setSelectedNodeId(created.id);
  };

  const patchNodeConfig = (nodeId: string, patch: Record<string, unknown>) => {
    commitGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === nodeId ? { ...n, config: { ...n.config, ...patch } } : n,
      ),
    }));
  };

  const duplicateNode = (nodeId: string) => {
    const target = nodeById.get(nodeId);
    if (!target) return;
    const copy: WorkflowNode = {
      ...target,
      id: `${target.kind}-${Math.random().toString(36).slice(2, 8)}`,
      x: target.x + 36,
      y: target.y + 36,
      locked: false,
      config: { ...target.config },
    };
    commitGraph((prev) => ({ ...prev, nodes: [...prev.nodes, copy] }));
    setSelectedNodeId(copy.id);
  };

  const toggleLockNode = (nodeId: string) => {
    commitGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, locked: !n.locked } : n)),
    }));
  };

  const deleteNode = (nodeId: string) => {
    commitGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== nodeId),
      edges: prev.edges.filter((e) => e.from !== nodeId && e.to !== nodeId),
    }));
    setSelectedNodeId((cur) => (cur === nodeId ? null : cur));
  };

  const handleStartConnect = (nodeId: string, port: NodePortDescriptor) => {
    setConnectingFrom((prev) =>
      prev?.nodeId === nodeId && prev.branch === port.branch
        ? null
        : {
            nodeId,
            portType: port.portType,
            ...(port.branch ? { branch: port.branch } : {}),
            ...(port.label ? { label: port.label } : {}),
          },
    );
  };

  const handleCompleteConnect = (targetNodeId: string) => {
    if (!connectingFrom || connectingFrom.nodeId === targetNodeId) {
      setConnectingFrom(null);
      return;
    }
    const edge: WorkflowEdge = {
      id: `edge-${connectingFrom.nodeId}-${targetNodeId}-${connectingFrom.branch ?? "main"}`,
      from: connectingFrom.nodeId,
      to: targetNodeId,
      portType: connectingFrom.portType,
      ...(connectingFrom.branch ? { branch: connectingFrom.branch } : {}),
      ...(connectingFrom.label ? { label: connectingFrom.label } : {}),
    };
    commitGraph((prev) => {
      const exists = prev.edges.some(
        (e) =>
          e.from === edge.from && e.to === edge.to && (e.branch ?? null) === (edge.branch ?? null),
      );
      if (exists) return prev;
      return { ...prev, edges: [...prev.edges, edge] };
    });
    setConnectingFrom(null);
  };

  const removeEdge = (edgeId: string) => {
    commitGraph((prev) => ({
      ...prev,
      edges: prev.edges.filter((e) => e.id !== edgeId),
    }));
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.kind === "pan") {
      setCamera((prev) => ({
        ...prev,
        x: drag.origX + (event.clientX - drag.startX),
        y: drag.origY + (event.clientY - drag.startY),
      }));
    } else {
      const dx = (event.clientX - drag.startX) / camera.zoom;
      const dy = (event.clientY - drag.startY) / camera.zoom;
      const nx = Math.round(drag.origX + dx);
      const ny = Math.round(drag.origY + dy);
      setGraph((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === drag.nodeId ? { ...n, x: nx, y: ny } : n)),
      }));
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.kind === "node") {
      scheduleSave(graph);
    }
  };

  const fitView = () => {
    if (graph.nodes.length === 0) {
      setCamera({ x: 40, y: 40, zoom: 1 });
      return;
    }
    const minX = Math.min(...graph.nodes.map((n) => n.x));
    const minY = Math.min(...graph.nodes.map((n) => n.y));
    setCamera({ x: Math.round(60 - minX), y: Math.round(60 - minY), zoom: 0.9 });
  };

  const handleTidy = () => {
    commitGraph((prev) => tidyWorkflowGraph(prev));
  };

  const isRunning = liveRun?.workflowId === activeWorkflow.id && liveRun.status === "running";
  const currentRunningNode = liveRun?.currentNodeId ? nodeById.get(liveRun.currentNodeId) : null;

  const matchingSearchNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return graph.nodes.filter(
      (n) =>
        n.id.toLowerCase().includes(q) ||
        n.kind.toLowerCase().includes(q) ||
        (n.label ?? "").toLowerCase().includes(q) ||
        JSON.stringify(n.config).toLowerCase().includes(q),
    );
  }, [graph.nodes, searchQuery]);

  const upstreamVariablesFor = (nodeId: string): string[] => {
    const vars: string[] = ["trigger.text"];
    for (const edge of graph.edges) {
      if (edge.to === nodeId) {
        vars.push(`${edge.from}.text`);
      }
    }
    return [...new Set(vars)];
  };

  return (
    <div
      data-testid="workflow-canvas-shell"
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background"
    >
      {/* Top Bar: Workflow Tabs + All Workflows switcher + Live Status + History + Run */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/80 px-3 py-2 backdrop-blur-sm">
        <div className="flex min-w-0 items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="outline" size="sm" className="h-8 gap-1.5 rounded-lg text-xs" />
              }
            >
              <LayoutGrid className="size-3.5" aria-hidden="true" />
              <span>{t`All workflows`}</span>
              <span className="text-muted-foreground tabular-nums">{workflows.length}</span>
              <ChevronDown className="size-3 text-muted-foreground" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              {workflows.map((wf) => (
                <DropdownMenuItem
                  key={wf.id}
                  onClick={() => onSelectWorkflow(wf.id)}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="truncate">{wf.name}</span>
                  {wf.active ? (
                    <Badge variant="outline" className="text-[10px]">
                      {t`Active`}
                    </Badge>
                  ) : null}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onClick={onCreateBlank} className="font-medium">
                <Plus className="size-3.5" />
                <span>{t`New workflow`}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Open Workflow Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto">
            {openTabs.map((wf) => {
              const isCurrent = wf.id === activeWorkflow.id;
              return (
                <div
                  key={wf.id}
                  className={cn(
                    "inline-flex h-8 max-w-[180px] items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-colors",
                    isCurrent
                      ? "border-foreground/20 bg-muted font-medium text-foreground"
                      : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  {isCurrent ? (
                    <input
                      aria-label={t`Workflow name`}
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onBlur={() => {
                        const clean = editingName.trim();
                        if (clean && clean !== activeWorkflow.name) onRename(clean);
                      }}
                      className="w-28 truncate bg-transparent text-xs font-medium text-foreground focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectWorkflow(wf.id)}
                      className="truncate text-start"
                    >
                      {wf.name}
                    </button>
                  )}
                  {openTabs.length > 1 ? (
                    <button
                      type="button"
                      aria-label={t`Close tab`}
                      onClick={() => onCloseTab(wf.id)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3" />
                    </button>
                  ) : null}
                </div>
              );
            })}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t`New workflow`}
              onClick={onCreateBlank}
              className="size-8"
            >
              <Plus className="size-4" />
            </Button>
          </div>
        </div>

        {/* Right Controls: Active toggle, Live status, History, Run/Stop */}
        <div className="flex items-center gap-2">
          {saving ? (
            <span className="text-[11px] text-muted-foreground">{t`Saving...`}</span>
          ) : null}

          {isRunning ? (
            <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-muted/60 px-2.5 py-1 text-xs text-foreground">
              <Spinner className="size-3" />
              <span className="max-w-[200px] truncate">
                {currentRunningNode
                  ? t`Running ${currentRunningNode.label || currentRunningNode.kind}`
                  : t`Running workflow`}
              </span>
              {liveRun.totalSteps > 0 ? (
                <span className="text-muted-foreground tabular-nums">
                  {liveRun.stepIndex}/{liveRun.totalSteps}
                </span>
              ) : null}
            </div>
          ) : null}

          <div className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Switch
              checked={activeWorkflow.active}
              onCheckedChange={(checked) => onToggleActive(Boolean(checked))}
              aria-label={t`Workflow active`}
            />
            <span className="hidden sm:inline">
              {activeWorkflow.active ? t`Active` : t`Paused`}
            </span>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowHistory((v) => !v)}
            className="h-8 gap-1.5 rounded-lg text-xs"
          >
            <History className="size-3.5" aria-hidden="true" />
            <span>{t`History`}</span>
            {runs.length > 0 ? (
              <span className="text-muted-foreground tabular-nums">{runs.length}</span>
            ) : null}
          </Button>

          {isRunning ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={onCancelRun}
              className="h-8 gap-1.5 rounded-lg text-xs"
            >
              <Square className="size-3" aria-hidden="true" />
              <span>{t`Stop`}</span>
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              onClick={() => onRunWorkflow()}
              className="h-8 gap-1.5 rounded-lg text-xs"
            >
              <Play className="size-3.5" aria-hidden="true" />
              <span>{t`Run workflow`}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Connecting banner hint */}
      {connectingFrom ? (
        <div className="flex items-center justify-between border-b border-border bg-muted/60 px-4 py-1.5 text-xs text-foreground">
          <span>{t`Click the left port of another node to connect.`}</span>
          <button
            type="button"
            onClick={() => setConnectingFrom(null)}
            className="text-muted-foreground underline hover:text-foreground"
          >
            {t`Cancel`}
          </button>
        </div>
      ) : null}

      {/* Infinite Dot-Grid Canvas */}
      <div
        ref={viewportRef}
        onPointerDown={(event) => {
          setSelectedNodeId(null);
          setConnectingFrom(null);
          dragRef.current = {
            kind: "pan",
            startX: event.clientX,
            startY: event.clientY,
            origX: camera.x,
            origY: camera.y,
          };
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={(event) => {
          if (!event.ctrlKey && !event.metaKey) return;
          event.preventDefault();
          const delta = event.deltaY < 0 ? 0.08 : -0.08;
          setCamera((prev) => ({
            ...prev,
            zoom: Math.max(0.4, Math.min(1.8, Number((prev.zoom + delta).toFixed(2)))),
          }));
        }}
        style={{
          backgroundImage:
            "radial-gradient(circle, color-mix(in oklab, var(--foreground) 14%, transparent) 1px, transparent 1px)",
          backgroundSize: `${Math.round(22 * camera.zoom)}px ${Math.round(22 * camera.zoom)}px`,
          backgroundPosition: `${camera.x}px ${camera.y}px`,
        }}
        className={cn(
          "relative min-h-[520px] flex-1 overflow-hidden",
          tool === "pan" ? "cursor-grab active:cursor-grabbing" : "cursor-default",
        )}
      >
        <div
          style={{
            transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`,
            transformOrigin: "0 0",
          }}
          className="absolute inset-0"
        >
          {/* SVG Dashed Curved Edges Layer */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 h-[4000px] w-[6000px] overflow-visible"
          >
            {graph.edges.map((edge) => {
              const fromNode = nodeById.get(edge.from);
              const toNode = nodeById.get(edge.to);
              if (!fromNode || !toNode) return null;
              const start = portAnchor(fromNode, "out", edge.branch);
              const end = portAnchor(toNode, "in");
              const d = bezierPath(start.x, start.y, end.x, end.y);
              return (
                <path
                  key={edge.id}
                  d={d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  className="text-muted-foreground/60"
                />
              );
            })}
          </svg>

          {/* Semantic Edge Labels & Disconnect Controls */}
          {graph.edges.map((edge) => {
            const fromNode = nodeById.get(edge.from);
            const toNode = nodeById.get(edge.to);
            if (!fromNode || !toNode) return null;
            const start = portAnchor(fromNode, "out", edge.branch);
            const end = portAnchor(toNode, "in");
            const midX = (start.x + end.x) / 2;
            const midY = (start.y + end.y) / 2;
            const edgeLabel =
              edge.label ??
              (edge.branch
                ? edge.branch === "yes" || edge.branch === "approved"
                  ? t`Yes`
                  : t`No`
                : null);
            return (
              <button
                key={`edge-btn-${edge.id}`}
                type="button"
                aria-label={t`Remove connection`}
                title={t`Remove connection`}
                onClick={(event) => {
                  event.stopPropagation();
                  removeEdge(edge.id);
                }}
                style={{ left: midX, top: midY }}
                className={cn(
                  "group absolute z-10 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border border-border bg-card text-[10px] font-medium text-muted-foreground shadow-xs transition-colors hover:border-destructive/50 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  edgeLabel
                    ? "px-2 py-0.5 text-foreground"
                    : "h-5 w-5 justify-center opacity-70 hover:opacity-100",
                )}
              >
                {edgeLabel ? <span>{edgeLabel}</span> : null}
                <X
                  className={cn(
                    "h-2.5 w-2.5",
                    edgeLabel ? "opacity-60 group-hover:opacity-100" : "",
                  )}
                />
              </button>
            );
          })}

          {/* Nodes Layer */}
          {graph.nodes.map((node) => (
            <WorkflowNodeCard
              key={node.id}
              node={node}
              selected={selectedNodeId === node.id}
              bots={bots}
              timezone={activeWorkflow.timezone}
              liveState={
                liveRun?.workflowId === activeWorkflow.id ? liveRun.nodes[node.id] : undefined
              }
              connectingFrom={connectingFrom}
              upstreamVariables={upstreamVariablesFor(node.id)}
              onSelect={() => setSelectedNodeId(node.id)}
              onStartDrag={(event) => {
                if (tool === "pan") return;
                event.stopPropagation();
                dragRef.current = {
                  kind: "node",
                  nodeId: node.id,
                  startX: event.clientX,
                  startY: event.clientY,
                  origX: node.x,
                  origY: node.y,
                };
              }}
              onPatchConfig={(patch) => patchNodeConfig(node.id, patch)}
              onDuplicate={() => duplicateNode(node.id)}
              onToggleLock={() => toggleLockNode(node.id)}
              onDelete={() => deleteNode(node.id)}
              onStartConnect={(port) => handleStartConnect(node.id, port)}
              onCompleteConnect={() => handleCompleteConnect(node.id)}
              onRunStep={() =>
                node.kind === "trigger"
                  ? onRunWorkflow({ triggerNodeId: node.id })
                  : onRunWorkflow({ fromNodeId: node.id })
              }
            />
          ))}
        </div>

        {/* Bottom-left Zoom / Fit / Tidy / Minimap HUD */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-4 left-4 z-20 flex items-center gap-1 rounded-xl border border-border bg-card/95 p-1 shadow-sm backdrop-blur-sm"
        >
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t`Zoom out`}
            onClick={() =>
              setCamera((prev) => ({
                ...prev,
                zoom: Math.max(0.4, Number((prev.zoom - 0.1).toFixed(2))),
              }))
            }
          >
            <Minus className="size-3.5" />
          </Button>
          <span className="min-w-11 text-center text-xs text-muted-foreground tabular-nums">
            {Math.round(camera.zoom * 100)}%
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t`Zoom in`}
            onClick={() =>
              setCamera((prev) => ({
                ...prev,
                zoom: Math.min(1.8, Number((prev.zoom + 0.1).toFixed(2))),
              }))
            }
          >
            <Plus className="size-3.5" />
          </Button>
          <div className="mx-0.5 h-4 w-px bg-border" />
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t`Fit view`}
            onClick={fitView}
          >
            <Maximize2 className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t`Auto-arrange`}
            onClick={handleTidy}
          >
            <Network className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant={showMinimap ? "secondary" : "ghost"}
            size="icon-xs"
            aria-label={t`Toggle minimap`}
            onClick={() => setShowMinimap((v) => !v)}
          >
            <MapIcon className="size-3.5" />
          </Button>
        </div>

        {/* Optional Minimap */}
        {showMinimap ? (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-16 left-4 z-20 h-28 w-44 overflow-hidden rounded-xl border border-border bg-card/90 p-2 shadow-sm"
          >
            <div className="relative h-full w-full">
              {graph.nodes.map((n) => (
                <div
                  key={n.id}
                  style={{
                    left: `${Math.max(0, Math.min(90, (n.x / 2000) * 100))}%`,
                    top: `${Math.max(0, Math.min(85, (n.y / 1200) * 100))}%`,
                  }}
                  className={cn(
                    "absolute h-2 w-4 rounded-xs",
                    selectedNodeId === n.id ? "bg-primary" : "bg-muted-foreground/50",
                  )}
                />
              ))}
            </div>
          </div>
        ) : null}

        {/* Bottom-center Floating Tool Dock (+ Add Node) */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-2xl border border-border bg-card/95 p-1.5 shadow-md backdrop-blur-sm"
        >
          <Button
            type="button"
            variant={tool === "select" ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label={t`Select tool`}
            onClick={() => setTool("select")}
          >
            <MousePointer2 className="size-4" />
          </Button>
          <Button
            type="button"
            variant={tool === "pan" ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label={t`Pan tool`}
            onClick={() => setTool("pan")}
          >
            <Hand className="size-4" />
          </Button>
          <div className="mx-0.5 h-5 w-px bg-border" />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t`Add sticky note`}
            onClick={() => addNode("note")}
          >
            <StickyNote className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t`Add shape`}
            onClick={() => addNode("shape")}
          >
            <Diamond className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t`Add text`}
            onClick={() => addNode("text")}
          >
            <Type className="size-4" />
          </Button>
          <Button
            type="button"
            variant={showSearch ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label={t`Search nodes`}
            onClick={() => setShowSearch((v) => !v)}
          >
            <Search className="size-4" />
          </Button>
          <div className="mx-0.5 h-5 w-px bg-border" />

          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button size="sm" className="h-8 gap-1.5 rounded-xl px-3 text-xs" />}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{t`Add node`}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="end" className="w-56">
              <DropdownMenuItem onClick={() => addNode("trigger")}>
                <Zap className="size-4" />
                <span>{t`Trigger`}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => addNode("agent")}>
                <Bot className="size-4" />
                <span>{t`Agent (Bot)`}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => addNode("llm")}>
                <Sparkles className="size-4" />
                <span>{t`Quick AI`}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => addNode("condition")}>
                <GitBranch className="size-4" />
                <span>{t`Condition (Yes / No)`}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => addNode("approval")}>
                <ShieldCheck className="size-4" />
                <span>{t`Human approval`}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => addNode("voice")}>
                <AudioLines className="size-4" />
                <span>{t`Voice (STT / TTS)`}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => addNode("account_action")}>
                <Building2 className="size-4" />
                <span>{t`Account / CRM action`}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => addNode("output")}>
                <Send className="size-4" />
                <span>{t`Output (WhatsApp / Email / Notify)`}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => addNode("media")}>
                <ImageIcon className="size-4" />
                <span>{t`Image`}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Node Search Popover */}
        {showSearch ? (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-20 left-1/2 z-30 w-72 -translate-x-1/2 rounded-2xl border border-border bg-popover p-2.5 shadow-lg"
          >
            <Input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t`Search node by name or prompt...`}
              className="h-8 text-xs"
            />
            {matchingSearchNodes.length > 0 ? (
              <div className="mt-2 max-h-40 space-y-1 overflow-auto">
                {matchingSearchNodes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      setSelectedNodeId(n.id);
                      setCamera((prev) => ({
                        ...prev,
                        x: Math.round(200 - n.x),
                        y: Math.round(140 - n.y),
                      }));
                      setShowSearch(false);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-start text-xs hover:bg-muted"
                  >
                    <span className="truncate font-medium">{n.label || n.kind}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">{n.id}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* History Drawer */}
        {showHistory ? (
          <aside
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-3 right-3 bottom-3 z-30 flex w-80 flex-col rounded-2xl border border-border bg-card shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t`Run history`}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t`Close history`}
                onClick={() => setShowHistory(false)}
              >
                <X className="size-3.5" />
              </Button>
            </div>
            <div className="flex-1 space-y-2 overflow-auto p-3">
              {runs.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">{t`No runs yet.`}</p>
              ) : (
                runs.map((run) => (
                  <div
                    key={run.id}
                    className="rounded-xl border border-border bg-muted/30 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px]",
                          run.status === "completed" && "border-success/50 text-success",
                          run.status === "failed" && "border-destructive/50 text-destructive",
                          run.status === "waiting_approval" && "border-warning/50 text-warning",
                        )}
                      >
                        {run.status}
                      </Badge>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {new Date(run.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {run.error ? <p className="mt-1.5 text-destructive">{run.error}</p> : null}
                    {run.steps && run.steps.length > 0 ? (
                      <div className="mt-2 space-y-1 border-t border-border/60 pt-1.5">
                        {run.steps.map((step) => (
                          <div
                            key={step.id}
                            className="flex items-center justify-between text-[11px]"
                          >
                            <span className="truncate font-mono text-muted-foreground">
                              {step.nodeId}
                            </span>
                            <span>{step.status}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
