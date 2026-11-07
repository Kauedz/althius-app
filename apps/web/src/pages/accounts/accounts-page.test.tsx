// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  accounts: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    move: vi.fn(),
    import: vi.fn(),
    archive: vi.fn(),
    restore: vi.fn(),
    subscribe: vi.fn(),
  },
  contacts: { list: vi.fn(), create: vi.fn() },
  signals: { list: vi.fn() },
  interactions: { list: vi.fn(), create: vi.fn() },
  discovery: {
    list: vi.fn(),
    exclusions: vi.fn(),
    rounds: vi.fn(),
    add: vi.fn(),
    registryBase: vi.fn(async () => ({ states: [] })),
  },
  lgpd: { status: vi.fn() },
  bots: { list: vi.fn() },
  signalConnectors: { get: vi.fn() },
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

const csv = vi.hoisted(() => ({ downloadCsv: vi.fn() }));
vi.mock("../../lib/accounts/csv", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/accounts/csv")>()),
  downloadCsv: csv.downloadCsv,
}));

import { AccountsPage } from "./accounts-page";

const account = (
  id: string,
  name: string,
  stage = "discovery",
  extra: Record<string, unknown> = {},
) => ({
  id,
  spaceId: "s",
  name,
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
  createdAt: "",
  updatedAt: "",
  ...extra,
});

let container: HTMLDivElement;
let root: Root;
let client: QueryClient;
let search = "";

function Probe() {
  search = useLocation().search;
  return null;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mount(entry = "/app/contas") {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[entry]}>
          <Probe />
          <AccountsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await settle();
}

const buttonByText = (text: string) =>
  [...document.body.querySelectorAll("button")].find((b) => b.textContent === text) as
    | HTMLButtonElement
    | undefined;

async function click(element: Element | undefined) {
  await act(async () => (element as HTMLElement).click());
  await settle();
}

