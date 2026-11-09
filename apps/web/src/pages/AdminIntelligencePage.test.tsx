// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

const save = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ isAdmin: true, configured: false }));

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ t: (strings: TemplateStringsArray) => strings.join("") }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@althius/ui-web", () => ({
  Button: (props: React.ComponentProps<"button">) => <button {...props} />,
  buttonVariants: () => "",
  Input: (props: React.ComponentProps<"input">) => <input {...props} />,
}));
vi.mock("../components/PageLoading", () => ({ PageLoading: () => <div>loading</div> }));
vi.mock("./WindowChrome", () => ({ WindowChrome: () => null }));
vi.mock("./AdminCredits", () => ({ AdminCredits: () => null }));
vi.mock("./AdminAccess", () => ({ AdminAccess: () => null }));
vi.mock("./AdminCompanies", () => ({ AdminCompanies: () => null }));
vi.mock("../lib/rpc", () => ({ rpc: { enrichmentSetup: { save } } }));
vi.mock("../lib/query", () => ({
  useSpaceQueries: () => ({
    me: {
      queryOptions: () => ({ queryKey: ["me"], queryFn: async () => ({ isAdmin: state.isAdmin }) }),
    },
    enrichmentSetup: {
      get: {
        key: () => ["enrichment"],
        queryOptions: () => ({
          queryKey: ["enrichment"],
          queryFn: async () => ({ canConfigure: true, configured: state.configured }),
        }),
      },
    },
  }),
}));

import { AdminIntelligencePage } from "./AdminIntelligencePage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
const root = createRoot(host);
afterEach(() => {
  act(() => root.render(null));
  save.mockReset();
  state.isAdmin = true;
  state.configured = false;
});

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AdminIntelligencePage />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

it("saves the key as typed, trimmed, and clears the field without showing it again", async () => {
  save.mockResolvedValue({ ok: true });
  await show();
  const input = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "  secret-key  ",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(save).toHaveBeenCalledWith({ token: "secret-key" });
  expect(host.querySelector("input")!.value).toBe("");
  expect(host.textContent).not.toContain("secret-key");
});

it("says so when the key is refused and keeps what was typed", async () => {
  save.mockRejectedValue(new Error("no"));
  await show();
  const input = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "bad");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not verify this key");
});

it("shows that the key is active once one is saved", async () => {
  state.configured = true;
  await show();
  expect(host.textContent).toContain("Active");
});

it("says the key is not set yet, and never names the data service", async () => {
  await show();
  expect(host.textContent).toContain("Not set");
  expect(host.textContent?.toLowerCase()).not.toContain("treg");
});

it("offers nothing to someone who is not an admin", async () => {
  state.isAdmin = false;
  await show();
  expect(host.querySelector("input")).toBeNull();
});
