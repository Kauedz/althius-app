import type { SettingsSection, ShellOverlay } from "../pages/shell-overlay";

export type ShellModuleId =
  | "accounts"
  | "hub"
  | "sequences"
  | "signals"
  | "marketing"
  | "approvals";

export interface ShellModule {
  id: ShellModuleId;
  /** A page opens in the main pane; an overlay opens over it. */
  kind: "page" | "overlay";
  path?: string;
}

export const MARKETING_SHELL_MODULE = {
  id: "marketing",
  kind: "page",
  path: "/app/marketing",
} as const satisfies ShellModule;

/** The work modules pinned under the bot roster, in order. The chat has no module of its own. */
export const SHELL_MODULES = [
  { id: "accounts", kind: "page", path: "/app/contas" },
  { id: "hub", kind: "page", path: "/app/hub" },
  { id: "sequences", kind: "page", path: "/app/sequencias" },
  { id: "signals", kind: "page", path: "/app/sinais" },
  { id: "approvals", kind: "page", path: "/app/aprovacoes" },
] as const satisfies readonly ShellModule[];

const ALL_SHELL_MODULES: readonly ShellModule[] = [
  SHELL_MODULES[0],
  SHELL_MODULES[1],
  SHELL_MODULES[2],
  SHELL_MODULES[3],
  MARKETING_SHELL_MODULE,
  SHELL_MODULES[4],
];

/** Modules currently enabled for this workspace in display order. */
export function visibleShellModules(marketingEnabled = false): readonly ShellModule[] {
  return marketingEnabled ? ALL_SHELL_MODULES : SHELL_MODULES;
}

/** The module a URL points at, or null for the chat. An open overlay wins and marks no module. */
export function activeShellModule(
  pathname: string,
  overlay: ShellOverlay,
  marketingEnabled = false,
): ShellModuleId | null {
  if (overlay) return null;
  const page = visibleShellModules(marketingEnabled).find(
    (module) =>
      "path" in module && (pathname === module.path || pathname.startsWith(`${module.path}/`)),
  );
  return page?.id ?? null;
}

/** The help center opens in the main pane like a module page, but has no place among the pinned modules. */
export const HELP_PAGE_PATH = "/app/ajuda";

export type ShellPageModuleId = ShellModuleId | "help";

/** The new page module a route opens, if any; an open overlay is not considered. */
export function routeModulePage(
  pathname: string,
  marketingEnabled = false,
): ShellPageModuleId | null {
  if (pathname === HELP_PAGE_PATH || pathname.startsWith(`${HELP_PAGE_PATH}/`)) return "help";
  return activeShellModule(pathname, null, marketingEnabled);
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

/** What choosing a module does: open its page. */
export function moduleAction(id: ShellModuleId): ModuleAction {
  const page = ALL_SHELL_MODULES.find((module) => module.id === id);
  return { kind: "navigate", path: page && "path" in page && page.path ? page.path : "/app" };
}
