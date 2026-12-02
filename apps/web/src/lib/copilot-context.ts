import { useEffect, useSyncExternalStore } from "react";

export type CopilotScreenContext = {
  /** Human-readable entity label currently open on screen (e.g. account, sequence, workflow name). */
  entityName?: string;
  /** Entity identifier when applicable. */
  entityId?: string;
  /** Short structured summary injected as private agent context so the copilot sees the active screen state. */
  summary?: string;
  /** Optional summary of active Discovery filters (forwarded via ThreadUiContext). */
  descobertaFiltersSummary?: string;
};

export type CopilotOpenRequest = {
  /** Optional prompt prefilled in the copilot input (or sent immediately when autoSend is true). */
  prompt?: string;
  /** When true, sends the prompt immediately once the drawer opens. */
  autoSend?: boolean;
};

type OpenListener = (request: CopilotOpenRequest) => void;

let currentContext: CopilotScreenContext | null = null;
const contextListeners = new Set<() => void>();
const openListeners = new Set<OpenListener>();

function emitContextChange() {
  for (const listener of contextListeners) listener();
}

export function setCopilotScreenContext(next: CopilotScreenContext | null): void {
  currentContext = next;
  emitContextChange();
}

export function getCopilotScreenContext(): CopilotScreenContext | null {
  return currentContext;
}

export function subscribeCopilotScreenContext(listener: () => void): () => void {
  contextListeners.add(listener);
  return () => {
    contextListeners.delete(listener);
  };
}

/** Opens the floating module copilot drawer from anywhere in the web app without leaving the current page. */
export function openModuleCopilot(request: CopilotOpenRequest = {}): void {
  for (const listener of openListeners) listener(request);
}

export function subscribeCopilotOpen(listener: OpenListener): () => void {
  openListeners.add(listener);
  return () => {
    openListeners.delete(listener);
  };
}

export function useCopilotScreenContextSnapshot(): CopilotScreenContext | null {
  return useSyncExternalStore(
    subscribeCopilotScreenContext,
    getCopilotScreenContext,
    getCopilotScreenContext,
  );
}

/** Registers active screen context for the floating copilot while a component is mounted. */
export function useRegisterCopilotContext(context: CopilotScreenContext | null): void {
  const entityId = context?.entityId;
  const entityName = context?.entityName;
  const summary = context?.summary;
  const descobertaFiltersSummary = context?.descobertaFiltersSummary;
  const hasContext = Boolean(
    context && (entityId || entityName || summary || descobertaFiltersSummary),
  );

  useEffect(() => {
    if (!hasContext) {
      setCopilotScreenContext(null);
      return;
    }
    setCopilotScreenContext({
      ...(entityId ? { entityId } : {}),
      ...(entityName ? { entityName } : {}),
      ...(summary ? { summary } : {}),
      ...(descobertaFiltersSummary ? { descobertaFiltersSummary } : {}),
    });
    return () => {
      setCopilotScreenContext(null);
    };
  }, [hasContext, entityId, entityName, summary, descobertaFiltersSummary]);
}
