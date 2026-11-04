// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }));
const state = vi.hoisted(() => ({
  bots: [] as Array<{ id: string; spawnKey: string | null }>,
  routines: [] as Array<{ id: string; name: string; active: boolean }>,
}));

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@althius/ui-web", () => ({
  Switch: ({
    checked,
    onCheckedChange,
    ...props
  }: {
    checked: boolean;
    onCheckedChange?: (checked: boolean) => void;
  } & React.ComponentProps<"button">) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange?.(!checked)}
      {...props}
    />
  ),
}));
vi.mock("../lib/rpc", () => ({ rpc: { routines: api } }));
vi.mock("../lib/query", () => ({
  useSpaceQueries: () => ({
    bots: {
      list: { queryOptions: () => ({ queryKey: ["bots"], queryFn: async () => state.bots }) },
    },
    routines: {
      list: {
        key: () => ["routines"],
        queryOptions: () => ({ queryKey: ["routines"], queryFn: async () => state.routines }),
      },
    },
  }),
}));

import { MemoryUpkeepSwitch } from "./MemoryUpkeepSwitch";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
const root = createRoot(host);
afterEach(() => {
  act(() => root.render(null));
  api.create.mockReset();
  api.update.mockReset();
  state.bots = [];
  state.routines = [];
});

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryUpkeepSwitch />
      </QueryClientProvider>,
    ),
  );
  // The routines are asked for once the bots are known, so it takes two rounds to settle.
  for (let round = 0; round < 2; round++) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  }
}
const toggle = () => host.querySelector<HTMLButtonElement>('[role="switch"]')!;

it("shows nothing when there is no main bot", async () => {
  state.bots = [{ id: "b1", spawnKey: null }];
  await show();
  expect(toggle()).toBeNull();
});

it("creates the weekly routine on the main bot the first time it is switched on", async () => {
  state.bots = [
    { id: "b1", spawnKey: null },
    { id: "orb", spawnKey: "onboarding:first" },
  ];
  api.create.mockResolvedValue({});
  await show();
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  await act(async () => toggle().click());
  expect(api.create).toHaveBeenCalledWith(
    expect.objectContaining({
      botId: "orb",
      name: "Upkeep · Memory",
      crons: ["0 9 * * 1"],
      active: true,
    }),
  );
});

it("pauses and resumes the routine it already has", async () => {
  state.bots = [{ id: "orb", spawnKey: "onboarding:first" }];
  state.routines = [{ id: "r1", name: "Upkeep · Memory", active: true }];
  api.update.mockResolvedValue({});
  await show();
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  await act(async () => toggle().click());
  expect(api.update).toHaveBeenCalledWith({ routineId: "r1", active: false });
  expect(api.create).not.toHaveBeenCalled();
});
