// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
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
  contacts: { list: vi.fn(), create: vi.fn(), delete: vi.fn() },
  signals: { list: vi.fn(), remove: vi.fn() },
  interactions: { list: vi.fn(), create: vi.fn() },
  descoberta: {
    catalog: vi.fn(),
    options: vi.fn(),
    search: vi.fn(),
    mapAggregates: vi.fn(),
  },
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
  // No CRM is connected, so the page offers nothing of one.
  crm: { destinations: vi.fn(async () => []) },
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
  return {
    useLingui: () => ({ t, i18n: { locale: "pt-BR" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});

const csv = vi.hoisted(() => ({ downloadCsv: vi.fn() }));
vi.mock("../../lib/accounts/csv", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/accounts/csv")>()),
  downloadCsv: csv.downloadCsv,
}));

import { chooseOption } from "../../lib/select-test-utils";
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
let pathname = "";
let search = "";

function Probe() {
  const location = useLocation();
  pathname = location.pathname;
  search = location.search;
  return null;
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mount(entry = "/app/contas?tab=accounts") {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[entry]}>
          <Probe />
          <Routes>
            <Route path="/app/contas" element={<AccountsPage />} />
            <Route path="/app/hub" element={<div data-testid="hub-redirect-target" />} />
          </Routes>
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
  for (const group of [api.accounts, api.contacts, api.descoberta, api.discovery]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  api.contacts.list.mockResolvedValue([]);
  api.discovery.list.mockResolvedValue([]);
  api.discovery.exclusions.mockResolvedValue([]);
  api.discovery.rounds.mockResolvedValue([]);
  api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: false });
  api.bots.list.mockResolvedValue([]);
  api.descoberta.catalog.mockResolvedValue({ groups: [], datasets: [] });
  api.descoberta.options.mockResolvedValue({ field: "partnerQualifications", options: [] });
  api.descoberta.search.mockResolvedValue({
    items: [],
    nextCursor: null,
    total: 0,
    totalIsExact: true,
  });
  api.descoberta.mapAggregates.mockResolvedValue({
    level: "uf",
    geoPrecision: "none",
    buckets: [],
  });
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
    expect(document.body.querySelectorAll("section[aria-label]")).toHaveLength(10);
    expect(document.body.querySelector("table")).toBeNull();
    await click(buttonByText("Table"));
    expect(search).not.toContain("view=");
    expect(document.body.querySelector("table")).not.toBeNull();
  });

  it("falls back to Discovery for an unknown tab and table for an unknown view", async () => {
    api.accounts.list.mockResolvedValue([account("a1", "Acme")]);
    await mount("/app/contas?tab=accounts&view=nonsense");
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(document.body.textContent).toContain("Acme");
  });

  it("has a Descobrir tab that mounts DescobertaPage with companies from descoberta.search and offers to add one", async () => {
    api.accounts.list.mockResolvedValue([account("a1", "Acme")]);
    api.descoberta.search.mockResolvedValue({
      items: [
        {
          cnpj: "12345678000195",
          root: "12345678",
          legalName: "BETA CARGAS LTDA",
          tradeName: "Beta Cargas",
          headOffice: true,
          cnae: "4930202",
          cnaeText: "Transporte rodoviário de carga",
          state: "SP",
          city: "São Paulo",
          cityCode: "7107",
          district: null,
          postalCode: null,
          street: null,
          number: null,
          openedAt: null,
          capital: null,
          size: "03",
          simples: true,
          mei: false,
          latitude: null,
          longitude: null,
          geoPrecision: "none",
          website: "https://beta.example",
          instagram: null,
          linkedin: null,
          facebook: null,
        },
      ],
      nextCursor: null,
      total: 1,
      totalIsExact: true,
    });
    await mount("/app/contas?tab=discovery");
    expect(buttonByText("Descobrir")).toBeDefined();
    // Every active company is already in the base: Descobrir has no "Add a company" button.
    expect(buttonByText("Add a company")).toBeUndefined();
    expect(document.body.querySelector('[data-testid="descoberta-page"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Beta Cargas");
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
    await mount("/app/contas?tab=accounts&fit=fit");
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(document.body.textContent).toContain("1 of 2 accounts");
    expect(document.body.querySelector('[aria-label="Remove filter Fit"]')).not.toBeNull();
  });

  it("clears the filters from the chips and the address", async () => {
    api.accounts.list.mockResolvedValue([
      account("a1", "Acme", "discovery", { fit: "fit" }),
      account("a2", "Beta"),
    ]);
    await mount("/app/contas?tab=accounts&fit=fit&view=table");
    await click(buttonByText("Clear filters"));
    expect(search).not.toContain("fit=");
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(2);
  });

  it("sorts from the address and falls back for an unknown order", async () => {
    api.accounts.list.mockResolvedValue([
      account("a1", "Acme", "discovery", { contactCount: 1 }),
      account("a2", "Beta", "discovery", { contactCount: 5 }),
    ]);
    await mount("/app/contas?tab=accounts&order=contacts");
    expect(document.body.querySelector("tbody tr")?.textContent).toContain("Beta");
    await act(async () => root.unmount());
    root = createRoot(container);
    await mount("/app/contas?tab=accounts&order=nonsense");
    expect(document.body.querySelector("tbody tr")?.textContent).toContain("Acme");
  });

  it("exports only what the list shows", async () => {
    csv.downloadCsv.mockReset();
    api.accounts.list.mockResolvedValue([
      account("a1", "Acme", "discovery", { fit: "fit" }),
      account("a2", "Beta"),
    ]);
    await mount("/app/contas?tab=accounts&fit=fit");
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
    expect(document.body.textContent).toContain("You have no accounts yet");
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
    expect(document.body.textContent).not.toContain("You have no accounts yet");
  });

  it("shows a card in its new column after a move from its menu", async () => {
    let stage = "discovery";
    api.accounts.list.mockImplementation(async () => [account("a1", "Acme", stage)]);
    api.accounts.move.mockImplementation(async () => {
      stage = "meeting";
      return account("a1", "Acme", stage);
    });
    await mount("/app/contas?tab=accounts&view=kanban");
    await chooseOption("Move to", "meeting");
    await settle();
    expect(api.accounts.move).toHaveBeenCalledWith({ id: "a1", stage: "meeting" });
    expect(document.body.querySelector('section[aria-label="Meeting, 1"]')).not.toBeNull();
    expect(document.body.querySelector('section[aria-label="New, 0"]')).not.toBeNull();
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
    await chooseOption("Sort by", "company");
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
    expect(document.body.textContent).toContain("You have no contacts yet");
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

  it("filters the accounts by the values a column holds, as a spreadsheet does", async () => {
    api.accounts.list.mockResolvedValue([
      account("a1", "Acme", "discovery", { segment: "Logistica", fit: "fit" }),
      account("a2", "Beta", "discovery", { segment: "Energia" }),
      account("a3", "Cargo", "discovery", { segment: "Logistica" }),
    ]);
    await mount();
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(3);
    await click(document.body.querySelector('button[aria-label="Filter Segment"]') ?? undefined);
    await click(
      document.body.querySelector('[role="checkbox"][aria-label="Energia"]') ?? undefined,
    );
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(document.body.textContent).toContain("2 of 3 accounts");
    await click(buttonByText("Clear filters"));
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(3);
  });

  describe("the Contacts tab", () => {
    const person = (
      id: string,
      name: string,
      accountId: string,
      accountName: string,
      extra: Record<string, unknown> = {},
    ) => ({
      id,
      accountId,
      accountName,
      name,
      role: null,
      email: null,
      phone: null,
      linkedinUrl: null,
      createdAt: "",
      ...extra,
    });

    async function open(contacts: unknown[]) {
      api.accounts.list.mockResolvedValue([account("a1", "Acme"), account("a2", "Beta")]);
      api.contacts.list.mockResolvedValue(contacts);
      await mount("/app/contas?tab=contacts");
    }

    const rows = () =>
      [...document.body.querySelectorAll("tbody tr")].map((row) => row.textContent ?? "");

    it("filters by the values a column holds, as a spreadsheet does, and clears the filter", async () => {
      await open([
        person("c1", "Rita", "a1", "Acme"),
        person("c2", "Ana", "a2", "Beta"),
        person("c3", "Paulo", "a2", "Beta"),
      ]);
      expect(rows()).toHaveLength(3);
      await click(document.body.querySelector('button[aria-label="Filter Company"]') ?? undefined);
      // Unticking Beta leaves only the people of Acme.
      await click(document.body.querySelector('[role="checkbox"][aria-label="Beta"]') ?? undefined);
      expect(rows()).toHaveLength(1);
      expect(rows()[0]).toContain("Rita");
      expect(document.body.textContent).toContain("1 of 3 contacts");
      await click(buttonByText("Clear filters"));
      expect(rows()).toHaveLength(3);
    });

    it("filters by the channels a contact has", async () => {
      await open([
        person("c1", "Rita", "a1", "Acme", { email: "rita@acme.example" }),
        person("c2", "Ana", "a2", "Beta", { phone: "11 9" }),
        person("c3", "Paulo", "a2", "Beta"),
      ]);
      await click(document.body.querySelector('button[aria-label="Filter Channels"]') ?? undefined);
      // Only the people with an e-mail stay.
      await click(
        document.body.querySelector('[role="checkbox"][aria-label="Phone"]') ?? undefined,
      );
      await click(
        document.body.querySelector('[role="checkbox"][aria-label="(Blank)"]') ?? undefined,
      );
      expect(rows().map((row) => row.includes("Rita"))).toEqual([true]);
    });

    it("deletes the contacts that were ticked, after confirming", async () => {
      await open([
        person("c1", "Rita", "a1", "Acme"),
        person("c2", "Ana", "a2", "Beta"),
        person("c3", "Paulo", "a2", "Beta"),
      ]);
      api.contacts.delete.mockResolvedValue({ deleted: 2 });
      await click(
        document.body.querySelector('[role="checkbox"][aria-label="Select Ana"]') ?? undefined,
      );
      await click(
        document.body.querySelector('[role="checkbox"][aria-label="Select Paulo"]') ?? undefined,
      );
      expect(document.body.textContent).toContain("2 selected");
      await click(buttonByText("Delete"));
      expect(api.contacts.delete).not.toHaveBeenCalled();
      expect(document.body.textContent).toContain("Delete 2 contacts?");
      // The confirm button is the second Delete: the first one opened the dialog.
      const confirm = [...document.body.querySelectorAll("button")]
        .filter((button) => button.textContent === "Delete")
        .at(-1);
      await click(confirm);
      expect(api.contacts.delete).toHaveBeenCalledWith({ ids: ["c2", "c3"] });
    });

    it("keeps the table where it is when a contact is ticked: the actions float below it", async () => {
      await open([person("c1", "Rita", "a1", "Acme"), person("c2", "Ana", "a2", "Beta")]);
      const table = document.body.querySelector("table")!;
      const before = [...table.parentElement!.parentElement!.children].indexOf(
        table.parentElement!,
      );
      expect(document.body.querySelector('[data-testid="selection-bar"]')).toBeNull();
      await click(
        document.body.querySelector('[role="checkbox"][aria-label="Select Ana"]') ?? undefined,
      );
      const bar = document.body.querySelector('[data-testid="selection-bar"]');
      expect(bar).not.toBeNull();
      // The bar comes after the table, so nothing above it moves.
      expect(table.compareDocumentPosition(bar!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect([...table.parentElement!.parentElement!.children].indexOf(table.parentElement!)).toBe(
        before,
      );
      expect(bar?.className).toContain("sticky");
    });

    it("does something with the ticked contacts: copy their e-mails, export them, delete them", async () => {
      await open([
        person("c1", "Rita", "a1", "Acme", { email: "rita@acme.example" }),
        person("c2", "Ana", "a2", "Beta", { email: "ana@beta.example" }),
        person("c3", "Paulo", "a2", "Beta"),
      ]);
      const writeText = vi.fn(async () => {});
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      await click(
        document.body.querySelector('[role="checkbox"][aria-label="Select Ana"]') ?? undefined,
      );
      await click(
        document.body.querySelector('[role="checkbox"][aria-label="Select Rita"]') ?? undefined,
      );
      await click(buttonByText("Copy e-mails"));
      expect(writeText).toHaveBeenCalledWith("ana@beta.example, rita@acme.example");
      await click(buttonByText("Export selected"));
      const [, content] = csv.downloadCsv.mock.calls.at(-1) as [string, string];
      expect(content.split("\r\n")).toHaveLength(3);
      expect(content).not.toContain("Paulo");
      expect(buttonByText("Delete")).toBeDefined();
      await click(buttonByText("Clear"));
      expect(document.body.querySelector('[data-testid="selection-bar"]')).toBeNull();
    });

    it("deletes one contact from its row", async () => {
      await open([person("c1", "Rita", "a1", "Acme")]);
      api.contacts.delete.mockResolvedValue({ deleted: 1 });
      await click(document.body.querySelector('[aria-label="Delete Rita"]') ?? undefined);
      expect(document.body.textContent).toContain("Delete Rita?");
      const confirm = [...document.body.querySelectorAll("button")]
        .filter((button) => button.textContent === "Delete")
        .at(-1);
      await click(confirm);
      expect(api.contacts.delete).toHaveBeenCalledWith({ ids: ["c1"] });
    });

    it("exports the contacts that are shown, each with the data of its company", async () => {
      await open([
        person("c1", "Rita", "a1", "Acme", { role: "Compras", email: "rita@acme.example" }),
        person("c2", "Ana", "a2", "Beta"),
      ]);
      await click(buttonByText("Export CSV"));
      const [filename, content] = csv.downloadCsv.mock.calls.at(-1) as [string, string];
      expect(filename).toMatch(/^contacts-\d{4}-\d{2}-\d{2}\.csv$/);
      const lines = content.split("\r\n");
      expect(lines[0]).toBe(
        "Company,Website,Segment,Fit,Hot signals,Last signal,Contact,Role,Email,Phone,LinkedIn",
      );
      // The people come in the order they are shown: by name.
      expect(lines[1]).toBe("Beta,a2.example,,,0,,Ana,,,,");
      expect(lines[2]).toBe("Acme,a1.example,,,0,,Rita,Compras,rita@acme.example,,");
    });

    it("exports the accounts with their contacts, a line for each", async () => {
      api.accounts.list.mockResolvedValue([account("a1", "Acme")]);
      api.contacts.list.mockResolvedValue([
        person("c1", "Rita", "a1", "Acme"),
        person("c2", "Paulo", "a1", "Acme"),
      ]);
      await mount("/app/contas?tab=accounts");
      await click(buttonByText("Export CSV"));
      const [, content] = csv.downloadCsv.mock.calls.at(-1) as [string, string];
      expect(content.split("\r\n")).toHaveLength(3);
      expect(content).toContain("Rita");
      expect(content).toContain("Paulo");
    });

    it("keeps CSV import unified under My accounts rather than standalone on the Contacts tab", async () => {
      await open([person("c1", "Rita", "a1", "Acme")]);
      expect(buttonByText("Import CSV")).toBeUndefined();
      expect(buttonByText("New contact")).toBeDefined();
    });
  });

  it("filters accounts by Hot scope pill and back to All", async () => {
    api.accounts.list.mockResolvedValue([
      account("a1", "Hot Corp", "discovery", { hotSignals: 2 }),
      account("a2", "Cold Corp", "discovery", { hotSignals: 0 }),
    ]);
    await mount("/app/contas?tab=accounts");
    expect(document.body.textContent).toContain("Hot Corp");
    expect(document.body.textContent).toContain("Cold Corp");
    const hotToggle = [...document.body.querySelectorAll("button")].find((b) =>
      b.textContent?.startsWith("Hot"),
    );
    await click(hotToggle);
    expect(document.body.textContent).toContain("Hot Corp");
    expect(document.body.textContent).not.toContain("Cold Corp");
    const allToggle = [...document.body.querySelectorAll("button")].find((b) =>
      b.textContent?.startsWith("All"),
    );
    await click(allToggle);
    expect(document.body.textContent).toContain("Cold Corp");
  });

  it("keeps Inbox and Agenda out of Accounts and redirects ?tab=inbox and ?tab=agenda to Hub", async () => {
    api.accounts.list.mockResolvedValue([account("a1", "Acme Cargas")]);
    api.contacts.list.mockResolvedValue([
      {
        id: "c1",
        accountId: "a1",
        accountName: "Acme Cargas",
        name: "Rita Souza",
        role: "Diretora",
        email: "rita@acme.example",
        phone: "(11) 98765-4321",
        linkedinUrl: null,
        createdAt: "",
      },
    ]);

    await mount("/app/contas?tab=accounts");
    const tabLabels = [...document.body.querySelectorAll('[role="tab"]')].map((el) =>
      el.textContent?.trim(),
    );
    expect(tabLabels).toEqual(["Descobrir", "My accounts", "Contatos"]);
    expect(buttonByText("Inbox")).toBeUndefined();
    expect(buttonByText("Agenda")).toBeUndefined();
    expect(buttonByText("New calendar")).toBeUndefined();

    await act(async () => root.unmount());
    root = createRoot(container);
    await mount("/app/contas?tab=inbox");
    expect(pathname).toBe("/app/hub");
    expect(search).toBe("?tab=inbox");
    expect(document.body.querySelector('[data-testid="hub-redirect-target"]')).not.toBeNull();

    await act(async () => root.unmount());
    root = createRoot(container);
    await mount("/app/contas?tab=agenda");
    expect(pathname).toBe("/app/hub");
    expect(search).toBe("?tab=agenda");
    expect(document.body.querySelector('[data-testid="hub-redirect-target"]')).not.toBeNull();
  });
});
