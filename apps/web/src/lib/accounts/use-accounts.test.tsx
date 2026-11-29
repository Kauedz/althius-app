// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  accounts: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    move: vi.fn(),
    archive: vi.fn(),
    restore: vi.fn(),
    subscribe: vi.fn(),
  },
  contacts: { list: vi.fn(), create: vi.fn() },
  signals: { list: vi.fn() },
  interactions: { list: vi.fn(), create: vi.fn() },
}));
vi.mock("../rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));

import { useAccounts } from "./use-accounts";

const account = (id: string, stage = "discovery") => ({
  id,
  spaceId: "space-1",
  name: id,
  domain: `${id}.example`,
  segment: null,
  fit: null,
  stage,
  hotSignals: 0,
  lastSignal: null,
  lastContactAt: null,
  contactCount: 0,
  committee: [],
  createdByBotId: null,
  createdByUserId: null,
  archivedAt: null,
  createdAt: "2026-10-31T00:00:00.000Z",
  updatedAt: "2026-10-31T00:00:00.000Z",
});

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** A stream the test pushes events into. */
function controlledStream() {
  const queue: Array<(value: IteratorResult<unknown>) => void> = [];
  return {
    push: () => queue.shift()?.({ value: { spaceId: "space-1" }, done: false }),
    iterable: {
      [Symbol.asyncIterator]: () => ({
        next: () => new Promise<IteratorResult<unknown>>((resolve) => queue.push(resolve)),
        return: async () => ({ value: undefined, done: true as const }),
      }),
    },
  };
}

let latest: ReturnType<typeof useAccounts>;
function Probe() {
  latest = useAccounts();
  return (
    <p data-testid="out">
      {latest.accounts.map((item) => `${item.id}:${item.stage}`).join(",")}|{latest.contacts.length}
    </p>
  );
}

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  );
  await settle();
  return {
    text: () => container.querySelector('[data-testid="out"]')?.textContent,
    async cleanup() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const group of [api.accounts, api.contacts]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  api.contacts.list.mockResolvedValue([]);
});

it("loads accounts and contacts", async () => {
  api.accounts.list.mockResolvedValue([account("a1"), account("a2", "fit")]);
  api.contacts.list.mockResolvedValue([{ id: "c1" }]);
  api.accounts.subscribe.mockResolvedValue(controlledStream().iterable);
  const view = await mount();
  expect(view.text()).toBe("a1:discovery,a2:fit|1");
  await view.cleanup();
});

it("refetches when the stream signals a change", async () => {
  let changed = false;
  api.accounts.list.mockImplementation(async () =>
    changed ? [account("a1"), account("a3")] : [account("a1")],
  );
  const stream = controlledStream();
  api.accounts.subscribe.mockResolvedValue(stream.iterable);
  const view = await mount();
  expect(view.text()).toContain("a1:discovery");
  expect(view.text()).not.toContain("a3");
  changed = true;
  await act(async () => stream.push());
  await settle();
  expect(view.text()).toContain("a3:discovery");
  await view.cleanup();
});

it("moves an account and shows the new stage after the refetch", async () => {
  api.accounts.list
    .mockResolvedValueOnce([account("a1")])
    .mockResolvedValue([account("a1", "meeting")]);
  api.accounts.subscribe.mockResolvedValue(controlledStream().iterable);
  api.accounts.move.mockResolvedValue(account("a1", "meeting"));
  const view = await mount();
  await act(async () => latest.moveAccount("a1", "meeting"));
  await settle();
  expect(api.accounts.move).toHaveBeenCalledWith({ id: "a1", stage: "meeting" });
  expect(view.text()).toBe("a1:meeting|0");
  await view.cleanup();
});

it("archives and restores an account and reads fresh data back", async () => {
  api.accounts.list.mockResolvedValue([account("a1")]);
  api.accounts.subscribe.mockResolvedValue(controlledStream().iterable);
  api.accounts.archive.mockResolvedValue(account("a1"));
  api.accounts.restore.mockResolvedValue(account("a1"));
  const view = await mount();
  await act(async () => latest.archiveAccount("a1"));
  expect(api.accounts.archive).toHaveBeenCalledWith({ id: "a1" });
  await act(async () => latest.restoreAccount("a1"));
  expect(api.accounts.restore).toHaveBeenCalledWith({ id: "a1" });
  await view.cleanup();
});

it("asks for the archived list when told to", async () => {
  api.accounts.list.mockResolvedValue([]);
  api.accounts.subscribe.mockResolvedValue(controlledStream().iterable);
  function ArchivedProbe() {
    useAccounts({ archived: true });
    return null;
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <ArchivedProbe />
      </QueryClientProvider>,
    ),
  );
  await settle();
  expect(api.accounts.list).toHaveBeenCalledWith({ archived: true }, expect.anything());
  await act(async () => root.unmount());
  container.remove();
});

it("surfaces a failed write as an error the caller can show", async () => {
  api.accounts.list.mockResolvedValue([account("a1")]);
  api.accounts.subscribe.mockResolvedValue(controlledStream().iterable);
  api.accounts.move.mockRejectedValue(new Error("boom"));
  const view = await mount();
  await expect(act(async () => latest.moveAccount("a1", "fit"))).rejects.toThrow("boom");
  expect(view.text()).toBe("a1:discovery|0");
  await view.cleanup();
});

it("updates the stage optimistically without refetching accounts or contacts, and absorbs its own SSE echo", async () => {
  let resolveMove!: (value: ReturnType<typeof account>) => void;
  api.accounts.list.mockResolvedValue([account("a1", "discovery")]);
  const stream = controlledStream();
  api.accounts.subscribe.mockResolvedValue(stream.iterable);
  api.accounts.move.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveMove = resolve;
      }),
  );
  const view = await mount();
  expect(view.text()).toBe("a1:discovery|0");
  const initialListCalls = api.accounts.list.mock.calls.length;
  const initialContactCalls = api.contacts.list.mock.calls.length;

  let movePromise!: Promise<void>;
  await act(async () => {
    movePromise = latest.moveAccount("a1", "meeting");
  });
  // Optimistically updated before the server responds.
  await vi.waitFor(() => expect(view.text()).toBe("a1:meeting|0"));

  await act(async () => {
    resolveMove(account("a1", "meeting"));
    await movePromise;
  });
  // Self-triggered SSE echo should not refetch the full lists.
  await act(async () => stream.push());
  await settle();
  expect(api.accounts.list).toHaveBeenCalledTimes(initialListCalls);
  expect(api.contacts.list).toHaveBeenCalledTimes(initialContactCalls);
  expect(view.text()).toBe("a1:meeting|0");
  await view.cleanup();
});

it("ignores heartbeat ticks on the live stream without refetching", async () => {
  api.accounts.list.mockResolvedValue([account("a1")]);
  const queue: Array<(value: IteratorResult<unknown>) => void> = [];
  api.accounts.subscribe.mockResolvedValue({
    [Symbol.asyncIterator]: () => ({
      next: () => new Promise<IteratorResult<unknown>>((resolve) => queue.push(resolve)),
      return: async () => ({ value: undefined, done: true as const }),
    }),
  });
  const view = await mount();
  const initialListCalls = api.accounts.list.mock.calls.length;
  await act(async () => {
    queue.shift()?.({
      value: { spaceId: "space-1", createdAt: "2026-11-29T00:00:00.000Z", kind: "heartbeat" },
      done: false,
    });
  });
  await settle();
  expect(api.accounts.list).toHaveBeenCalledTimes(initialListCalls);
  await view.cleanup();
});
