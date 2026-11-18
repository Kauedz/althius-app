// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  enabled: false,
  summary: vi.fn(),
}));

vi.mock("../../lib/bootstrap", () => ({
  getTodayViewEnabled: () => state.enabled,
  subscribeTodayViewEnabled: () => () => {},
}));

vi.mock("../../lib/query", () => ({
  useSpaceQueries: () => ({
    today: {
      summary: {
        queryOptions: ({ input }: { input: { botId?: string } }) => ({
          queryKey: ["today", "summary", input.botId ?? ""],
          queryFn: () => state.summary(input),
        }),
      },
    },
  }),
}));

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

import { TodaySection } from "./TodaySection";

let queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

afterEach(() => {
  queryClient.clear();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  state.enabled = false;
  state.summary.mockReset();
  vi.unstubAllGlobals();
});

it("renders nothing when ASSISTANT_TODAY_VIEW_ENABLED is false", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state.enabled = false;
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <QueryClientProvider client={queryClient}>
            <TodaySection botId="bot-1" />
          </QueryClientProvider>
        </MemoryRouter>,
      );
    });
    expect(state.summary).not.toHaveBeenCalled();
    expect(host.textContent).toBe("");
  } finally {
    await act(async () => root.unmount());
  }
});

it("renders scratchpad, account next steps, and routines when enabled", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state.enabled = true;
  state.summary.mockResolvedValue({
    scratchpad: [
      {
        id: "sp-1",
        botId: "bot-1",
        title: "Send revised deck",
        status: "open",
        notes: "",
        dueAt: "2020-01-01T12:00:00.000Z",
        priority: "high",
        accountId: null,
        createdAt: "2026-11-18T12:00:00.000Z",
        updatedAt: "2026-11-18T12:00:00.000Z",
      },
    ],
    accounts: [
      {
        id: "acc-1",
        name: "Acme",
        domain: "acme.example",
        stage: "qualified",
        nextStepAt: "2026-11-18T12:00:00.000Z",
        nextStepNote: "Demo call",
      },
    ],
    routines: [
      {
        id: "rt-1",
        botId: "bot-1",
        botName: "Atlas",
        name: "Daily sweep",
        nextRunAt: "2026-11-18T15:00:00.000Z",
      },
    ],
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <QueryClientProvider client={queryClient}>
            <TodaySection botId="bot-1" />
          </QueryClientProvider>
        </MemoryRouter>,
      );
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(host.textContent).toContain("Send revised deck");
    expect(host.textContent).toContain("Acme · Demo call");
    expect(host.textContent).toContain("Daily sweep");

    const toggle = host.querySelector<HTMLButtonElement>("button[aria-expanded]");
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    await act(async () => toggle?.click());
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  } finally {
    await act(async () => root.unmount());
  }
});
