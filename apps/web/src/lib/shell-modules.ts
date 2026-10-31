import type { SettingsSection, ShellOverlay } from "../pages/shell-overlay";

export type ShellModuleId = "accounts" | "sequences" | "signals" | "approvals";

export interface ShellModule {
  id: ShellModuleId;
  /** A page opens in the main pane; an overlay opens over it. */
  kind: "page" | "overlay";
  path?: string;
}

/** The work modules pinned under the bot roster, in order. The chat has no module of its own. */
export const SHELL_MODULES = [
  { id: "accounts", kind: "page", path: "/app/contas" },
  { id: "sequences", kind: "page", path: "/app/sequencias" },
  { id: "signals", kind: "page", path: "/app/sinais" },
  { id: "approvals", kind: "overlay" },
] as const satisfies readonly ShellModule[];

/**
 * The module a URL and an open overlay point at, or null for the chat. An open overlay wins:
 * Approvals is the confirmations section of Settings, and any other overlay marks no module.
 */
export function activeShellModule(pathname: string, overlay: ShellOverlay): ShellModuleId | null {
  if (overlay) {
    return overlay.kind === "settings" && overlay.section === "confirmations" ? "approvals" : null;
  }
  const page = SHELL_MODULES.find(
    (module) =>
      "path" in module && (pathname === module.path || pathname.startsWith(`${module.path}/`)),
  );
  return page?.id ?? null;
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
  | { kind: "settings"; section: SettingsSection };

/** What choosing a module does: open its page, or open the screen the app already has for it. */
export function moduleAction(id: ShellModuleId): ModuleAction {
  if (id === "approvals") return { kind: "settings", section: "confirmations" };
  const page = SHELL_MODULES.find((module) => module.id === id);
  return { kind: "navigate", path: page && "path" in page ? page.path : "/app" };
}
