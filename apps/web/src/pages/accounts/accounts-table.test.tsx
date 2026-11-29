// @vitest-environment jsdom

import { LinkFaviconsContext } from "@althius/chat-ui/web";
import type { Account, Contact } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { AccountsTable } from "./accounts-table";
import { ContactsTable } from "./contacts-table";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const show = (node: ReactNode) => act(async () => root.render(<MemoryRouter>{node}</MemoryRouter>));

const account = (overrides: Partial<Account> = {}): Account => ({
  id: "a1",
  spaceId: "s",
  name: "Acme Cargas",
  domain: "acme.example",
  segment: null,
  fit: "fit",
  stage: "reaching_out",
  hotSignals: 2,
  lastSignal: { phrase: "Opened 3 jobs", firedAt: "2026-10-30T00:00:00.000Z", source: null },
  lastContactAt: null,
  contactCount: 4,
  committee: ["Ana Lima", "Bruno Reis", "Carla Dias"],
  createdByBotId: null,
  createdByUserId: null,
  archivedAt: null,
  createdAt: "",
  updatedAt: "",
  ...overrides,
});

const contact = (overrides: Partial<Contact> = {}): Contact => ({
  id: "c1",
  accountId: "a1",
  accountName: "Acme Cargas",
  name: "Ana Lima",
  role: "CFO",
  email: "ana@acme.example",
  phone: null,
  linkedinUrl: "https://linkedin.example/in/ana",
  committeeRole: null,
  committeeStatus: null,
  createdAt: "",
  ...overrides,
});

