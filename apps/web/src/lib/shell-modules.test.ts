import { describe, expect, it, vi } from "vitest";
import {
  activeShellModule,
  moduleAction,
  routeModulePage,
  SHELL_MODULES,
  suspendOnModulePage,
  visibleShellModules,
} from "./shell-modules";

describe("shell modules", () => {
  it("lists the work modules in menu order (memory, accounts, signals, approvals, workflows; W2d: sequences out of the navigation)", () => {
    expect(SHELL_MODULES.map((module) => module.id)).toEqual([
      "memory",
      "accounts",
      "signals",
      "approvals",
      "workflows",
    ]);
    expect(visibleShellModules(false).map((module) => module.id)).toEqual([
      "memory",
      "accounts",
      "signals",
      "approvals",
      "workflows",
    ]);
  });

  it("removes Hub and Marketing from the sidebar regardless of marketing flag (G25)", () => {
    expect(visibleShellModules(true).map((module) => module.id)).toEqual([
      "memory",
      "accounts",
      "signals",
      "approvals",
      "workflows",
    ]);
    expect(activeShellModule("/app/marketing", null, false)).toBeNull();
    expect(activeShellModule("/app/marketing", null, true)).toBeNull();
    expect(activeShellModule("/app/hub", null)).toBeNull();
  });

  it.each([
    "/app",
    "/app/abc123",
    "/app/g/xyz",
    "/app/contasfoo",
    "/app/memoriafoo",
    "/app/hubfoo",
  ])("treats %s as the chat, with no module", (path) => {
    expect(activeShellModule(path, null)).toBeNull();
  });

  it.each([
    ["/app/contas", "accounts"],
    ["/app/contas/qualquer", "accounts"],
    ["/app/memoria", "memory"],
    ["/app/memoria/topicos", "memory"],
    ["/app/sinais", "signals"],
    ["/app/aprovacoes", "approvals"],
  ])("maps the page route %s to %s", (path, module) => {
    expect(activeShellModule(path, null)).toBe(module);
  });

  it("marks no navigation module for /app/sequencias (W2d: Sequences left the navigation)", () => {
    expect(activeShellModule("/app/sequencias", null)).toBeNull();
    expect(activeShellModule("/app/sequencias/seq-1", null)).toBeNull();
  });

  it("still opens the Sequences page by direct link (W2d)", () => {
    expect(routeModulePage("/app/sequencias")).toBe("sequences");
    expect(routeModulePage("/app/sequencias/seq-1")).toBe("sequences");
  });

  it("marks no module for any overlay, the confirmations rules included", () => {
    expect(
      activeShellModule("/app", { kind: "settings", section: "confirmations", spaceId: null }),
    ).toBeNull();
    expect(activeShellModule("/app", { kind: "integrations" })).toBeNull();
    expect(
      activeShellModule("/app", { kind: "settings", section: "models", spaceId: null }),
    ).toBeNull();
    expect(activeShellModule("/app/abc123", { kind: "skills" })).toBeNull();
    expect(activeShellModule("/app/abc123", { kind: "mcp" })).toBeNull();
  });

  it("lets an overlay win over the route", () => {
    expect(activeShellModule("/app/contas", { kind: "integrations" })).toBeNull();
  });
});

describe("module pages", () => {
  it.each([
    ["/app/contas", "accounts"],
    ["/app/memoria", "memory"],
    ["/app/hub", "hub"],
    ["/app/sinais/familia", "signals"],
    ["/app/sequencias", "sequences"],
    ["/app/aprovacoes", "approvals"],
    ["/app/ajuda", "help"],
    ["/app/ajuda/prospeccao/comite", "help"],
  ])("opens the page module for %s", (path, module) => {
    expect(routeModulePage(path)).toBe(module);
  });

  it.each(["/app", "/app/abc123", "/app/g/xyz", "/app/artifacts"])(
    "opens no page module for %s",
    (path) => {
      expect(routeModulePage(path)).toBeNull();
    },
  );

  it("opens help in the main pane without marking a pinned module", () => {
    expect(activeShellModule("/app/ajuda", null)).toBeNull();
  });

  it("holds back automatic redirects while a module page is open", () => {
    const redirect = vi.fn();
    let onModulePage = true;
    const guarded = suspendOnModulePage(redirect, () => onModulePage);
    guarded("/app/first-bot");
    expect(redirect).not.toHaveBeenCalled();
    onModulePage = false;
    guarded("/app/first-bot");
    expect(redirect).toHaveBeenCalledWith("/app/first-bot");
  });
});

describe("module actions", () => {
  it.each([
    ["accounts", "/app/contas"],
    ["memory", "/app/memoria"],
    ["hub", "/app/hub"],
    ["sequences", "/app/sequencias"],
    ["signals", "/app/sinais"],
    ["approvals", "/app/aprovacoes"],
  ] as const)("opens the %s page", (id, path) => {
    expect(moduleAction(id)).toEqual({ kind: "navigate", path });
  });

  it("agrees with the module each action leads to", () => {
    expect(activeShellModule("/app/contas", null)).toBe("accounts");
    expect(activeShellModule("/app/memoria", null)).toBe("memory");
    expect(activeShellModule("/app/aprovacoes", null)).toBe("approvals");
  });
});
