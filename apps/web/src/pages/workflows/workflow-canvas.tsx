// Copiado do OpenBot (SHA 526becc), traduzido de SolidJS para React linha a linha onde possível:
// - packages/ui/src/features/workflows/WorkflowCanvas.tsx: DotGrid, onWheel (pan/zoom), zoomAround, fitView,
//   gestos pan/node/draw/erase, atalhos V/H/P, barra de ferramentas (wfn-hud-tools).
// - packages/ui/src/features/workflows/workflow-board.tsx: dragPort (ligar nós arrastando de uma porta), release
//   (soltar no vazio abre "Adicionar um nó conectado").
// Diferenças: sem presença, minimapa, versões e mídia; o grafo é o AutomationWorkflow.graph do Althius.
import type {
  AutomationStepStatus,
  PortRef,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeKind,
  WorkflowStroke,
} from "@althius/contracts";
import {
  ADD_GROUPS,
  type AlthiusWorkflowNode,
  althiusNodeKind,
  canLink,
  defaultAlthiusNodeConfig,
  dropKinds,
  ERASER_RADIUS,
  edgePath,
  INK_STEP,
  INK_WIDTH,
  inkPath,
  linkEdge,
  nodeSize,
  removeNode,
  touches,
  WORKFLOW_NODE_KINDS,
} from "@althius/contracts";
import { Button, Popover, PopoverContent, PopoverTrigger } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Eraser, Hand, Maximize, Minus, MousePointer2, Pen, Plus, StickyNote } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ALTHIUS_ADD_ITEMS, AlthiusNodeIcon, useAlthiusNodeLabels } from "./workflow-althius-node";
import {
  type Camera,
  clampWorkflowScale,
  dotGrid,
  WORKFLOW_FIT_MARGIN,
  WORKFLOW_PINCH_ZOOM_RATE,
  WORKFLOW_SNAP,
  WORKFLOW_WHEEL_PAN_SPEED,
  WORKFLOW_WHEEL_ZOOM_MAX,
  WORKFLOW_WHEEL_ZOOM_RATE,
  WORKFLOW_ZOOM_STEP,
  zoomAround,
} from "./workflow-camera";
import { KindIcon, useKindLabels, WorkflowCanvasNode } from "./workflow-canvas-node";
import { WorkflowStart } from "./workflow-start";
import { useTemplateTexts } from "./workflow-template-texts";
import { templateGraph, type WorkflowTemplate } from "./workflow-templates";
import "./workflow-canvas.css";
import "./workflow-start.css";

type Tool = "select" | "pan" | "draw";
type DrawMode = "pen" | "eraser";

type Gesture =
  | { kind: "pan"; start: Point; camera: Point; moved: boolean }
  | { kind: "node"; ids: { id: string; origin: Point }[]; start: Point; moved: boolean }
  | { kind: "draw"; stroke: WorkflowStroke; points: Point[] }
  | { kind: "erase"; last: Point }
  | { kind: "wire"; from: PortRef; start: Point; moved: boolean };

interface Point {
  x: number;
  y: number;
}

const DRAG_THRESHOLD = 4;
const ANNOTATIONS: readonly WorkflowNodeKind[] = ["note", "shape", "text"];

/** OpenBot colorVar: "ink" follows the text color; the note tones use fixed paper colors. */
export const colorVar = (color: WorkflowStroke["color"]) =>
  color === "ink"
    ? "var(--foreground)"
    : (
        {
          yellow: "#e0b400",
          orange: "#e07b00",
          red: "#d23c3c",
          pink: "#d2418c",
          blue: "#2f6fd6",
          teal: "#1d9a8a",
          green: "#3a9a45",
        } as const
      )[color];

const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