async function typeInto(label: string, value: string) {
  const input = document.body.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  for (const group of [api.accounts, api.contacts]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  api.contacts.list.mockResolvedValue([]);
  api.signalConnectors.get.mockResolvedValue({
    apify: false,
    whatsappProbe: false,
    apifyAvailable: true,
    canManage: true,
  });
  api.accounts.subscribe.mockResolvedValue({
    [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }),
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("AccountsPage", () => {
  it("opens on Accounts as a table", async () => {
    api.accounts.list.mockResolvedValue([account("a1", "Acme"), account("a2", "Beta")]);
    await mount();
    expect(document.body.querySelector("table")).not.toBeNull();
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(document.body.querySelector("section[aria-label]")).toBeNull();
  });

  it("switches between Table and Kanban and keeps the view in the address", async () => {
    api.accounts.list.mockResolvedValue([account("a1", "Acme")]);
    await mount();
    await click(buttonByText("Kanban"));
    expect(search).toContain("view=kanban");
    expect(document.body.querySelectorAll("section[aria-label]")).toHaveLength(8);
    expect(document.body.querySelector("table")).toBeNull();
    await click(buttonByText("Table"));
    expect(search).not.toContain("view=");
    expect(document.body.querySelector("table")).not.toBeNull();
  });

  it("falls back to the defaults for an unknown tab or view", async () => {
    api.accounts.list.mockResolvedValue([account("a1", "Acme")]);
    await mount("/app/contas?tab=nonsense&view=nonsense");
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(document.body.textContent).toContain("Acme");
  });

  it("has a Discovery tab that lists the proposed companies and offers to add one", async () => {
    api.accounts.list.mockResolvedValue([account("a1", "Acme")]);
    api.discovery.list.mockResolvedValue([
      {
        id: "c1",
        name: "Beta Cargas",
        domain: "beta.example",
        legalIdentifier: null,
        segment: null,
        location: null,
        reason: null,
        source: "bot",
        status: "new",
        accountId: null,
        createdByBotId: "bot-1",
        createdByUserId: null,
        createdAt: "2026-11-06T12:00:00.000Z",
      },
    ]);
    api.discovery.exclusions.mockResolvedValue([]);
    api.discovery.rounds.mockResolvedValue([]);
    api.bots.list.mockResolvedValue([]);
    api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: false });
    await mount("/app/contas?tab=discovery");
    expect(buttonByText("Discovery")).toBeDefined();
    expect(document.body.textContent).toContain("Beta Cargas");
    expect(buttonByText("Add a company")).toBeDefined();
    expect(
      document.body.querySelector('section[aria-label="Companies found"]')?.textContent,
    ).toContain("Beta Cargas");
    // The accounts table is not drawn on this tab.
    expect(document.body.querySelector("tbody tr")).toBeNull();
    expect(document.body.textContent).not.toContain("Acme");
  });

  it("filters the table and the Kanban with the same search", async () => {
    api.accounts.list.mockResolvedValue([account("a1", "Acme"), account("a2", "Beta")]);
    await mount();
    await typeInto("Search accounts", "acme");
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(1);
    await click(buttonByText("Kanban"));
    expect(document.body.querySelectorAll("article")).toHaveLength(1);
  });

  it("shows N of M accounts when the list is filtered", async () => {
    api.accounts.list.mockResolvedValue([
      account("a1", "Acme", "discovery", { fit: "fit" }),
      account("a2", "Beta"),
    ]);
    await mount("/app/contas?fit=fit");
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(document.body.textContent).toContain("1 of 2 accounts");
    expect(document.body.querySelector('[aria-label="Remove filter Fit"]')).not.toBeNull();
  });

  it("clears the filters from the chips and the address", async () => {
    api.accounts.list.mockResolvedValue([
      account("a1", "Acme", "discovery", { fit: "fit" }),
      account("a2", "Beta"),
    ]);
    await mount("/app/contas?fit=fit&view=table");
    await click(buttonByText("Clear filters"));
    expect(search).not.toContain("fit=");
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(2);
  });

  it("sorts from the address and falls back for an unknown order", async () => {
    api.accounts.list.mockResolvedValue([
      account("a1", "Acme", "discovery", { contactCount: 1 }),
      account("a2", "Beta", "discovery", { contactCount: 5 }),
    ]);
    await mount("/app/contas?order=contacts");
    expect(document.body.querySelector("tbody tr")?.textContent).toContain("Beta");
    await act(async () => root.unmount());
    root = createRoot(container);
    await mount("/app/contas?order=nonsense");
    expect(document.body.querySelector("tbody tr")?.textContent).toContain("Acme");
  });

  it("exports only what the list shows", async () => {
    csv.downloadCsv.mockReset();
    api.accounts.list.mockResolvedValue([
      account("a1", "Acme", "discovery", { fit: "fit" }),
      account("a2", "Beta"),
    ]);
    await mount("/app/contas?fit=fit");
    await click(buttonByText("Export CSV"));
    expect(csv.downloadCsv).toHaveBeenCalledOnce();
    const [filename, content] = csv.downloadCsv.mock.calls[0] as [string, string];
    expect(filename).toMatch(/^accounts-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(content).toContain("Acme");
    expect(content).not.toContain("Beta");
  });

  it("imports a file through the API and shows the new accounts", async () => {
    let imported = false;
    api.accounts.list.mockImplementation(async () => (imported ? [account("a1", "Acme")] : []));
    api.accounts.import.mockImplementation(async () => {
      imported = true;
      return { created: 1, existing: 0, rejected: [] };
    });
    await mount();
    await click(buttonByText("Import CSV"));
    const input = document.body.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(["Company,Website\nAcme,acme.example\n"], "a.csv", { type: "text/csv" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 150)));
    await click(buttonByText("Import"));
    expect(api.accounts.import).toHaveBeenCalledWith({
      rows: [{ name: "Acme", domain: "acme.example" }],
    });
    expect(document.body.textContent).toContain("1 created");
  });

  it("archives from the row and the account leaves the list", async () => {
    let archived = false;
    api.accounts.list.mockImplementation(async (input: { archived?: boolean }) =>
      input.archived
        ? archived
          ? [account("a1", "Acme")]
          : []
        : archived
          ? []
          : [account("a1", "Acme")],
    );
    api.accounts.archive.mockImplementation(async () => {
      archived = true;
      return account("a1", "Acme");
    });
    await mount();
    await click(document.body.querySelector('[aria-label="Archive Acme"]') ?? undefined);
    expect(api.accounts.archive).toHaveBeenCalledWith({ id: "a1" });
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(0);
  });

  it("restores from the archived view", async () => {
    let archived = true;
    api.accounts.list.mockImplementation(async (input: { archived?: boolean }) =>
      input.archived
        ? archived
          ? [account("a1", "Acme")]
          : []
        : archived
          ? []
          : [account("a1", "Acme")],
    );
    api.accounts.restore.mockImplementation(async () => {
      archived = false;
      return account("a1", "Acme");
    });
    await mount();
    await click(buttonByText("Archived"));
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(1);
    await click(document.body.querySelector('[aria-label="Restore Acme"]') ?? undefined);
    expect(api.accounts.restore).toHaveBeenCalledWith({ id: "a1" });
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(0);
  });

  it("hides the export button when the list is empty", async () => {
    api.accounts.list.mockResolvedValue([]);
    await mount();
    expect(buttonByText("Export CSV")).toBeUndefined();
  });

  it("offers Clear search and filters when nothing matches", async () => {
    api.accounts.list.mockResolvedValue([account("a1", "Acme")]);
    await mount();
    await typeInto("Search accounts", "zzzz");
    expect(document.body.textContent).toContain("No accounts match");
    await click(buttonByText("Clear search and filters"));
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(1);
  });

  it("shows the empty state and creates the first account", async () => {
    let created = false;
    api.accounts.list.mockImplementation(async () => (created ? [account("a1", "First")] : []));
    api.accounts.create.mockImplementation(async () => {
      created = true;
      return account("a1", "First");
    });
    await mount();
    expect(document.body.textContent).toContain("No accounts yet");
    await click(buttonByText("New account"));
    await typeInto("Name", "First");
    await act(async () => {
      document.body
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await settle();
    expect(api.accounts.create).toHaveBeenCalledWith({ name: "First" });
    expect(document.body.textContent).toContain("First");
    expect(document.body.textContent).not.toContain("No accounts yet");
  });

  it("shows a card in its new column after a move from its menu", async () => {
    let stage = "discovery";
    api.accounts.list.mockImplementation(async () => [account("a1", "Acme", stage)]);
    api.accounts.move.mockImplementation(async () => {
      stage = "meeting";
      return account("a1", "Acme", stage);
    });
    await mount("/app/contas?view=kanban");
    const select = document.body.querySelector<HTMLSelectElement>('select[aria-label="Move to"]')!;
    await act(async () => {
      select.value = "meeting";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
    expect(api.accounts.move).toHaveBeenCalledWith({ id: "a1", stage: "meeting" });
    expect(document.body.querySelector('section[aria-label="Meeting, 1"]')).not.toBeNull();
    expect(document.body.querySelector('section[aria-label="Discovery, 0"]')).not.toBeNull();
  });

  it("searches and sorts the contacts", async () => {
    api.accounts.list.mockResolvedValue([account("a1", "Acme")]);
    const person = (id: string, name: string, accountName: string) => ({
      id,
      accountId: "a1",
      accountName,
      name,
      role: null,
      email: null,
      phone: null,
      linkedinUrl: null,
      createdAt: "",
    });
    api.contacts.list.mockResolvedValue([
      person("c1", "Rita", "Beta"),
      person("c2", "Ana", "Acme"),
    ]);
    await mount("/app/contas?tab=contacts");
    const first = () => document.body.querySelector("tbody tr")?.textContent ?? "";
    expect(first()).toContain("Ana");
    const sort = document.body.querySelector<HTMLSelectElement>('select[aria-label="Sort by"]')!;
    await act(async () => {
      sort.value = "company";
      sort.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(first()).toContain("Acme");
    await typeInto("Search contacts", "rita");
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(first()).toContain("Rita");
  });

  it("shows a new contact on the Contacts tab", async () => {
    let contacts: unknown[] = [];
    api.accounts.list.mockResolvedValue([account("a1", "Acme")]);
    api.contacts.list.mockImplementation(async () => contacts);
    api.contacts.create.mockImplementation(async () => {
      contacts = [
        {
          id: "c1",
          accountId: "a1",
          accountName: "Acme",
          name: "Rita",
          role: null,
          email: null,
          phone: null,
          linkedinUrl: null,
          createdAt: "",
        },
      ];
      return contacts[0];
    });
    await mount("/app/contas?tab=contacts");
    expect(document.body.textContent).toContain("No contacts yet");
    await click(buttonByText("New contact"));
    await typeInto("Name", "Rita");
    await act(async () => {
      document.body
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await settle();
    expect(api.contacts.create).toHaveBeenCalledWith({ accountId: "a1", name: "Rita" });
    expect(document.body.querySelector("tbody tr")?.textContent).toContain("Rita");
  });
});