describe("AccountsTable", () => {
  it("draws each company's logo from its own site", async () => {
    const load = vi.fn(async () => ({ icon: "data:image/png;base64,AAAA" }));
    await show(
      <LinkFaviconsContext.Provider value={{ endpoint: "table-logo", load }}>
        <AccountsTable accounts={[account({ domain: "acme.example" })]} />
      </LinkFaviconsContext.Provider>,
    );
    expect(load).toHaveBeenCalledWith("https://acme.example");
    expect(container.querySelector("tbody img")?.getAttribute("src")).toBe(
      "data:image/png;base64,AAAA",
    );
  });

  it("shows Never when there is no contact yet and the date once there is one", async () => {
    await show(
      <AccountsTable
        accounts={[
          account({ id: "a1", lastContactAt: null }),
          account({ id: "a2", name: "Beta", lastContactAt: "2026-10-20T00:00:00.000Z" }),
        ]}
      />,
    );
    const lasts = [...container.querySelectorAll("tbody tr")].map(
      (row) => row.querySelectorAll("td")[8]?.textContent,
    );
    expect(lasts[0]).toBe("Never");
    expect(lasts[1]).toBe(new Date("2026-10-20T00:00:00.000Z").toLocaleDateString());
  });

  it("lists the prototype columns in order", async () => {
    await show(<AccountsTable accounts={[account()]} />);
    const heads = [...container.querySelectorAll("th")].map((th) => th.textContent);
    expect(heads).toEqual([
      "Company",
      "Heat",
      "Fit",
      "Stage",
      "Owner",
      "Contacts",
      "Last signal",
      "Segment",
      "Last contact",
    ]);
  });

  it("renders one row per account and displays the stage with its highlighter scribble", async () => {
    await show(
      <AccountsTable
        accounts={[
          account({ stage: "discovery" }),
          account({ id: "a2", name: "Beta", stage: "meeting" }),
        ]}
      />,
    );
    const rows = container.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(2);
    const firstStage = rows[0]?.querySelectorAll("td")[3];
    const secondStage = rows[1]?.querySelectorAll("td")[3];
    expect(firstStage?.textContent).toBe("New");
    expect(secondStage?.textContent).toBe("Meeting");
    const firstSvg = firstStage?.querySelector('[data-stage="discovery"] svg');
    const secondSvg = secondStage?.querySelector('[data-stage="meeting"] svg');
    expect(firstSvg).not.toBeNull();
    expect(secondSvg).not.toBeNull();
    expect(firstSvg?.getAttribute("class")).toContain("size-full");
    expect(firstSvg?.querySelector("path")?.getAttribute("fill")).toBe("var(--stage-discovery)");
  });

  it("lets the user change stage directly from the table", async () => {
    const onMove = vi.fn();
    await show(
      <AccountsTable accounts={[account({ id: "a1", stage: "discovery" })]} onMove={onMove} />,
    );
    const trigger = container.querySelector<HTMLElement>(
      '[aria-label="Change stage for Acme Cargas"]',
    );
    expect(trigger).not.toBeNull();
    await act(async () => trigger?.click());
    const meetingItem = [...document.body.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent === "Meeting",
    ) as HTMLElement | undefined;
    expect(meetingItem).toBeDefined();
    await act(async () => meetingItem?.click());
    expect(onMove).toHaveBeenCalledWith("a1", "meeting");
  });

  it("shows the owner column and allows transferring ownership when permitted", async () => {
    const onTransfer = vi.fn();
    await show(
      <AccountsTable
        accounts={[account({ id: "a1", assignedUserId: "u1", assignedUserName: "Alice Silva" })]}
        members={[
          { userId: "u1", name: "Alice Silva" },
          { userId: "u2", name: "Bruno Costa" },
        ]}
        canTransfer={() => true}
        onTransfer={onTransfer}
      />,
    );
    const ownerCell = container.querySelectorAll("tbody tr td")[4];
    expect(ownerCell?.textContent).toContain("Alice Silva");
    const trigger = container.querySelector<HTMLElement>(
      '[aria-label="Transfer Acme Cargas owner"]',
    );
    await act(async () => trigger?.click());
    const bruno = [...document.body.querySelectorAll('[role="menuitem"]')].find((item) =>
      item.textContent?.includes("Bruno Costa"),
    ) as HTMLElement | undefined;
    expect(bruno).toBeDefined();
    await act(async () => bruno?.click());
    expect(onTransfer).toHaveBeenCalledWith("a1", "u2");
  });

  it("shows the contact count beside the avatar stack", async () => {
    await show(<AccountsTable accounts={[account({ contactCount: 4 })]} />);
    const cell = container.querySelectorAll("tbody tr td")[5];
    expect(cell?.querySelectorAll('[role="img"]')).toHaveLength(3);
    expect(cell?.textContent).toContain("4");
  });

  it("shows the segment or a dash", async () => {
    await show(
      <AccountsTable
        accounts={[account({ segment: "Logística" }), account({ id: "a2", segment: null })]}
      />,
    );
    const rows = container.querySelectorAll("tbody tr");
    const segment = (row: Element | undefined) => row?.querySelectorAll("td")[7]?.textContent;
    expect(segment(rows[0])).toBe("Logística");
    expect(segment(rows[1])).toBe("—");
  });

  it("offers Archive per row and reports the account", async () => {
    const onArchive = vi.fn();
    await show(<AccountsTable accounts={[account()]} onArchive={onArchive} />);
    const archive = container.querySelector<HTMLElement>('[aria-label="Archive Acme Cargas"]');
    expect(archive).not.toBeNull();
    await act(async () => archive?.click());
    expect(onArchive).toHaveBeenCalledWith(expect.objectContaining({ id: "a1" }));
  });

  it("offers Restore per row in the archived view", async () => {
    const onRestore = vi.fn();
    await show(<AccountsTable accounts={[account()]} onRestore={onRestore} />);
    const restore = container.querySelector<HTMLElement>('[aria-label="Restore Acme Cargas"]');
    await act(async () => restore?.click());
    expect(onRestore).toHaveBeenCalledWith(expect.objectContaining({ id: "a1" }));
    expect(container.querySelector('[aria-label^="Archive"]')).toBeNull();
  });

  it("keeps the header and the company column sticky", async () => {
    await show(<AccountsTable accounts={[account()]} />);
    expect(container.querySelector("th")?.className).toContain("sticky");
    expect(container.querySelector("tbody td")?.className).toContain("sticky");
  });

  it("links the company name to the account page and keeps actions sticky", async () => {
    await show(<AccountsTable accounts={[account()]} onArchive={vi.fn()} />);
    const link = container.querySelector<HTMLAnchorElement>('a[href="/app/contas/a1"]');
    expect(link?.textContent).toBe("Acme Cargas");
    const actionsCell = container.querySelector("tbody tr td:last-child");
    expect(actionsCell?.className).toContain("sticky");
    expect(actionsCell?.className).toContain("right-0");
    expect(actionsCell?.className).toContain("bg-background");
  });

  it("shows the last signal phrase or a dash", async () => {
    await show(<AccountsTable accounts={[account(), account({ id: "a2", lastSignal: null })]} />);
    const rows = container.querySelectorAll("tbody tr");
    expect(rows[0]?.textContent).toContain("Opened 3 jobs");
    expect(rows[1]?.querySelectorAll("td")[6]?.textContent).toBe("—");
  });
});