function DotGrid({ camera, id }: { camera: Camera; id: string }) {
  const grid = dotGrid(camera);
  const far = grid.quarter * 3;
  return (
    <svg className="wfc-dots" aria-hidden="true">
      <pattern
        id={id}
        x={grid.x}
        y={grid.y}
        width={grid.step}
        height={grid.step}
        patternUnits="userSpaceOnUse"
      >
        <circle cx={grid.quarter} cy={grid.quarter} r="1" />
        <g opacity={grid.minor}>
          <circle cx={far} cy={grid.quarter} r="1" />
          <circle cx={grid.quarter} cy={far} r="1" />
          <circle cx={far} cy={far} r="1" />
        </g>
      </pattern>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

export function WorkflowCanvas({
  graph,
  onChange,
  readOnly = false,
  onTemplate,
  fitKey = 0,
  runStatuses,
}: {
  graph: WorkflowGraph;
  onChange: (graph: WorkflowGraph) => void;
  /** W2e: status of each node in the last run (node id -> status), shown on the cards. */
  runStatuses?: Readonly<Record<string, AutomationStepStatus>>;
  readOnly?: boolean;
  /** A template was picked on the empty canvas (the editor names an untitled workflow after it). */
  onTemplate?: (template: WorkflowTemplate) => void;
  /** Changes when the parent replaced the whole graph (e.g. a company cadence): the view is fitted again. */
  fitKey?: number;
}) {
  const { t } = useLingui();
  const templateTexts = useTemplateTexts();
  const kindLabels = useKindLabels();
  const althiusLabels = useAlthiusNodeLabels();
  const dotsId = useId();
  const viewportRef = useRef<HTMLDivElement>(null);
  const [camera, setCamera] = useState<Camera>(() => ({
    x: graph.viewport?.x ?? 0,
    y: graph.viewport?.y ?? 0,
    scale: graph.viewport?.zoom ?? 1,
  }));
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  // The canvas owns the graph between props: a parent that echoes onChange late must not roll back edits.
  const graphRef = useRef(graph);
  const emitted = useRef(graph);
  if (graph !== emitted.current && graph !== graphRef.current) graphRef.current = graph;
  const [tool, setTool] = useState<Tool>("select");
  const [drawMode, setDrawMode] = useState<DrawMode>("pen");
  const [selection, setSelection] = useState<string[]>([]);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [sketch, setSketch] = useState<WorkflowStroke | null>(null);
  const [eraserAt, setEraserAt] = useState<Point | null>(null);
  const [wire, setWire] = useState<{ from: PortRef; to: Point } | null>(null);
  const [connecting, setConnecting] = useState<PortRef | null>(null);
  const [dropMenu, setDropMenu] = useState<{ from: PortRef; at: Point; screen: Point } | null>(
    null,
  );
  const [addOpen, setAddOpen] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const spaceHeld = useRef(false);
  const strokes = graph.strokes ?? [];

  const update = useCallback(
    (next: Partial<WorkflowGraph>) => {
      const merged = { ...graphRef.current, ...next };
      graphRef.current = merged;
      emitted.current = merged;
      onChange(merged);
    },
    [onChange],
  );

  const local = (event: { clientX: number; clientY: number }): Point => {
    const rect = viewportRef.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  };
  const toWorld = (point: Point, cam = cameraRef.current): Point => ({
    x: (point.x - cam.x) / cam.scale,
    y: (point.y - cam.y) / cam.scale,
  });

  // OpenBot onWheel: wheel pans, ctrl/⌘ + wheel (or pinch) zooms around the pointer.
  useEffect(() => {
    const area = viewportRef.current;
    if (!area) return;
    const onWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-wfc-scroll]")) return;
      event.preventDefault();
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? area.clientHeight
            : 1;
      const dx = event.deltaX * unit;
      const dy = event.deltaY * unit;
      const current = cameraRef.current;
      if (event.ctrlKey || event.metaKey) {
        const zoom = -dy * (event.ctrlKey ? WORKFLOW_PINCH_ZOOM_RATE : WORKFLOW_WHEEL_ZOOM_RATE);
        const step = Math.max(-WORKFLOW_WHEEL_ZOOM_MAX, Math.min(WORKFLOW_WHEEL_ZOOM_MAX, zoom));
        setCamera(zoomAround(current, current.scale * Math.exp(step), local(event)));
        return;
      }
      setCamera({
        x: current.x - dx * WORKFLOW_WHEEL_PAN_SPEED,
        y: current.y - dy * WORKFLOW_WHEEL_PAN_SPEED,
        scale: current.scale,
      });
    };
    area.addEventListener("wheel", onWheel, { passive: false });
    return () => area.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = (factor: number) => {
    const area = viewportRef.current;
    const center = { x: (area?.clientWidth ?? 0) / 2, y: (area?.clientHeight ?? 0) / 2 };
    setCamera((current) => zoomAround(current, current.scale * factor, center));
  };

  const fitView = useCallback(() => {
    const area = viewportRef.current;
    const current = graphRef.current;
    if (!area) return;
    const boxes = [
      ...current.nodes.map((node) => ({ x: node.x, y: node.y, ...nodeSize(node) })),
      ...(current.strokes ?? [])
        .filter((stroke) => stroke.points.length > 0)
        .map((stroke) => {
          const xs = stroke.points.map((point) => point.x);
          const ys = stroke.points.map((point) => point.y);
          return {
            x: Math.min(...xs),
            y: Math.min(...ys),
            width: Math.max(...xs) - Math.min(...xs),
            height: Math.max(...ys) - Math.min(...ys),
          };
        }),
    ];
    if (boxes.length === 0) {
      setCamera({ x: 0, y: 0, scale: 1 });
      return;
    }
    const left = Math.min(...boxes.map((box) => box.x));
    const top = Math.min(...boxes.map((box) => box.y));
    const right = Math.max(...boxes.map((box) => box.x + box.width));
    const bottom = Math.max(...boxes.map((box) => box.y + box.height));
    const scale = clampWorkflowScale(
      Math.min(
        (area.clientWidth - WORKFLOW_FIT_MARGIN * 2) / Math.max(1, right - left),
        (area.clientHeight - WORKFLOW_FIT_MARGIN * 2) / Math.max(1, bottom - top),
        1,
      ),
    );
    setCamera({
      scale,
      x: (area.clientWidth - (right - left) * scale) / 2 - left * scale,
      y: (area.clientHeight - (bottom - top) * scale) / 2 - top * scale,
    });
  }, []);

  // Keep the saved viewport in step with the camera (the graph stores it, like OpenBot).
  useEffect(() => {
    const saved = graphRef.current.viewport;
    if (saved && saved.x === camera.x && saved.y === camera.y && saved.zoom === camera.scale)
      return;
    const timer = window.setTimeout(() => {
      update({ viewport: { x: camera.x, y: camera.y, zoom: camera.scale } });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [camera, update]);

  const addNode = (
    kind: WorkflowNodeKind,
    at?: Point,
    connect?: PortRef,
    config?: Record<string, unknown>,
  ): WorkflowNode => {
    const area = viewportRef.current;
    const center =
      at ?? toWorld({ x: (area?.clientWidth ?? 800) / 2, y: (area?.clientHeight ?? 600) / 2 });
    const size = nodeSize({ kind });
    let x = Math.round((center.x - (connect ? 0 : size.width / 2)) / WORKFLOW_SNAP) * WORKFLOW_SNAP;
    let y = Math.round((center.y - size.height / 2) / WORKFLOW_SNAP) * WORKFLOW_SNAP;
    // Added from the menu (no drop point): step to the right of the rightmost node instead of stacking on it.
    const existing = graphRef.current.nodes;
    if (!at && !connect && existing.length > 0) {
      const rightOf = (other: WorkflowNode) => other.x + nodeSize(other).width;
      const anchor = existing.reduce((best, other) =>
        rightOf(other) >= rightOf(best) ? other : best,
      );
      x = Math.round((rightOf(anchor) + 80) / WORKFLOW_SNAP) * WORKFLOW_SNAP;
      y = anchor.y;
    }
    const node: WorkflowNode = {
      id: newId(kind),
      kind,
      x,
      y,
      config: config ?? (kind === "trigger" ? { triggerKind: "manual" } : {}),
    };
    if (connect && connect.side === "in")
      node.x = Math.round((center.x - size.width) / WORKFLOW_SNAP) * WORKFLOW_SNAP;
    const next: WorkflowGraph = { ...graphRef.current, nodes: [...graphRef.current.nodes, node] };
    if (connect) {
      const port: PortRef = {
        node: node.id,
        side: connect.side === "out" ? "in" : "out",
        type: connect.type,
      };
      if (canLink(next, connect, port)) next.edges = [...next.edges, linkEdge(connect, port)];
    }
    update(next);
    setSelection([node.id]);
    if (!at && !connect) {
      const area = viewportRef.current;
      const cam = cameraRef.current;
      const screenRight = (node.x + size.width) * cam.scale + cam.x;
      const screenLeft = node.x * cam.scale + cam.x;
      if (area && (screenRight > area.clientWidth - 24 || screenLeft < 24)) {
        window.requestAnimationFrame(() => fitViewRef.current?.());
      }
    }
    return node;
  };

  const addAlthiusNode = (althius: AlthiusWorkflowNode) =>
    addNode(althiusNodeKind(althius), undefined, undefined, defaultAlthiusNodeConfig(althius));

  const eraseAlong = (from: Point, to: Point) => {
    const list = graphRef.current.strokes ?? [];
    const kept = list.filter(
      (stroke) =>
        !touches(stroke, to, ERASER_RADIUS / cameraRef.current.scale) &&
        !touches(stroke, from, ERASER_RADIUS / cameraRef.current.scale),
    );
    if (kept.length !== list.length) update({ strokes: kept });
  };

  const portAt = (clientX: number, clientY: number): PortRef | null => {
    const hit = document.elementFromPoint(clientX, clientY);
    const element =
      hit instanceof Element ? hit.closest<HTMLElement>("[data-wfc-port-node]") : null;
    if (!element) return null;
    const side = element.dataset.wfcPortSide === "in" ? "in" : "out";
    const branch = element.dataset.wfcPortBranch as PortRef["branch"] | undefined;
    return {
      node: element.dataset.wfcPortNode ?? "",
      side,
      type: (element.dataset.wfcPortType as PortRef["type"]) ?? "text",
      ...(branch ? { branch } : {}),
    };
  };

  const onPortPointerDown = (port: PortRef, event: React.PointerEvent) => {
    if (event.button !== 0 || readOnly) return;
    event.stopPropagation();
    const start = { x: event.clientX, y: event.clientY };
    gesture.current = { kind: "wire", from: port, start, moved: false };
    listenWindow();
  };

  const onPortClick = (port: PortRef) => {
    if (readOnly) return;
    if (!connecting) {
      setConnecting(port);
      return;
    }
    if (canLink(graphRef.current, connecting, port)) {
      update({ edges: [...graphRef.current.edges, linkEdge(connecting, port)] });
    }
    setConnecting(null);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest("[data-wfc-portal]")) return;
    // React bubbles events from portals (a node's dropdown menu) through the canvas; only the canvas's own DOM counts.
    if (event.target instanceof Node && !event.currentTarget.contains(event.target)) return;
    if ((event.button !== 0 && event.button !== 1) || !(event.target instanceof Element)) return;
    const target = event.target;
    const start = local(event);
    setDropMenu(null);
    if (event.button === 1 || spaceHeld.current || tool === "pan") {
      event.preventDefault();
      gesture.current = { kind: "pan", start, camera: { x: camera.x, y: camera.y }, moved: false };
      viewportRef.current?.setAttribute("data-panning", "");
      listenWindow();
      return;
    }
    if (readOnly) return;
    if (tool === "draw") {
      event.preventDefault();
      const at = toWorld(start);
      if (drawMode === "eraser") {
        gesture.current = { kind: "erase", last: at };
        eraseAlong(at, at);
      } else {
        const stroke: WorkflowStroke = {
          id: newId("ink"),
          brush: "pen",
          color: "ink",
          width: INK_WIDTH.pen / camera.scale,
          points: [at],
        };
        gesture.current = { kind: "draw", stroke, points: [at] };
        setSketch(stroke);
      }
      listenWindow();
      return;
    }
    const nodeElement = target.closest<HTMLElement>("[data-node-id]");
    if (nodeElement && !target.closest("[data-wfc-no-drag], [data-wfc-port-node]")) {
      const id = nodeElement.dataset.nodeId ?? "";
      setSelection([id]);
      setSelectedEdge(null);
      const node = graph.nodes.find((candidate) => candidate.id === id);
      if (!node || node.locked) return;
      gesture.current = {
        kind: "node",
        ids: [{ id, origin: { x: node.x, y: node.y } }],
        start,
        moved: false,
      };
      listenWindow();
      return;
    }
    if (!nodeElement) {
      setSelection([]);
      setSelectedEdge(null);
      setConnecting(null);
      gesture.current = { kind: "pan", start, camera: { x: camera.x, y: camera.y }, moved: false };
      listenWindow();
    }
  };

  const onMove = useCallback((event: PointerEvent) => {
    const current = gesture.current;
    if (!current) return;
    if (current.kind === "pan") {
      const now = local(event);
      const dx = now.x - current.start.x;
      const dy = now.y - current.start.y;
      setCamera((cam) => ({ ...cam, x: current.camera.x + dx, y: current.camera.y + dy }));
      return;
    }
    if (current.kind === "node") {
      const scale = cameraRef.current.scale;
      const dx = (event.clientX - current.start.x) / scale;
      const dy = (event.clientY - current.start.y) / scale;
      if (!current.moved && Math.hypot(dx, dy) * scale < DRAG_THRESHOLD) return;
      current.moved = true;
      viewportRef.current?.setAttribute("data-dragging", "");
      const moves = new Map(
        current.ids.map(({ id, origin }) => [
          id,
          {
            x: Math.round((origin.x + dx) / WORKFLOW_SNAP) * WORKFLOW_SNAP,
            y: Math.round((origin.y + dy) / WORKFLOW_SNAP) * WORKFLOW_SNAP,
          },
        ]),
      );
      update({
        nodes: graphRef.current.nodes.map((node) => {
          const at = moves.get(node.id);
          return at ? { ...node, x: at.x, y: at.y } : node;
        }),
      });
      return;
    }
    if (current.kind === "draw") {
      const at = toWorld(local(event));
      const last = current.points.at(-1);
      if (last && Math.hypot(at.x - last.x, at.y - last.y) < INK_STEP / cameraRef.current.scale)
        return;
      current.points.push(at);
      setSketch({ ...current.stroke, points: [...current.points] });
      return;
    }
    if (current.kind === "erase") {
      const at = toWorld(local(event));
      eraseAlong(current.last, at);
      current.last = at;
      setEraserAt(local(event));
      return;
    }
    if (current.kind === "wire") {
      if (
        !current.moved &&
        Math.hypot(event.clientX - current.start.x, event.clientY - current.start.y) <
          DRAG_THRESHOLD
      )
        return;
      current.moved = true;
      setConnecting(current.from);
      setWire({ from: current.from, to: toWorld(local(event)) });
    }
  }, []);

  const onUp = useCallback((event: PointerEvent) => {
    const current = gesture.current;
    gesture.current = null;
    unlistenWindow();
    viewportRef.current?.removeAttribute("data-panning");
    viewportRef.current?.removeAttribute("data-dragging");
    if (!current) return;
    if (current.kind === "draw") {
      setSketch((line) => {
        if (line) update({ strokes: [...(graphRef.current.strokes ?? []), line] });
        return null;
      });
      return;
    }
    if (current.kind === "erase") {
      setEraserAt(null);
      return;
    }
    if (current.kind === "wire") {
      setWire(null);
      if (!current.moved) return;
      const target = portAt(event.clientX, event.clientY);
      if (target && canLink(graphRef.current, current.from, target)) {
        update({ edges: [...graphRef.current.edges, linkEdge(current.from, target)] });
        setConnecting(null);
        return;
      }
      // OpenBot release: dropping a wire on empty canvas offers a node already connected to it.
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      const onNode = hit instanceof Element && hit.closest("[data-node-id]");
      if (!target && !onNode && dropKinds(current.from, WORKFLOW_NODE_KINDS).length > 0) {
        setDropMenu({ from: current.from, at: toWorld(local(event)), screen: local(event) });
        return;
      }
      setConnecting(null);
    }
  }, []);

  const listeners = useRef(false);
  const listenWindow = () => {
    if (listeners.current) return;
    listeners.current = true;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };
  const unlistenWindow = () => {
    listeners.current = false;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
  };
  useEffect(() => unlistenWindow, []);

  const deleteSelection = useCallback(() => {
    if (readOnly) return;
    if (selectedEdge) {
      update({ edges: graphRef.current.edges.filter((edge) => edge.id !== selectedEdge) });
      setSelectedEdge(null);
      return;
    }
    if (selection.length === 0) return;
    let next = graphRef.current;
    for (const id of selection) next = removeNode(next, id);
    update(next);
    setSelection([]);
  }, [readOnly, selectedEdge, selection, update]);

  // A graph that arrives with nodes but no saved view (a template picked on the list) opens fitted to the screen.
  const fittedOnOpen = useRef(false);
  useEffect(() => {
    if (fittedOnOpen.current) return;
    fittedOnOpen.current = true;
    if (!graphRef.current.viewport && graphRef.current.nodes.length > 0) fitView();
  }, [fitView]);

  const fitViewRef = useRef<(() => void) | null>(null);
  fitViewRef.current = fitView;
  const lastFitKey = useRef(fitKey);
  useEffect(() => {
    if (fitKey === lastFitKey.current) return;
    lastFitKey.current = fitKey;
    window.requestAnimationFrame(() => fitView());
  }, [fitKey, fitView]);

  // OpenBot shortcuts: V select, H pan, P draw, N note; Delete removes; Escape cancels a wire.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("input, textarea, [contenteditable=true]"))
        return;
      if (event.code === "Space") {
        spaceHeld.current = event.type === "keydown";
        return;
      }
      if (event.type !== "keydown" || event.ctrlKey || event.metaKey) return;
      if (event.key === "v" || event.key === "V") setTool("select");
      else if (event.key === "h" || event.key === "H") setTool("pan");
      else if (event.key === "p" || event.key === "P") setTool("draw");
      else if ((event.key === "n" || event.key === "N") && !readOnly) addNode("note");
      else if (event.key === "Delete" || event.key === "Backspace") deleteSelection();
      else if (event.key === "Escape") {
        setConnecting(null);
        setDropMenu(null);
      } else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, [deleteSelection, readOnly]);

  const portPoint = (nodeId: string, side: PortRef["side"]): Point => {
    const node = graph.nodes.find((candidate) => candidate.id === nodeId);
    if (!node) return { x: 0, y: 0 };
    const size = nodeSize(node);
    // The card grows with its content, so the wire meets the middle of the rendered card, not of a guessed height.
    const card = viewportRef.current?.querySelector<HTMLElement>(
      `[data-node-id="${CSS.escape(nodeId)}"] .wfc-card`,
    );
    const height = card ? card.offsetHeight : size.height;
    const width = card ? card.offsetWidth : size.width;
    return { x: side === "out" ? node.x + width : node.x, y: node.y + height / 2 };
  };

  const portState = (port: PortRef): "armed" | "target" | "none" => {
    if (!connecting) return "none";
    if (
      connecting.node === port.node &&
      connecting.side === port.side &&
      (connecting.branch ?? null) === (port.branch ?? null)
    )
      return "armed";
    return canLink(graph, connecting, port) ? "target" : "none";
  };

  const groups = ADD_GROUPS.map((group) => ({
    ...group,
    label: {
      inputs: t`Inputs`,
      steps: t`Steps`,
      flow: t`Flow`,
      althius: t`Sales`,
    }[group.group],
  }));

  const addMenuList = (
    kinds: readonly WorkflowNodeKind[] | null,
    onPick: (kind: WorkflowNodeKind) => void,
  ) => (
    <div className="grid gap-2 p-1" data-wfc-scroll>
      {groups.map((group) => {
        const items = group.kinds.filter((kind) => kinds === null || kinds.includes(kind));
        if (items.length === 0) return null;
        return (
          <fieldset key={group.group} aria-label={group.label} className="grid gap-0.5">
            <legend className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
              {group.label}
            </legend>
            {items.map((kind) => (
              <button
                key={kind}
                type="button"
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-[13px] hover:bg-accent"
                onClick={() => onPick(kind)}
              >
                <KindIcon kind={kind} className="size-4 text-muted-foreground" />
                <span>{kindLabels[kind]}</span>
              </button>
            ))}
            {group.group === "althius" && kinds === null
              ? ALTHIUS_ADD_ITEMS.map((althius) => (
                  <button
                    key={`althius-${althius}`}
                    type="button"
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-[13px] hover:bg-accent"
                    data-testid={`workflow-add-${althius}`}
                    onClick={() => addAlthiusNode(althius)}
                  >
                    <AlthiusNodeIcon kind={althius} className="size-4 text-muted-foreground" />
                    <span>{althiusLabels[althius]}</span>
                  </button>
                ))
              : null}
          </fieldset>
        );
      })}
    </div>
  );

  const worldTransform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`;
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const edges: readonly WorkflowEdge[] = graph.edges.filter(
    (edge) => nodeById.has(edge.from) && nodeById.has(edge.to),
  );

  return (
    <div
      ref={viewportRef}
      className="wfc-viewport bg-background"
      data-space={tool === "pan" ? "" : undefined}
      data-connecting={connecting ? "" : undefined}
      data-testid="workflow-canvas"
      onPointerDown={onPointerDown}
    >
      <DotGrid camera={camera} id={dotsId} />

      <svg className="wfc-ink" aria-hidden="true" style={{ transform: worldTransform }}>
        {[...strokes, ...(sketch ? [sketch] : [])].map((stroke) => (
          <path
            key={stroke.id}
            className="wfc-ink-line"
            d={inkPath(stroke.points)}
            strokeWidth={stroke.width}
            data-brush={stroke.brush}
            style={{ "--wfc-ink": colorVar(stroke.color) } as React.CSSProperties}
          />
        ))}
      </svg>
      {eraserAt ? (
        <span className="wfc-eraser" style={{ left: eraserAt.x, top: eraserAt.y }} />
      ) : null}

      {/* OpenBot WorkflowStart: an empty canvas offers the templates first. */}
      {!readOnly && graph.nodes.length === 0 ? (
        <WorkflowStart
          onTemplate={(template) => {
            update(templateGraph(template, templateTexts));
            onTemplate?.(template);
            window.requestAnimationFrame(() => fitView());
          }}
          onBlank={() => addNode("trigger")}
        />
      ) : null}

      <svg className="wfc-edges" style={{ transform: worldTransform }}>
        {edges.map((edge) => {
          const from = portPoint(edge.from, "out");
          const to = portPoint(edge.to, "in");
          const d = edgePath(from, to);
          return (
            <g
              key={edge.id}
              className="wfc-edge"
              data-selected={selectedEdge === edge.id ? "" : undefined}
              data-branch={edge.branch ?? undefined}
            >
              <path
                className="wfc-edge-hit"
                d={d}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  setSelectedEdge(edge.id);
                  setSelection([]);
                }}
              />
              <path className="wfc-edge-line" d={d} />
            </g>
          );
        })}
        {wire ? (
          <path
            className="wfc-edge-draft"
            d={edgePath(portPoint(wire.from.node, wire.from.side), wire.to)}
          />
        ) : null}
      </svg>

      <div className="wfc-world" style={{ transform: worldTransform }}>
        {graph.nodes
          .filter((node) => !ANNOTATIONS.includes(node.kind))
          .map((node) => (
            <WorkflowCanvasNode
              key={node.id}
              node={node}
              selected={selection.includes(node.id)}
              connecting={connecting}
              portState={portState}
              runStatus={runStatuses?.[node.id]}
              onPortPointerDown={onPortPointerDown}
              onPortClick={onPortClick}
              onConfig={(patch) =>
                update({
                  nodes: graphRef.current.nodes.map((candidate) =>
                    candidate.id === node.id
                      ? { ...candidate, config: { ...candidate.config, ...patch } }
                      : candidate,
                  ),
                })
              }
              onDelete={() => update(removeNode(graphRef.current, node.id))}
            />
          ))}
        {graph.nodes
          .filter((node) => ANNOTATIONS.includes(node.kind))
          .map((node) => (
            <WorkflowCanvasNode
              key={node.id}
              node={node}
              selected={selection.includes(node.id)}
              connecting={connecting}
              portState={portState}
              runStatus={runStatuses?.[node.id]}
              onPortPointerDown={onPortPointerDown}
              onPortClick={onPortClick}
              onConfig={(patch) =>
                update({
                  nodes: graphRef.current.nodes.map((candidate) =>
                    candidate.id === node.id
                      ? { ...candidate, config: { ...candidate.config, ...patch } }
                      : candidate,
                  ),
                })
              }
              onDelete={() => update(removeNode(graphRef.current, node.id))}
            />
          ))}
      </div>

      {dropMenu ? (
        <div
          className="wfc-hud z-10 block"
          data-wfc-portal
          data-testid="workflow-drop-menu"
          style={{ left: dropMenu.screen.x, top: dropMenu.screen.y }}
          role="menu"
          aria-label={t`Add a connected node`}
        >
          {addMenuList(dropKinds(dropMenu.from, WORKFLOW_NODE_KINDS), (kind) => {
            addNode(kind, dropMenu.at, dropMenu.from);
            setDropMenu(null);
            setConnecting(null);
          })}
        </div>
      ) : null}

      <div
        className="wfc-hud wfc-hud-tools"
        role="toolbar"
        aria-label={t`Canvas tools`}
        data-wfc-portal
      >
        <Button
          type="button"
          size="icon-sm"
          variant={tool === "select" ? "secondary" : "ghost"}
          aria-label={t`Select`}
          aria-pressed={tool === "select"}
          onClick={() => setTool("select")}
        >
          <MousePointer2 aria-hidden="true" />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant={tool === "pan" ? "secondary" : "ghost"}
          aria-label={t`Pan`}
          aria-pressed={tool === "pan"}
          onClick={() => setTool("pan")}
        >
          <Hand aria-hidden="true" />
        </Button>
        <span className="wfc-hud-separator" aria-hidden="true" />
        <Button
          type="button"
          size="icon-sm"
          variant={tool === "draw" && drawMode === "pen" ? "secondary" : "ghost"}
          aria-label={t`Draw`}
          aria-pressed={tool === "draw" && drawMode === "pen"}
          onClick={() => {
            setTool("draw");
            setDrawMode("pen");
          }}
        >
          <Pen aria-hidden="true" />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant={tool === "draw" && drawMode === "eraser" ? "secondary" : "ghost"}
          aria-label={t`Eraser`}
          aria-pressed={tool === "draw" && drawMode === "eraser"}
          onClick={() => {
            setTool("draw");
            setDrawMode("eraser");
          }}
        >
          <Eraser aria-hidden="true" />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={t`Sticky note`}
          disabled={readOnly}
          onClick={() => addNode("note")}
        >
          <StickyNote aria-hidden="true" />
        </Button>
        <span className="wfc-hud-separator" aria-hidden="true" />
        <Popover open={addOpen} onOpenChange={setAddOpen}>
          <PopoverTrigger
            render={
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={readOnly}
                data-testid="workflow-add-node"
              />
            }
          >
            <Plus aria-hidden="true" />
            {t`Add node`}
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="center"
            sideOffset={8}
            className="w-56 p-1"
            data-wfc-portal
          >
            {addMenuList(null, (kind) => {
              addNode(kind);
              setAddOpen(false);
            })}
          </PopoverContent>
        </Popover>
      </div>

      <div className="wfc-hud wfc-hud-zoom" data-wfc-portal>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={t`Zoom out`}
          onClick={() => zoomBy(1 / WORKFLOW_ZOOM_STEP)}
        >
          <Minus aria-hidden="true" />
        </Button>
        <span className="min-w-10 text-center text-[12px] tabular-nums text-muted-foreground">
          {Math.round(camera.scale * 100)}%
        </span>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={t`Zoom in`}
          onClick={() => zoomBy(WORKFLOW_ZOOM_STEP)}
        >
          <Plus aria-hidden="true" />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={t`Fit to screen`}
          onClick={fitView}
        >
          <Maximize aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
