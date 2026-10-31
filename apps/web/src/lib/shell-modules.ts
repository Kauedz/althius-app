import type { SettingsSection, ShellOverlay } from "../pages/shell-overlay";

export type ShellModuleId =
  | "accounts"
  | "sequences"
  | "agents"
  | "signals"
  | "approvals"
  | "connections"
  | "settings";

export interface ShellModule {
  id: ShellModuleId;
  /** A page opens in the main pane; an overlay opens over it. */
  kind: "page" | "overlay";
  path?: string;
}

/** The sidebar menu, in order. Agentes is the chat, as the app has always shown it. */
export const SHELL_MODULES = [
  { id: "accounts", kind: "page", path: "/app/contas" },
  { id: "sequences", kind: "page", path: "/app/sequencias" },
  { id: "agents", kind: "page", path: "/app" },
  { id: "signals", kind: "page", path: "/app/sinais" },
  { id: "approvals", kind: "overlay" },
  { id: "connections", kind: "overlay" },
  { id: "settings", kind: "overlay" },
] as const satisfies readonly ShellModule[];

function overlayModule(overlay: ShellOverlay): ShellModuleId | null {
  if (overlay?.kind === "integrations") return "connections";
  if (overlay?.kind === "settings") {
    return overlay.section === "confirmations" ? "approvals" : "settings";
  }
  return null;
}

/** The module a URL and an open overlay point at; an overlay wins, and any other `/app` path is the chat. */
export function activeShellModule(pathname: string, overlay: ShellOverlay): ShellModuleId {
  const fromOverlay = overlayModule(overlay);
  if (fromOverlay) return fromOverlay;
  const page = SHELL_MODULES.find(
    (module) =>
      module.id !== "agents" &&
      "path" in module &&
      (pathname === module.path || pathname.startsWith(`${module.path}/`)),
  );
  return page?.id ?? "agents";
}

export type ShellPageModuleId = "accounts" | "sequences" | "signals";

/** The new page module a route opens, if any; an open overlay is not considered. */
export function routeModulePage(pathname: string): ShellPageModuleId | null {
  const module = activeShellModule(pathname, null);
  return module === "accounts" || module === "sequences" || module === "signals" ? module : null;
}

/** Keeps an automatic redirect, such as "open the first bot", quiet while a module page is open. */
export function suspendOnModulePage(
  redirect: (path: string) => void,
  onModulePage: () => boolean,
): (path: string) => void {
  return (path) => {
    if (!onModulePage()) redirect(path);
  };
}

export type ModuleAction =
  | { kind: "navigate"; path: string }
  | { kind: "settings"; section: SettingsSection }
  | { kind: "integrations" };

/** What choosing a module does: open its page, or open the screen the app already has for it. */
export function moduleAction(id: ShellModuleId, context: { agentsRoute: string }): ModuleAction {
  if (id === "agents") return { kind: "navigate", path: context.agentsRoute };
  if (id === "approvals") return { kind: "settings", section: "confirmations" };
  if (id === "connections") return { kind: "integrations" };
  if (id === "settings") return { kind: "settings", section: "general" };
  const page = SHELL_MODULES.find((module) => module.id === id);
  return { kind: "navigate", path: page && "path" in page ? page.path : "/app" };
}
