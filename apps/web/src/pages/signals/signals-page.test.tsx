// @vitest-environment jsdom

import { signalTypesByNiche } from "@rakazo/core/signal-catalog";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  bots: { list: vi.fn() },
  routines: { listForMentions: vi.fn(), create: vi.fn(), update: vi.fn() },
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

import { SignalsPage } from "./signals-page";

const routine = (id: string, name: string, active = true) => ({
  id,
  botId: "b-1",
  name,
  prompt: "p",
  crons: ["0 9 * * 1-5"],
  timezone: "America/Sao_Paulo",
  active,
  notify: true,
  webhookEnabled: false,
  githubEnabled: false,
  messageProvider: null,
  modelProvider: null,
  modelId: null,
  thinkingLevel: null,
  watch: null,
  watchState: null,
  lastRunAt: null,
  nextRunAt: "2026-11-02T12:00:00.000Z",
  createdAt: "",
});

let container: HTMLDivElement;
let root: Root;

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <SignalsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  for (const group of [api.bots, api.routines]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  api.bots.list.mockResolvedValue([{ id: "b-1", name: "Chief" }]);
  api.routines.listForMentions.mockResolvedValue([
    {
      botId: "b-1",
      routines: [routine("r-1", "Signal · Abertura de vagas"), routine("r-2", "Daily news", true)],
    },
  ]);
  api.routines.create.mockResolvedValue(routine("r-3", "x"));
  api.routines.update.mockResolvedValue(routine("r-1", "x"));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const button = (scope: ParentNode, label: string) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent === label);

describe("SignalsPage", () => {
  it("writes the note by hand when no signal is monitored yet", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    const note = [...container.querySelectorAll("p")].find(
      (p) => p.textContent === "No signals monitored yet",
    );
    expect(note?.classList.contains("font-hand")).toBe(true);
  });

  it("lists my signals and leaves out routines that are not signal monitors", async () => {
    await mount();
    const mine = container.querySelector("#my-signals")?.textContent ?? "";
    expect(mine).toContain("Abertura de vagas");
    expect(mine).not.toContain("Daily news");
  });

  it("pauses a monitor", async () => {
    await mount();
    await act(async () => button(container.querySelector("#my-signals")!, "Pause")?.click());
    expect(api.routines.update).toHaveBeenCalledWith({ routineId: "r-1", active: false });
  });

  it("monitors a catalog signal on a schedule, with the bot's own tools", async () => {
    await mount();
    const card = container.querySelector('article[aria-label="Vagas no Indeed"]');
    if (!card) throw new Error("catalog card missing");
    await act(async () => button(card, "Monitor")?.click());
    await act(async () => button(card, "Add")?.click());
    expect(api.routines.create).toHaveBeenCalledTimes(1);
    const sent = api.routines.create.mock.calls[0]?.[0] as {
      botId: string;
      name: string;
      crons: string[];
      active: boolean;
      prompt: string;
    };
    expect(sent).toMatchObject({
      botId: "b-1",
      name: "Signal · Vagas no Indeed",
      crons: ["0 9 * * 1-5"],
      active: true,
    });
    expect(sent.prompt).toContain("signal_add");
  });

  it("narrows the catalog by niche", async () => {
    await mount();
    const all = container.querySelectorAll("#catalog article").length;
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Niche"]');
    if (!select) throw new Error("niche select missing");
    await act(async () => {
      select.value = "logistica-e-transporte";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const narrowed = container.querySelectorAll("#catalog article").length;
    expect(narrowed).toBe(signalTypesByNiche("logistica-e-transporte").length);
    expect(narrowed).toBeLessThan(all);
  });

  it("points to the bot's chat for a signal the catalog lacks", async () => {
    await mount();
    expect(container.querySelector('a[href="/app/b-1"]')).not.toBeNull();
  });
});
