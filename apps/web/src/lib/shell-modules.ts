import type { SettingsSection, ShellOverlay } from "../pages/shell-overlay";

export type ShellModuleId =
  | "accounts"
  | "memory"
  | "sequences"
  | "signals"
  | "approvals"
  | "hub"
  | "marketing"
  | "workflows";

export interface ShellModule {
  id: ShellModuleId;
  /** A page opens in the main pane; an overlay opens over it. */
  kind: "page" | "overlay";
  path?: string;
}

/**
 * W2d: Sequences left the primary navigation (cadences are drawn in Workflows). The pages stay reachable by
 * direct links (/app/sequencias, /app/sequencias/:id) from the account page, approvals and notices.
 */
export const SEQUENCES_LEGACY_MODULE = {
  id: "sequences",
  kind: "page",
  path: "/app/sequencias",
} as const satisfies ShellModule;

/** Legacy routes preserved only for direct deep links; removed from primary navigation per G25. */
export const HUB_LEGACY_MODULE = {
  id: "hub",
  kind: "page",
  path: "/app/hub",
} as const satisfies ShellModule;

export const MARKETING_SHELL_MODULE = {
  id: "marketing",
  kind: "page",
  path: "/app/marketing",
} as const satisfies ShellModule;

/**
 * The primary work modules pinned under the bot roster, in order (G25: Hub and Marketing removed,
 * Memory + ICP Grifo added).
 */
export const SHELL_MODULES = [
  // Memória comes first: the ICP is built there with the bot (spec 25/11).
  { id: "memory", kind: "page", path: "/app/memoria" },
  { id: "accounts", kind: "page", path: "/app/contas" },
  { id: "signals", kind: "page", path: "/app/sinais" },
  { id: "approvals", kind: "page", path: "/app/aprovacoes" },
  { id: "workflows", kind: "page", path: "/app/workflows" },
] as const satisfies readonly ShellModule[];

const ALL_ROUTE_MODULES: readonly ShellModule[] = [
  ...SHELL_MODULES,
  SEQUENCES_LEGACY_MODULE,
  HUB_LEGACY_MODULE,
  MARKETING_SHELL_MODULE,
];

/** Modules currently shown in primary navigation (Hub and Marketing are never shown in primary nav). */
export function visibleShellModules(_marketingEnabled = false): readonly ShellModule[] {
  return SHELL_MODULES;
}

/** The module a URL points at, or null for the chat. An open overlay wins and marks no module. */
export function activeShellModule(
  pathname: string,
  overlay: ShellOverlay,
  _marketingEnabled = false,
): ShellModuleId | null {
  if (overlay) return null;
  const page = SHELL_MODULES.find(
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
  _marketingEnabled = false,
): ShellPageModuleId | null {
  if (pathname === HELP_PAGE_PATH || pathname.startsWith(`${HELP_PAGE_PATH}/`)) return "help";
  const page = ALL_ROUTE_MODULES.find(
    (module) =>
      "path" in module && (pathname === module.path || pathname.startsWith(`${module.path}/`)),
  );
  return page?.id ?? null;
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
  const page = ALL_ROUTE_MODULES.find((module) => module.id === id);
  return { kind: "navigate", path: page && "path" in page && page.path ? page.path : "/app" };
}
