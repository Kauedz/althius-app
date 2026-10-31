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
  for (const fn of Object.values(api.sequences)) fn.mockReset();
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

  it("shows the empty state", async () => {
    api.sequences.list.mockResolvedValue([]);
    await mount();
    expect(container.textContent).toContain("No sequences yet");
  });
});
