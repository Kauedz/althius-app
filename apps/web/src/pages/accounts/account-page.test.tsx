// @vitest-environment jsdom

import { committeeCreditsCeiling } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const translate = (parts: unknown, ...values: unknown[]) => {
    if (typeof parts === "string") return parts;
    if (parts && typeof parts === "object" && !Array.isArray(parts)) {
      const descriptor = parts as {
        id?: string;
        message?: string;
        values?: Record<string, unknown>;
      };
      const vals = (values[0] as Record<string, unknown> | undefined) ?? descriptor.values ?? {};
      return String(descriptor.message ?? descriptor.id ?? "").replace(
        /\{(\w+)\}/g,
        (_, key: string) => String(vals[key] ?? `{${key}}`),
      );
    }
    const strings = parts as TemplateStringsArray;
    return strings.reduce(
      (text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`,
      "",
    );
  };
  return {
    useLingui: () => ({ t: translate, _: translate, i18n: { _: translate, t: translate } }),
    Trans: (props: {
      children?: ReactNode;
      message?: string;
      id?: string;
      values?: Record<string, unknown>;
    }) => {
      if (props.children != null) return props.children;
      const template = props.message ?? props.id ?? "";
      const values = props.values ?? {};
      return String(template).replace(/\{(\w+)\}/g, (_, key: string) =>
        String(values[key] ?? `{${key}}`),
      );
    },
  };
});
vi.mock("@lingui/react", () => {
  const translate = (parts: unknown, ...values: unknown[]) => {
    if (typeof parts === "string") return parts;
    if (parts && typeof parts === "object" && !Array.isArray(parts)) {
      const descriptor = parts as {
        id?: string;
        message?: string;
        values?: Record<string, unknown>;
      };
      const vals = (values[0] as Record<string, unknown> | undefined) ?? descriptor.values ?? {};
      return String(descriptor.message ?? descriptor.id ?? "").replace(
        /\{(\w+)\}/g,
        (_, key: string) => String(vals[key] ?? `{${key}}`),
      );
    }
    const strings = parts as TemplateStringsArray;
    return strings.reduce(
      (text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`,
      "",
    );
  };
  return {
    useLingui: () => ({ t: translate, _: translate, i18n: { _: translate, t: translate } }),
    Trans: (props: {
      children?: ReactNode;
      message?: string;
      id?: string;
      values?: Record<string, unknown>;
    }) => {
      if (props.children != null) return props.children;
      const template = props.message ?? props.id ?? "";
      const values = props.values ?? {};
      return String(template).replace(/\{(\w+)\}/g, (_, key: string) =>
        String(values[key] ?? `{${key}}`),
      );
    },
  };
});