describe("the highlight of a row", () => {
  it("reaches the first column too, which stays put on scroll and so has a background of its own", async () => {
    await show(<ContactsTable contacts={[contact()]} />);
    const row = container.querySelector("tbody tr");
    expect(row?.classList.contains("group/row")).toBe(true);
    const first = row?.querySelector("td");
    expect(first?.className).toContain("sticky");
    expect(first?.className).toContain("group-hover/row:before:opacity-100");
  });
});

describe("ContactsTable", () => {
  it("makes the name a link to the company page, opening scrolled to that contact", async () => {
    await show(<ContactsTable contacts={[contact()]} />);
    const link = container.querySelector<HTMLAnchorElement>('tbody a[href^="/app/contas/"]');
    expect(link?.textContent).toBe("Ana Lima");
    expect(link?.getAttribute("href")).toBe("/app/contas/a1?contact=c1");
  });

  it("leaves the name plain on the company's own page, where it already is", async () => {
    await show(<ContactsTable contacts={[contact()]} showCompany={false} />);
    expect(container.querySelector('tbody a[href^="/app/contas/"]')).toBeNull();
  });

  it("marks each row with its contact, so the company page can find it", async () => {
    await show(<ContactsTable contacts={[contact()]} />);
    expect(container.querySelector("tbody tr")?.getAttribute("data-contact-id")).toBe("c1");
  });

  it("opens the picture large when there is one, and stays the initials when there is none", async () => {
    await show(
      <ContactsTable
        contacts={[
          contact({ photo: "data:image/png;base64,AAAA" }),
          contact({ id: "c2", name: "Rui Alves", photo: null }),
        ]}
      />,
    );
    const rows = container.querySelectorAll("tbody tr");
    expect(rows[1]?.querySelector('button[aria-label^="View photo"]')).toBeNull();
    const open = rows[0]?.querySelector<HTMLElement>('button[aria-label="View photo of Ana Lima"]');
    expect(open).not.toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => open?.click());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(dialog?.textContent).toContain("Ana Lima");
    expect(dialog?.textContent).toContain("Acme Cargas");
  });

  it("lists contacts with their company", async () => {
    await show(<ContactsTable contacts={[contact()]} />);
    const heads = [...container.querySelectorAll("th")].map((th) => th.textContent);
    expect(heads).toEqual(["Name", "Role", "Company", "Channels"]);
    const row = container.querySelector("tbody tr");
    expect(row?.textContent).toContain("Ana Lima");
    expect(row?.textContent).toContain("CFO");
    expect(row?.textContent).toContain("Acme Cargas");
  });

  it("shows only the channels a contact has", async () => {
    await show(
      <ContactsTable
        contacts={[
          contact(),
          contact({ id: "c2", email: null, linkedinUrl: null, phone: "+55 11 90000-0000" }),
        ]}
      />,
    );
    const rows = container.querySelectorAll("tbody tr");
    const labels = (row: Element | undefined) =>
      [...(row?.querySelectorAll('[role="img"], button[aria-label^="Copy"]') ?? [])].map((icon) =>
        icon.getAttribute("aria-label"),
      );
    expect(labels(rows[0])).toEqual(["Copy email", "LinkedIn"]);
    expect(labels(rows[1])).toEqual(["Copy phone"]);
  });

  it("opens LinkedIn and copies the e-mail and the phone instead of opening them", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await show(<ContactsTable contacts={[contact({ phone: "+55 11 90000-0000" })]} />);
    const links = [
      ...container.querySelectorAll<HTMLAnchorElement>("tbody a:not([href^='/app/'])"),
    ];
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "https://linkedin.example/in/ana",
    ]);
    expect(links[0]?.getAttribute("target")).toBe("_blank");
    expect(links[0]?.getAttribute("rel")).toContain("noopener");
    const copy = (label: string) =>
      container.querySelector<HTMLButtonElement>(`tbody button[aria-label="${label}"]`);
    expect(copy("Copy email")?.getAttribute("title")).toBe("ana@acme.example");
    expect(copy("Copy phone")?.getAttribute("title")).toBe("+55 11 90000-0000");
    await act(async () => {
      copy("Copy email")?.click();
    });
    expect(writeText).toHaveBeenCalledWith("ana@acme.example");
    // The icon says it was copied for a moment, by name as well as by picture.
    expect(container.querySelector('tbody button[aria-label="Copied"]')).not.toBeNull();
    await act(async () => {
      copy("Copy phone")?.click();
    });
    expect(writeText).toHaveBeenLastCalledWith("+55 11 90000-0000");
  });

  it("adds https to a LinkedIn address typed without it and never links anything else", async () => {
    await show(
      <ContactsTable
        contacts={[
          contact({ email: null, linkedinUrl: "linkedin.com/in/ana" }),
          contact({ id: "c2", email: null, linkedinUrl: "javascript:alert(1)" }),
        ]}
      />,
    );
    const rows = container.querySelectorAll("tbody tr");
    const channelLink = (row: Element | undefined) =>
      row?.querySelector("a:not([href^='/app/'])") ?? null;
    expect(channelLink(rows[0])?.getAttribute("href")).toBe("https://linkedin.com/in/ana");
    expect(channelLink(rows[1])).toBeNull();
    expect(rows[1]?.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("LinkedIn");
  });

  it("offers Edit on each row only when it can", async () => {
    const ana = contact();
    await show(<ContactsTable contacts={[ana]} />);
    expect(container.querySelector('[aria-label="Edit Ana Lima"]')).toBeNull();
    const onEdit = vi.fn();
    await show(<ContactsTable contacts={[ana]} onEdit={onEdit} />);
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Edit Ana Lima"]')?.click(),
    );
    expect(onEdit).toHaveBeenCalledWith(ana);
  });
});

it("shows a score of zero for an account with no signals", async () => {
  await show(<AccountsTable accounts={[account({ fit: null, hotSignals: 0 })]} />);
  const cell = container.querySelectorAll("tbody tr td")[1]!;
  const gauge = cell.querySelector('[data-testid="signal-score"]');
  expect(gauge?.getAttribute("aria-label")).toBe("Signal score 0 of 100");
  expect(gauge?.textContent).toBe("0");
});

it("shows the account's signal score, from its recent signals", async () => {
  await show(<AccountsTable accounts={[account({ signalScore: 66 })]} />);
  const cell = container.querySelectorAll("tbody tr td")[1]!;
  expect(cell.querySelector('[data-testid="signal-score"]')?.textContent).toBe("66");
});
