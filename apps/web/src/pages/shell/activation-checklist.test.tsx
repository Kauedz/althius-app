// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRpc = vi.hoisted(() => ({
  memory: { list: vi.fn() },
  accounts: { list: vi.fn() },
  sequences: { list: vi.fn() },
  automations: { list: vi.fn() },
  routines: { listSpace: vi.fn() },
  senderAccounts: { list: vi.fn() },
}));

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

vi.mock("../../lib/space-rpc", () => ({
  useSpaceRpc: () => mockRpc,
  useBoundSpaceId: () => "space-test",
}));

import { ActivationChecklist, clearActivationChecklistCache } from "./activation-checklist";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  localStorage.clear();
  clearActivationChecklistCache();
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ActivationChecklist", () => {
  it("renders the 4 progressive steps with current progress and dismisses cleanly", async () => {
    mockRpc.memory.list.mockResolvedValue([
      {
        id: "doc-1",
        path: "vault/company.md",
        content:
          "# Empresa\nVendemos software B2B de logística industrial para empresas acima de 50 funcionários.",
        revision: 1,
      },
    ]);
    mockRpc.accounts.list.mockResolvedValue([]);
    mockRpc.sequences.list.mockResolvedValue([]);
    mockRpc.automations.list.mockResolvedValue([]);
    mockRpc.routines.listSpace.mockResolvedValue([]);
    mockRpc.senderAccounts.list.mockResolvedValue([]);

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/app/contas"]}>
          <ActivationChecklist module="accounts" />
        </MemoryRouter>,
      );
    });

    const checklist = container.querySelector('[data-testid="activation-checklist"]');
    expect(checklist).not.toBeNull();
    expect(checklist?.textContent).toContain("1/4");
    expect(checklist?.textContent).toContain("1. Define ICP");
    expect(checklist?.textContent).toContain("2. Add accounts");
    expect(checklist?.textContent).toContain("3. Signals or sequence");
    expect(checklist?.textContent).toContain("4. Channel & approvals");

    const dismiss = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss setup checklist"]',
    );
    await act(async () => {
      dismiss?.click();
    });

    expect(container.querySelector('[data-testid="activation-checklist"]')).toBeNull();
    expect(localStorage.getItem("althius:activation-checklist-dismissed:space-test")).toBe("1");
  });

  it("auto-hides completely once all 4 milestones are completed", async () => {
    mockRpc.memory.list.mockResolvedValue([
      {
        id: "doc-1",
        path: "vault/company.md",
        content: "Vendemos plataforma B2B de operações para indústrias de médio e grande porte.",
        revision: 1,
      },
    ]);
    mockRpc.accounts.list.mockResolvedValue([{ id: "acc-1", name: "Acme" }]);
    mockRpc.sequences.list.mockResolvedValue([{ id: "seq-1" }]);
    mockRpc.automations.list.mockResolvedValue([]);
    mockRpc.routines.listSpace.mockResolvedValue([]);
    mockRpc.senderAccounts.list.mockResolvedValue([
      { channel: "whatsapp", status: "connected", connectedAt: "2026-12-01T00:00:00Z" },
    ]);

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/app/sinais"]}>
          <ActivationChecklist module="signals" />
        </MemoryRouter>,
      );
    });

    expect(container.querySelector('[data-testid="activation-checklist"]')).toBeNull();
  });
});