const api = vi.hoisted(() => ({
  accounts: {
    get: vi.fn(),
    list: vi.fn(),
    move: vi.fn(),
    win: vi.fn(),
    transfer: vi.fn(),
    restore: vi.fn(),
    subscribe: vi.fn(),
    setLocation: vi.fn(),
  },
  me: vi.fn(async () => ({ userId: "u-1", isSpaceOwner: true, isAdmin: false })),
  spaces: {
    members: {
      list: vi.fn(async () => ({
        members: [
          { userId: "u-1", name: "Alice" },
          { userId: "u-2", name: "Bruno" },
        ],
        invitations: [],
        seats: { used: 2, limit: null },
        canManage: true,
        yourRole: "owner",
      })),
    },
  },
  contacts: { list: vi.fn(), create: vi.fn() },
  signals: { list: vi.fn() },
  interactions: {
    list: vi.fn(),
    create: vi.fn(),
    flip: vi.fn(),
    threadStates: vi.fn(async () => []),
  },
  approvals: { list: vi.fn(async () => []) },
  replies: {
    list: vi.fn(async () => ({ items: [], unread: 0 })),
    read: vi.fn(async () => ({ ok: true })),
    watching: vi.fn(async () => []),
    watch: vi.fn(async (input: unknown) => input),
  },
  notes: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), sync: vi.fn() },
  crm: { destinations: vi.fn(), check: vi.fn(), confirm: vi.fn(), import: vi.fn() },
  bots: { list: vi.fn() },
  sequences: { list: vi.fn(), approve: vi.fn() },
  threads: {
    send: vi.fn(),
    head: vi.fn(async () => ({ threadId: "t-1", cursor: 1 })),
    get: vi.fn(async () => ({
      threadId: "t-1",
      cursor: 1,
      messages: [],
      hasMore: false,
      activeRun: null,
    })),
    subscribe: vi.fn(async () => ({
      [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }),
    })),
  },
  connections: { list: vi.fn(async () => []) },
  senderAccounts: { list: vi.fn(async () => []) },
  bookings: { list: vi.fn(async () => []) },
  lgpd: { status: vi.fn(async () => ({ accepted: false })), accept: vi.fn() },
}));
vi.mock("../../lib/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));

import { AccountPage } from "./account-page";

const detail = (overrides: Record<string, unknown> = {}) => ({
  id: "acc-1",
  spaceId: "s",
  name: "Acme Cargas",
  domain: "acme.example",
  segment: "Logística",
  fit: "fit",
  stage: "discovery",
  hotSignals: 2,
  lastSignal: null,
  lastContactAt: null,
  contactCount: 0,
  committee: [],
  createdByBotId: "bot-1",
  createdByUserId: null,
  createdByName: "Prospectora",
  archivedAt: null,
  createdAt: "",
  updatedAt: "",
  ...overrides,
});

let container: HTMLDivElement;
let root: Root;

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

async function mount(state?: unknown, search = "") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[{ pathname: "/app/contas/acc-1", search, state }]}>
          <AccountPage accountId="acc-1" />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await settle();
}

