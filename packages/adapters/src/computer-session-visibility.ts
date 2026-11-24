import type { ComputerExecutionState, ComputerMode } from "@althius/contracts";

/**
 * Architectural isolation boundary: each execution operates on at most one scoped
 * ComputerRef guarded by a per-bot execution lease. Never imply global control over
 * all open user devices, windows, or browser sessions.
 */
export const COMPUTER_LEASE_SCOPE = "single_run_lease" as const;

export type ComputerLeaseScope = typeof COMPUTER_LEASE_SCOPE;

export interface ComputerSessionTabContext {
  url?: string;
  title?: string;
  activeWindow?: string;
}

export interface ComputerSessionSummary {
  computerId: string;
  botId: string;
  mode: ComputerMode;
  kind: string;
  computerState: string;
  executionState: ComputerExecutionState;
  leaseScope: ComputerLeaseScope;
  leaseActive: boolean;
  controlHolder: string;
  takeoverHeld: boolean;
  busyBotName?: string | null;
  session?: ComputerSessionTabContext;
  statusMessage: string;
}

export interface ClassifyComputerExecutionInput {
  state: string | null | undefined;
  maintenanceId?: string | null;
  controlHolder?: string | null;
  takeoverRequested?: boolean;
  heldForTakeover?: boolean;
  busyBotName?: string | null;
}

export function classifyComputerExecutionState(
  input: ClassifyComputerExecutionInput,
): ComputerExecutionState {
  if (input.maintenanceId || input.state === "booting") return "booting";
  if (input.state === "quarantined" || input.state === "error") return "error";
  if (input.heldForTakeover || input.takeoverRequested || input.controlHolder === "user") {
    return "takeover";
  }
  if (input.busyBotName) return "busy";
  if (input.state === "running" || input.state === "suspending") return "ready";
  return "offline";
}

export function describeComputerStateMessage(input: {
  executionState: ComputerExecutionState;
  kind?: string | null;
  mode?: ComputerMode;
  busyBotName?: string | null;
  maintenance?: boolean;
  computerState?: string | null;
}): string {
  switch (input.executionState) {
    case "busy":
      return input.busyBotName
        ? `Computer is busy: ${input.busyBotName} currently holds the execution lease. Wait for that run to finish and release the lease before taking control.`
        : "Computer is busy with another active execution lease or maintenance. This run will wait until the lease is released.";
    case "booting":
      return input.maintenance
        ? "Computer is updating or under maintenance. Screen and browser tools will become available once it finishes starting."
        : "Computer is booting up. Screen and browser tools will continue automatically once startup completes.";
    case "takeover":
      return "Computer screen is under user takeover. Automated browser and screen actions are paused while you hold control; file and shell tools remain available, and automation resumes once you hand control back.";
    case "offline":
      if (input.kind === "desktop") {
        return "Computer is offline. Open or reconnect the desktop app so this bot can use its leased session.";
      }
      return input.computerState === "suspended"
        ? "Computer is suspended (offline). It will wake automatically when a computer or browser step starts, or you can boot it manually."
        : "Computer is offline (stopped). It will start automatically when a computer or browser step runs, or you can boot it manually.";
    case "error":
      return "Computer is in an error or recovery state and must be recovered or reset before browser or screen tools can run.";
    case "ready":
      return input.mode === "team"
        ? "Computer is ready (Team Computer, single-execution lease for this bot's screen and active browser tab only)."
        : "Computer is ready (single-execution lease scoped to this bot's computer and active browser tab only).";
  }
}

export function buildComputerSessionSummary(input: {
  computerId: string;
  botId: string;
  mode: ComputerMode;
  kind: string;
  state: string | null | undefined;
  maintenanceId?: string | null;
  controlHolder?: string | null;
  takeoverRequested?: boolean;
  heldForTakeover?: boolean;
  leaseActive?: boolean;
  busyBotName?: string | null;
  session?: ComputerSessionTabContext;
}): ComputerSessionSummary {
  const executionState = classifyComputerExecutionState({
    state: input.state,
    maintenanceId: input.maintenanceId,
    controlHolder: input.controlHolder,
    takeoverRequested: input.takeoverRequested,
    heldForTakeover: input.heldForTakeover,
    busyBotName: input.busyBotName,
  });
  const session =
    input.session && (input.session.url || input.session.title || input.session.activeWindow)
      ? {
          ...(input.session.url ? { url: input.session.url } : {}),
          ...(input.session.title ? { title: input.session.title } : {}),
          ...(input.session.activeWindow ? { activeWindow: input.session.activeWindow } : {}),
        }
      : undefined;
  return {
    computerId: input.computerId,
    botId: input.botId,
    mode: input.mode,
    kind: input.kind,
    computerState: input.state ?? "stopped",
    executionState,
    leaseScope: COMPUTER_LEASE_SCOPE,
    leaseActive: Boolean(input.leaseActive),
    controlHolder: input.controlHolder ?? "none",
    takeoverHeld: executionState === "takeover",
    ...(input.busyBotName !== undefined ? { busyBotName: input.busyBotName } : {}),
    ...(session ? { session } : {}),
    statusMessage: describeComputerStateMessage({
      executionState,
      kind: input.kind,
      mode: input.mode,
      busyBotName: input.busyBotName,
      maintenance: Boolean(input.maintenanceId),
      computerState: input.state,
    }),
  };
}

/**
 * Runtime guidance keeping computer/session reporting accurate and honest about the
 * single-ComputerRef execution lease boundary.
 */
export function computerSessionScopeInstruction(input: {
  computerId: string;
  mode: ComputerMode;
  kind: string;
  state: string;
  heldForTakeover: boolean;
  maintenance?: boolean;
}): string {
  const executionState = classifyComputerExecutionState({
    state: input.state,
    maintenanceId: input.maintenance ? "maintenance" : null,
    heldForTakeover: input.heldForTakeover,
  });
  const modeLabel = input.mode === "team" ? "team" : "dedicated";
  return [
    `Execution computer context: id=${input.computerId}, mode=${modeLabel}, kind=${input.kind}, state=${executionState}, scope=${COMPUTER_LEASE_SCOPE}.`,
    "This run only holds a single-execution lease for this bot's own ComputerRef and its active browser tab/window.",
    "Never claim control over all of the user's open computers, devices, or browser sessions outside this leased computer.",
    "When a computer or browser step is blocked because the computer is busy, offline, booting, or under user takeover, report the exact computer, active tab/window when known, and current execution state plainly.",
  ].join(" ");
}
