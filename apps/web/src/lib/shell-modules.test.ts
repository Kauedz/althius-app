import { describe, expect, it, vi } from "vitest";
import {
  activeShellModule,
  moduleAction,
  routeModulePage,
  SHELL_MODULES,
  suspendOnModulePage,
} from "./shell-modules";

describe("shell modules", () => {
  it("lists the seven modules in menu order", () => {
    expect(SHELL_MODULES.map((module) => module.id)).toEqual([
      "accounts",
      "sequences",
      "agents",
      "signals",
      "approvals",
      "connections",
      "settings",
    ]);
  });

  it.each(["/app", "/app/abc123", "/app/g/xyz", "/app/contasfoo"])(
    "treats %s as Agentes",
    (path) => {
      expect(activeShellModule(path, null)).toBe("agents");
    },
  );

  it.each([
    ["/app/contas", "accounts"],
    ["/app/contas/qualquer", "accounts"],
    ["/app/sinais", "signals"],
    ["/app/sequencias", "sequences"],
  ])("maps the page route %s to %s", (path, module) => {
    expect(activeShellModule(path, null)).toBe(module);
  });

  it("marks the module an open overlay belongs to", () => {
    expect(activeShellModule("/app", { kind: "integrations" })).toBe("connections");
    expect(
      activeShellModule("/app", { kind: "settings", section: "confirmations", spaceId: null }),
    ).toBe("approvals");
    expect(activeShellModule("/app", { kind: "settings", section: "models", spaceId: null })).toBe(
      "settings",
    );
  });

  it("keeps Skills and MCP overlays in Agentes", () => {
    expect(activeShellModule("/app/abc123", { kind: "skills" })).toBe("agents");
    expect(activeShellModule("/app/abc123", { kind: "mcp" })).toBe("agents");
  });

  it("lets an overlay win over the route", () => {
    expect(activeShellModule("/app/contas", { kind: "integrations" })).toBe("connections");
  });
});

describe("module pages", () => {
  it.each([
    ["/app/contas", "accounts"],
    ["/app/sinais/familia", "signals"],
    ["/app/sequencias", "sequences"],
  ])("opens the page module for %s", (path, module) => {
    expect(routeModulePage(path)).toBe(module);
  });

  it.each(["/app", "/app/abc123", "/app/g/xyz", "/app/artifacts"])(
    "opens no page module for %s",
    (path) => {
      expect(routeModulePage(path)).toBeNull();
    },
  );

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
  const ctx = { agentsRoute: "/app/bot-1" };

  it.each([
    ["accounts", "/app/contas"],
    ["sequences", "/app/sequencias"],
    ["signals", "/app/sinais"],
  ] as const)("opens the %s page", (id, path) => {
    expect(moduleAction(id, ctx)).toEqual({ kind: "navigate", path });
  });

  it("returns Agentes to the chat that was open", () => {
    expect(moduleAction("agents", ctx)).toEqual({ kind: "navigate", path: "/app/bot-1" });
  });

  it("opens Settings at Confirmacoes for Aprovacoes", () => {
    expect(moduleAction("approvals", ctx)).toEqual({ kind: "settings", section: "confirmations" });
  });

  it("opens Integrations for Conexoes", () => {
    expect(moduleAction("connections", ctx)).toEqual({ kind: "integrations" });
  });

  it("opens General settings for Configuracoes", () => {
    expect(moduleAction("settings", ctx)).toEqual({ kind: "settings", section: "general" });
  });

  it("agrees with the module each action leads to", () => {
    expect(activeShellModule("/app/contas", null)).toBe("accounts");
    expect(
      activeShellModule("/app", { kind: "settings", section: "confirmations", spaceId: null }),
    ).toBe("approvals");
  });
});
