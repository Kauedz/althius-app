import { describe, expect, it, vi } from "vitest";
import {
  activeShellModule,
  moduleAction,
  routeModulePage,
  SHELL_MODULES,
  suspendOnModulePage,
} from "./shell-modules";

describe("shell modules", () => {
  it("lists the four work modules in menu order", () => {
    expect(SHELL_MODULES.map((module) => module.id)).toEqual([
      "accounts",
      "sequences",
      "signals",
      "approvals",
    ]);
  });

  it.each(["/app", "/app/abc123", "/app/g/xyz", "/app/contasfoo"])(
    "treats %s as the chat, with no module",
    (path) => {
      expect(activeShellModule(path, null)).toBeNull();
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

  it("marks Approvals for the confirmations section", () => {
    expect(
      activeShellModule("/app", { kind: "settings", section: "confirmations", spaceId: null }),
    ).toBe("approvals");
  });

  it("marks no module for the other overlays", () => {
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
  it.each([
    ["accounts", "/app/contas"],
    ["sequences", "/app/sequencias"],
    ["signals", "/app/sinais"],
  ] as const)("opens the %s page", (id, path) => {
    expect(moduleAction(id)).toEqual({ kind: "navigate", path });
  });

  it("opens Settings at Confirmacoes for Aprovacoes", () => {
    expect(moduleAction("approvals")).toEqual({ kind: "settings", section: "confirmations" });
  });

  it("agrees with the module each action leads to", () => {
    expect(activeShellModule("/app/contas", null)).toBe("accounts");
    expect(
      activeShellModule("/app", { kind: "settings", section: "confirmations", spaceId: null }),
    ).toBe("approvals");
  });
});