async function openTab(name: string) {
  const tab = [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((el) =>
    el.textContent?.includes(name),
  );
  expect(tab).toBeTruthy();
  await act(async () => tab?.click());
  await settle();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  for (const group of [
    api.accounts,
    api.contacts,
    api.signals,
    api.interactions,
    api.notes,
    api.crm,
    api.bots,
    api.threads,
    api.sequences,
  ]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  api.accounts.list.mockResolvedValue([]);
  api.contacts.list.mockResolvedValue([]);
  api.signals.list.mockResolvedValue([]);
  api.interactions.list.mockResolvedValue([]);
  api.notes.list.mockResolvedValue([]);
  api.crm.destinations.mockResolvedValue([]);
  api.bots.list.mockResolvedValue([]);
  api.sequences.list.mockResolvedValue([]);
  api.accounts.subscribe.mockResolvedValue({
    [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }),
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("AccountPage", () => {
  describe("opened from a contact's name", () => {
    const person = (id: string, name: string) => ({
      id,
      accountId: "acc-1",
      accountName: "Acme Cargas",
      name,
      role: null,
      email: null,
      phone: null,
      linkedinUrl: null,
      createdAt: "",
    });

    it("scrolls to that contact and marks the row for a moment", async () => {
      const scrolled: Element[] = [];
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function scroll(this: Element) {
        scrolled.push(this);
      };
      try {
        api.accounts.get.mockResolvedValue(detail());
        api.contacts.list.mockResolvedValue([
          person("c-1", "Rita Souza"),
          person("c-2", "Paulo Dias"),
        ]);
        await mount(undefined, "?contact=c-2");
        expect(scrolled).toHaveLength(1);
        const row = scrolled[0] as HTMLElement;
        expect(row.getAttribute("data-contact-id")).toBe("c-2");
        expect(row.textContent).toContain("Paulo Dias");
        expect(row.dataset.found).toBe("true");
      } finally {
        Element.prototype.scrollIntoView = original;
      }
    });

    it("stays where it is when the page was not opened from a contact", async () => {
      const scrolled: Element[] = [];
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function scroll(this: Element) {
        scrolled.push(this);
      };
      try {
        api.accounts.get.mockResolvedValue(detail());
        api.contacts.list.mockResolvedValue([person("c-1", "Rita Souza")]);
        await mount();
        expect(scrolled).toHaveLength(0);
      } finally {
        Element.prototype.scrollIntoView = original;
      }
    });
  });

  it("puts the buying committee right after the contacts on the Contacts tab", async () => {
    api.accounts.get.mockResolvedValue(detail());
    await mount();
    await openTab("Contacts");
    const sections = [...container.querySelectorAll("section[id]")].map((section) => section.id);
    expect(sections.indexOf("committee")).toBe(sections.indexOf("contacts") + 1);
    expect(sections).toContain("location");
    expect(sections).toContain("registry");
  });

  it("shows the header of the account and details in the sidebar", async () => {
    api.accounts.get.mockResolvedValue(detail());
    await mount();
    expect(container.querySelector("h2")?.textContent).toBe("Acme Cargas");
    const site = container.querySelector<HTMLAnchorElement>('a[href="https://acme.example"]');
    expect(site?.getAttribute("rel")).toContain("noopener");
    expect(container.textContent).toContain("Logística");
    expect(container.querySelector("#details")?.textContent).toContain("Prospectora");
    // The signal score out of 100, with what makes it, and never "hot" or "cold" in words.
    expect(
      container.querySelector('[data-testid="signal-score"]')?.getAttribute("aria-label"),
    ).toContain("Signal score");
  });

  it("says the reasons for the score in the open, since touch cannot hover", async () => {
    api.accounts.get.mockResolvedValue(detail());
    api.signals.list.mockResolvedValue([
      {
        id: "s-1",
        accountId: "acc-1",
        phrase: "Opened 3 jobs",
        source: "linkedin",
        firedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
        valid: true,
      },
    ]);
    await mount();
    expect(container.querySelector('[data-testid="signal-score-reasons"]')?.textContent).toBe(
      "1 signal in the last 15 days.",
    );
  });

  it("shows the signals on the Signals tab and the contacts of this account on Contacts and sidebar People", async () => {
    api.accounts.get.mockResolvedValue(detail());
    api.signals.list.mockResolvedValue([
      {
        id: "s-1",
        accountId: "acc-1",
        phrase: "Hired a head of sales",
        source: null,
        firedAt: "2026-10-30T00:00:00.000Z",
        valid: true,
      },
    ]);
    api.contacts.list.mockResolvedValue([
      {
        id: "c-1",
        accountId: "acc-1",
        accountName: "Acme Cargas",
        name: "Rita Souza",
        role: "CFO",
        email: null,
        phone: null,
        linkedinUrl: null,
        createdAt: "",
      },
      {
        id: "c-2",
        accountId: "acc-2",
        accountName: "Other",
        name: "Paulo Lima",
        role: null,
        email: null,
        phone: null,
        linkedinUrl: null,
        createdAt: "",
      },
    ]);
    await mount();
    expect(api.signals.list).toHaveBeenCalledWith({ accountId: "acc-1" }, expect.anything());
    expect(container.querySelector("#signals")?.textContent).toContain("Hired a head of sales");
    const peopleSidebar = container.querySelector("#people")?.textContent ?? "";
    expect(peopleSidebar).toContain("Rita Souza");
    expect(peopleSidebar).not.toContain("Paulo Lima");
    await openTab("Contacts");
    const contacts = container.querySelector("#contacts")?.textContent ?? "";
    expect(contacts).toContain("Rita Souza");
    expect(contacts).not.toContain("Paulo Lima");
  });

  it("does not count suggested contacts in the contacts section header badge", async () => {
    api.accounts.get.mockResolvedValue(detail());
    api.contacts.list.mockResolvedValue([
      {
        id: "c-sug",
        accountId: "acc-1",
        accountName: "Acme Cargas",
        name: "Daniel Rodrigues",
        role: "CEO",
        email: null,
        phone: null,
        linkedinUrl: null,
        committeeStatus: "suggested",
        createdAt: "",
      },
    ]);
    await mount();
    await openTab("Contacts");
    const contactsSection = container.querySelector("#contacts");
    const countBadge = contactsSection?.querySelector("[data-slot='badge'], .tabular-nums");
    expect(countBadge).toBeNull();
    expect(contactsSection?.textContent).toContain("No contacts yet");
  });

  it("asks the first bot to search for new signals and opens its conversation", async () => {
    api.accounts.get.mockResolvedValue(detail());
    api.bots.list.mockResolvedValue([{ id: "b-1", name: "Chief" }]);
    api.threads.send.mockResolvedValue({ taskId: "t", runId: "r", seq: 1 });
    await mount();
    const search = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Search for new signals",
    );
    await act(async () => search?.click());
    const go = [...document.body.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Search now",
    );
    await act(async () => go?.click());
    const sent = api.threads.send.mock.calls[0] as unknown as [{ botId: string; text: string }];
    expect(sent[0].botId).toBe("b-1");
    expect(sent[0].text).toContain("Acme Cargas");
  });

  it("asks the bot to enrich the account from the Contacts tab, showing credit ceiling and opening its conversation", async () => {
    api.accounts.get.mockResolvedValue(detail());
    api.bots.list.mockResolvedValue([{ id: "b-1", name: "Chief" }]);
    api.threads.send.mockResolvedValue({ taskId: "t", runId: "r", seq: 1 });
    await mount();
    await openTab("Contacts");
    expect(container.textContent).toContain(`Reserves ${committeeCreditsCeiling(3)} credits`);
    const enrich = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Enrich account"),
    );
    expect(enrich).toBeTruthy();
    await act(async () => enrich?.click());
    const sent = api.threads.send.mock.calls[0] as unknown as [
      { botId: string; text: string; agentContext?: string },
    ];
    expect(sent[0].botId).toBe("b-1");
    expect(sent[0].text).toContain("Enrich Acme Cargas");
    expect(sent[0].text).toContain(
      "find the website, CNPJ, company size and the buying committee with verified contacts.",
    );
    expect(sent[0].text).not.toContain("acc-1");
    expect(sent[0].text).not.toMatch(/acc-\d|cmw[a-z0-9]+/i);
  });

  it("explains why look up is disabled when the account has no CNPJ", async () => {
    api.accounts.get.mockResolvedValue(detail({ legalIdentifier: null, registry: null }));
    api.bots.list.mockResolvedValue([{ id: "b-1", name: "Chief" }]);
    await mount();
    expect(container.textContent).toContain("Add the company's CNPJ to look it up.");
    const lookup = [...container.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Look up",
    );
    expect(lookup?.hasAttribute("disabled")).toBe(true);
    const addCnpj = [...container.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Add CNPJ",
    );
    expect(addCnpj).toBeTruthy();
  });

  it("asks the bot to find the buying committee once the data term is accepted, and opens its conversation", async () => {
    api.accounts.get.mockResolvedValue(detail());
    api.bots.list.mockResolvedValue([{ id: "b-1", name: "Chief" }]);
    api.threads.send.mockResolvedValue({ taskId: "t", runId: "r", seq: 1 });
    api.lgpd.status.mockResolvedValue({ accepted: true });
    await mount();
    await openTab("Contacts");
    const find = [...container.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Find committee",
    );
    expect(find).toBeTruthy();
    await act(async () => find?.click());
    const sent = api.threads.send.mock.calls[0] as unknown as [
      {
        botId: string;
        text: string;
        agentContext?: string;
        enrichmentRequest?: { people: number; providers: Record<string, string> };
      },
    ];
    expect(sent[0].botId).toBe("b-1");
    expect(sent[0].text).toContain("buying committee");
    expect(sent[0].text).toContain("Acme Cargas");
    expect(sent[0].text).not.toContain("committee_find");
    expect(sent[0].text).not.toMatch(/acc-\d|cmw[a-z0-9]+/i);
    expect(sent[0].agentContext).toContain("committee_partners");
    expect(sent[0].enrichmentRequest).toMatchObject({
      people: 3,
      providers: { profiles: "all", emails: "all", public: "althius", phones: "all" },
    });
  });

  it("offers no committee search on an archived account", async () => {
    api.accounts.get.mockResolvedValue(detail({ archivedAt: "2026-11-01T00:00:00.000Z" }));
    api.bots.list.mockResolvedValue([{ id: "b-1", name: "Chief" }]);
    await mount();
    await openTab("Contacts");
    expect(container.textContent).not.toContain("Find committee");
  });

  it("shows the sequence of this account on the Sequences tab and lets the person approve it", async () => {
    api.accounts.get.mockResolvedValue(detail());
    api.sequences.list.mockResolvedValue([
      {
        id: "seq-1",
        accountId: "acc-1",
        accountName: "Acme Cargas",
        name: "Acme outreach",
        status: "proposed",
        pauseReason: null,
        endedBy: null,
        approvedAt: null,
        createdByName: "Chief",
        createdAt: "",
        schedule: {
          timezone: "America/Sao_Paulo",
          days: [1, 2, 3, 4, 5],
          windowStart: "09:00",
          windowEnd: "17:00",
          dailyLimit: 3,
          intervalMinutes: 30,
          sendOnHolidays: false,
        },
        steps: [],
      },
    ]);
    api.sequences.approve.mockResolvedValue({});
    await mount();
    expect(api.sequences.list).toHaveBeenCalledWith({ accountId: "acc-1" }, expect.anything());
    await openTab("Sequences");
    expect(container.querySelector("#sequence")?.textContent).toContain("Acme outreach");
    const approve = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Approve",
    );
    await act(async () => approve?.click());
    expect(api.sequences.approve).toHaveBeenCalledWith({ id: "seq-1" });
  });

  it("combines notes and interactions in the Interactions & notes tab", async () => {
    api.accounts.get.mockResolvedValue(detail());
    api.notes.list.mockResolvedValue([
      {
        id: "n-1",
        body: "Asked for proposal",
        authorName: "Alice",
        crmLabel: null,
        occurredAt: "2026-11-10T10:00:00.000Z",
        editable: true,
      },
    ]);
    await mount();
    await openTab("Interactions & notes");
    expect(container.querySelector("#notes")?.textContent).toContain("Asked for proposal");
    expect(container.querySelector("#interactions")).not.toBeNull();
  });

  it("allows changing stage and transferring owner from the Details sidebar", async () => {
    api.accounts.get.mockResolvedValue(
      detail({ assignedUserId: "u-1", assignedUserName: "Alice" }),
    );
    api.accounts.move.mockResolvedValue(detail({ stage: "meeting" }));
    api.accounts.transfer.mockResolvedValue(
      detail({ assignedUserId: "u-2", assignedUserName: "Bruno" }),
    );
    await mount();
    const stageTrigger = container.querySelector<HTMLElement>(
      '[aria-label="Change stage for Acme Cargas"]',
    );
    await act(async () => stageTrigger?.click());
    const meetingItem = [...document.body.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent === "Meeting",
    ) as HTMLElement | undefined;
    await act(async () => meetingItem?.click());
    expect(api.accounts.move).toHaveBeenCalledWith({ id: "acc-1", stage: "meeting" });

    const ownerTrigger = container.querySelector<HTMLElement>(
      '[aria-label="Transfer Acme Cargas owner"]',
    );
    await act(async () => ownerTrigger?.click());
    const brunoItem = [...document.body.querySelectorAll('[role="menuitem"]')].find((item) =>
      item.textContent?.includes("Bruno"),
    ) as HTMLElement | undefined;
    await act(async () => brunoItem?.click());
    expect(api.accounts.transfer).toHaveBeenCalledWith({ id: "acc-1", assignedUserId: "u-2" });
  });

  it("shows a not-found page for an unknown id", async () => {
    api.accounts.get.mockRejectedValue(new Error("Account not found."));
    await mount();
    expect(container.textContent).toContain("Account not found");
    expect(container.querySelector("h2")).toBeNull();
  });

  it("links back to the list, keeping the filters it came from", async () => {
    api.accounts.get.mockResolvedValue(detail());
    await mount({ from: "/app/contas?fit=fit&view=kanban" });
    const back = container.querySelector<HTMLAnchorElement>('a[href^="/app/contas?"]');
    expect(back?.getAttribute("href")).toBe("/app/contas?fit=fit&view=kanban");
  });

  it("falls back to the plain list when it was opened by address", async () => {
    api.accounts.get.mockResolvedValue(detail());
    await mount();
    expect(container.querySelector('a[href="/app/contas"]')).not.toBeNull();
  });

  it("shows a short archived notice with Restore", async () => {
    api.accounts.get.mockResolvedValue(detail({ archivedAt: "2026-10-31T00:00:00.000Z" }));
    api.accounts.restore.mockResolvedValue(detail());
    await mount();
    expect(container.textContent).toContain("This account is archived");
    const restore = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Restore",
    );
    await act(async () => restore?.click());
    expect(api.accounts.restore).toHaveBeenCalledWith({ id: "acc-1" });
  });

  it("has a Location section that shows the address when there is one", async () => {
    api.accounts.get.mockResolvedValue(
      detail({
        location: {
          street: "Avenida Paulista",
          number: "1000",
          city: "São Paulo",
          state: "SP",
          postalCode: "01310100",
          country: "BR",
          source: "registry",
        },
      }),
    );
    await mount();
    const section = container.querySelector("#location");
    expect(section?.textContent).toContain("Location");
    expect(section?.textContent).toContain("Avenida Paulista, 1000");
    expect(section?.querySelector('a[href*="google.com/maps"]')).not.toBeNull();
  });

  it("keeps the Location section for an account with no address, offering the CEP", async () => {
    api.accounts.get.mockResolvedValue(detail({ location: null }));
    await mount();
    const section = container.querySelector("#location");
    expect(section?.textContent).toContain("No address yet.");
    expect(section?.querySelector('input[aria-label="CEP"]')).not.toBeNull();
  });

  it("keeps Scheduled meetings and commercial inbox controls out of AccountPage even when Hub flags are on", async () => {
    api.accounts.get.mockResolvedValue(detail());
    api.contacts.list.mockResolvedValue([
      {
        id: "c-1",
        accountId: "acc-1",
        accountName: "Acme Cargas",
        name: "Rita Souza",
        role: "CFO",
        email: "rita@acme.example",
        phone: "(11) 91234-5678",
        linkedinUrl: null,
        createdAt: "",
      },
    ]);
    api.interactions.list.mockResolvedValue([
      {
        id: "in-1",
        accountId: "acc-1",
        contactId: "c-1",
        kind: "message_received",
        channel: "whatsapp",
        occurredAt: "2026-10-20T12:00:00.000Z",
        note: "Oi!",
        origin: "bridge",
      },
    ]);
    await mount();
    await openTab("Interactions & notes");
    expect(api.bookings.list).not.toHaveBeenCalled();
    expect(api.interactions.threadStates).not.toHaveBeenCalled();
    expect(api.approvals.list).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="account-bookings"]')).toBeNull();
    expect(container.querySelector('[data-testid="inbox-workflow-filters"]')).toBeNull();
    expect(container.querySelector('[data-testid="inbox-pending-approval"]')).toBeNull();
    expect(container.querySelector('[data-testid="inbox-reply-composer"]')).toBeNull();
    expect(container.querySelector('[data-testid="inbox-no-sender-fallback"]')).toBeNull();
    expect(container.querySelector('[data-testid="inbox-mark-read"]')).toBeNull();
    expect(container.querySelector('[data-testid="inbox-assign-member"]')).toBeNull();
    // The interactions section has no link out to an inbox.
    expect(container.querySelector('a[href="/app/memoria"]')).toBeNull();
    expect(container.textContent).not.toContain("Abrir caixa de entrada");
  });
});
