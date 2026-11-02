// @vitest-environment jsdom

import type { Sequence } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  sequences: {
    list: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    end: vi.fn(),
  },
  senderAccounts: {
    list: vi.fn(),
    refresh: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
  },
  unipileSetup: { get: vi.fn(), save: vi.fn() },
}));
vi.mock("../../lib/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { SequencesPage } from "./sequences-page";

const sequence = (id: string, status: Sequence["status"], name: string): Sequence => ({
  id,
  accountId: "acc-1",
  accountName: "Acme Cargas",
  accountDomain: "acme.example",
  name,
  status,
  pauseReason: null,
  endedBy: null,
  approvedAt: null,
  nextStep: null,
  createdByName: null,
  createdAt: "2026-10-31T00:00:00.000Z",
  steps: [],
});

let container: HTMLDivElement;
let root: Root;

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <SequencesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  for (const group of [api.sequences, api.senderAccounts, api.unipileSetup]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  api.senderAccounts.list.mockResolvedValue([]);
  api.senderAccounts.refresh.mockResolvedValue([]);
  api.unipileSetup.get.mockResolvedValue({
    canConfigure: false,
    configured: true,
    webhookUrl: "https://app.example/api/v1/unipile/webhook",
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("SequencesPage", () => {
  it("lists the proposed ones first, then active, paused and ended", async () => {
    api.sequences.list.mockResolvedValue([
      sequence("a", "ended", "Old one"),
      sequence("b", "active", "Running"),
      sequence("c", "proposed", "Waiting"),
      sequence("d", "paused", "Held"),
    ]);
    await mount();
    const names = [...container.querySelectorAll("article h3")].map((h) => h.textContent);
    expect(names).toEqual(["Waiting", "Running", "Held", "Old one"]);
  });

  it("acts on a sequence through the API and reads fresh data back", async () => {
    api.sequences.list.mockResolvedValue([sequence("b", "active", "Running")]);
    api.sequences.pause.mockResolvedValue(sequence("b", "paused", "Running"));
    await mount();
    const pause = [...container.querySelectorAll("button")].find((b) => b.textContent === "Pause");
    await act(async () => pause?.click());
    expect(api.sequences.pause).toHaveBeenCalledWith({ id: "b" });
    expect(api.sequences.list.mock.calls.length).toBeGreaterThan(1);
  });

  it("shows the person's sender accounts and sends them to Unipile's page to connect one", async () => {
    api.sequences.list.mockResolvedValue([]);
    api.senderAccounts.list.mockResolvedValue([
      { channel: "email", status: "connected", connectedAt: "2026-11-01T00:00:00.000Z" },
    ]);
    api.senderAccounts.connect.mockResolvedValue({ url: "https://unipile.example/link" });
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    await mount();
    const whatsapp = [...container.querySelectorAll("li")].find((li) =>
      li.textContent?.includes("WhatsApp"),
    );
    const connect = [...(whatsapp?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Connect",
    );
    await act(async () => connect?.click());
    expect(api.senderAccounts.connect).toHaveBeenCalledWith({
      channel: "whatsapp",
      reconnect: false,
    });
    expect(assign).toHaveBeenCalledWith("https://unipile.example/link");
    vi.unstubAllGlobals();
  });

  it("looks at Unipile again while an account is still waiting for it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      api.sequences.list.mockResolvedValue([]);
      api.senderAccounts.list.mockResolvedValue([
        { channel: "linkedin", status: "pending", connectedAt: null },
      ]);
      api.senderAccounts.refresh.mockResolvedValue([
        { channel: "linkedin", status: "connected", connectedAt: "2026-11-01T00:00:00.000Z" },
      ]);
      await mount();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6_000);
      });
      expect(api.senderAccounts.refresh).toHaveBeenCalled();
      expect(container.textContent).toContain("Connected");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the empty state", async () => {
    api.sequences.list.mockResolvedValue([]);
    await mount();
    expect(container.textContent).toContain("No sequences yet");
    const note = [...container.querySelectorAll("p")].find(
      (p) => p.textContent === "No sequences yet",
    );
    expect(note?.classList.contains("font-hand")).toBe(true);
  });
});
