// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  discovery: {
    list: vi.fn(),
    exclusions: vi.fn(),
    send: vi.fn(),
    dismiss: vi.fn(),
    exclude: vi.fn(),
    restoreExclusion: vi.fn(),
    add: vi.fn(),
  },
  lgpd: { status: vi.fn(), accept: vi.fn() },
  accounts: { list: vi.fn() },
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

import { DiscoveryTab } from "./discovery-tab";

const candidate = (over: Record<string, unknown> = {}) => ({
  id: "cand-1",
  name: "Acme Cargas",
  domain: "acme.example",
  legalIdentifier: null,
  segment: "Logística",
  location: { city: "Recife", state: "PE", country: "BR", source: "manual" },
  reason: "Importa pelo porto de Suape",
  source: "bot",
  status: "new",
  accountId: null,
  createdByBotId: "bot-1",
  createdByUserId: null,
  createdAt: "2026-11-06T12:00:00.000Z",
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const onOpenAccount = vi.fn();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  api.discovery.list.mockResolvedValue([candidate()]);
  api.discovery.exclusions.mockResolvedValue([]);
  api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: false });
  api.lgpd.accept.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
  api.accounts.list.mockResolvedValue([]);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  for (const group of Object.values(api)) for (const fn of Object.values(group)) fn.mockReset();
  onOpenAccount.mockReset();
});

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <DiscoveryTab onOpenAccount={onOpenAccount} />
      </QueryClientProvider>,
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

const button = (label: string, within: ParentNode = container) =>
  [...within.querySelectorAll("button")].find((item) => item.textContent === label);
const dialog = () => document.querySelector('[role="dialog"]');

describe("DiscoveryTab", () => {
  it("lists each proposed company with its segment, place and why, and no person", async () => {
    await mount();
    const text = container.textContent ?? "";
    expect(text).toContain("Acme Cargas");
    expect(text).toContain("acme.example");
    expect(text).toContain("Logística");
    expect(text).toContain("Recife - PE");
    expect(text).toContain("Importa pelo porto de Suape");
  });

  it("says there is no address instead of dropping the company", async () => {
    api.discovery.list.mockResolvedValue([candidate({ location: null })]);
    await mount();
    expect(container.textContent).toContain("Acme Cargas");
    expect(container.textContent).toContain("No address");
  });

  it("says there is nothing to review when the list is empty", async () => {
    api.discovery.list.mockResolvedValue([]);
    await mount();
    expect(container.textContent).toContain("No companies to review");
  });

  it("asks for the term before sending, and does nothing until the person agrees", async () => {
    await mount();
    await act(async () => button("Send to Accounts")?.click());
    expect(dialog()).not.toBeNull();
    expect(api.discovery.send).not.toHaveBeenCalled();
    await act(async () => button("Cancel", document.body)?.click());
    expect(api.discovery.send).not.toHaveBeenCalled();
    expect(api.lgpd.accept).not.toHaveBeenCalled();
  });

  it("records the agreement, then sends, and opens the new account", async () => {
    api.discovery.send.mockResolvedValue({ accountId: "acc-9" });
    await mount();
    await act(async () => button("Send to Accounts")?.click());
    await act(async () => button("Agree", document.body)?.click());
    expect(api.lgpd.accept).toHaveBeenCalledWith({ kind: "discovery_send", remember: false });
    expect(api.discovery.send).toHaveBeenCalledWith({ id: "cand-1" });
    expect(onOpenAccount).toHaveBeenCalledWith("acc-9");
  });

  it("remembers the choice not to be shown the term again", async () => {
    api.discovery.send.mockResolvedValue({ accountId: "acc-9" });
    await mount();
    await act(async () => button("Send to Accounts")?.click());
    await act(async () => (document.querySelector('[role="checkbox"]') as HTMLElement)?.click());
    await act(async () => button("Agree", document.body)?.click());
    expect(api.lgpd.accept).toHaveBeenCalledWith({ kind: "discovery_send", remember: true });
  });

  it("sends straight away once the person asked not to be shown the term again", async () => {
    api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
    api.discovery.send.mockResolvedValue({ accountId: "acc-9" });
    await mount();
    await act(async () => button("Send to Accounts")?.click());
    expect(dialog()).toBeNull();
    expect(api.discovery.send).toHaveBeenCalledWith({ id: "cand-1" });
    expect(onOpenAccount).toHaveBeenCalledWith("acc-9");
  });

  it("asks again when the server says the term changed", async () => {
    api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
    api.discovery.send.mockRejectedValue(
      Object.assign(new Error("LGPD_ACCEPTANCE_REQUIRED"), { code: "FORBIDDEN" }),
    );
    await mount();
    await act(async () => button("Send to Accounts")?.click());
    expect(dialog()).not.toBeNull();
    expect(onOpenAccount).not.toHaveBeenCalled();
  });

  it("dismisses and excludes a company", async () => {
    api.discovery.dismiss.mockResolvedValue({ ok: true });
    api.discovery.exclude.mockResolvedValue({ ok: true });
    await mount();
    await act(async () => button("Dismiss")?.click());
    expect(api.discovery.dismiss).toHaveBeenCalledWith({ id: "cand-1" });
    await act(async () => button("Exclude")?.click());
    expect(api.discovery.exclude).toHaveBeenCalledWith({ id: "cand-1" });
  });

  it("says so when a decision fails", async () => {
    api.discovery.exclude.mockRejectedValue(new Error("Add the site or the CNPJ first"));
    await mount();
    await act(async () => button("Exclude")?.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't do that. Try again.",
    );
  });

  it("lists what was excluded and lets it be allowed again", async () => {
    api.discovery.exclusions.mockResolvedValue([
      {
        id: "ex-1",
        name: "Beta",
        domain: "beta.example",
        cnpjRoot: null,
        createdAt: "2026-11-06T12:00:00.000Z",
      },
    ]);
    api.discovery.restoreExclusion.mockResolvedValue({ ok: true });
    await mount();
    expect(container.textContent).toContain("Excluded · 1");
    expect(container.textContent).toContain("Beta");
    await act(async () => button("Allow again")?.click());
    expect(api.discovery.restoreExclusion).toHaveBeenCalledWith({ id: "ex-1" });
  });
});
