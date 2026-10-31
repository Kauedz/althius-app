import { describe, expect, it, vi } from "vitest";
import {
  activeShellModule,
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
