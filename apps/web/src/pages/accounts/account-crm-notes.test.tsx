// @vitest-environment jsdom

import type { AccountNote, CheckAccountCrmResult, ImportFromCrmResult } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});

import { AccountCrm } from "./account-crm";
import { AccountNotes } from "./account-notes";
import { CrmImportDialog } from "./crm-import-dialog";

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
  document.body.innerHTML = "";
});

const show = (node: ReactNode) => act(async () => root.render(node));
const button = (text: string, scope: ParentNode = container) =>
  [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
    (entry) => entry.textContent?.trim() === text,
  );
const byLabel = (label: string, scope: ParentNode = container) =>
  scope.querySelector<HTMLElement>(`[aria-label="${label}"]`) ?? undefined;
const click = (element: Element | undefined) =>
  act(async () => {
    (element as HTMLElement | undefined)?.click();
  });
async function type(input: HTMLTextAreaElement | undefined, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    setter?.call(input, value);
    input?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const link = {
  provider: "hubspot",
  label: "HubSpot",
  matchedBy: "domain" as const,
  status: "active" as const,
  url: "https://crm.example/c/1",
  lastSeenAt: null,
};

describe("AccountCrm", () => {
  const result = (overrides: Partial<CheckAccountCrmResult>): CheckAccountCrmResult => ({
    status: "not_found",
    link: null,
    suggestion: null,
    ...overrides,
  });

  it("names the CRM the account is in, linking to its page there", async () => {
    await show(
      <AccountCrm link={link} connected archived={false} onCheck={vi.fn()} onConfirm={vi.fn()} />,
    );
    const anchor = container.querySelector("a");
    expect(anchor?.textContent).toBe("In HubSpot");
    expect(anchor?.getAttribute("href")).toBe("https://crm.example/c/1");
  });

  it("shows nothing when no CRM is connected, and nothing on an archived account", async () => {
    await show(
      <AccountCrm
        link={null}
        connected={false}
        archived={false}
        onCheck={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(container.textContent).toBe("");
    await show(<AccountCrm link={null} connected archived onCheck={vi.fn()} onConfirm={vi.fn()} />);
    expect(container.textContent).toBe("");
  });

  it("asks the CRM and says when the company is not there", async () => {
    const onCheck = vi.fn(async () => result({ status: "not_found" }));
    await show(
      <AccountCrm link={null} connected archived={false} onCheck={onCheck} onConfirm={vi.fn()} />,
    );
    await click(button("Check in CRM"));
    expect(onCheck).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Not in the CRM");
  });

  it("offers a company the CRM only suggests, and ties it only on a yes", async () => {
    const suggestion = {
      provider: "hubspot",
      label: "HubSpot",
      externalId: "h-9",
      name: "Acme Cargas",
    };
    const onConfirm = vi.fn(async () => result({ status: "linked", link }));
    await show(
      <AccountCrm
        link={null}
        connected
        archived={false}
        onCheck={async () => result({ status: "suggested", suggestion })}
        onConfirm={onConfirm}
      />,
    );
    await click(button("Check in CRM"));
    expect(container.textContent).toContain("Acme Cargas");
    expect(onConfirm).not.toHaveBeenCalled();
    await click(button("Yes"));
    expect(onConfirm).toHaveBeenCalledWith("hubspot", "h-9");
  });

  it("says so when the CRM does not answer", async () => {
    await show(
      <AccountCrm
        link={null}
        connected
        archived={false}
        onCheck={async () => {
          throw new Error("down");
        }}
        onConfirm={vi.fn()}
      />,
    );
    await click(button("Check in CRM"));
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });
});

const note = (overrides: Partial<AccountNote>): AccountNote => ({
  id: "n-1",
  accountId: "acc-1",
  body: "Falou com a diretoria",
  source: "manual",
  crmLabel: null,
  authorName: "Ana",
  occurredAt: "2026-11-01T10:00:00.000Z",
  editable: true,
  ...overrides,
});

describe("AccountNotes", () => {
  const handlers = () => ({
    onAdd: vi.fn(async () => undefined),
    onEdit: vi.fn(async () => undefined),
    onRemove: vi.fn(async () => undefined),
    onRefresh: vi.fn(async () => undefined),
  });

  it("adds a note, trimmed, and empties the box", async () => {
    const h = handlers();
    await show(<AccountNotes notes={[]} archived={false} inCrm={false} {...h} />);
    expect(button("Add")?.disabled).toBe(true);
    const box = container.querySelector("textarea") ?? undefined;
    await type(box, "  Ligar na segunda  ");
    await click(button("Add"));
    expect(h.onAdd).toHaveBeenCalledWith("Ligar na segunda");
    expect(container.querySelector("textarea")?.value).toBe("");
  });

  it("lists who wrote each and from which CRM the ones read from it came, and lets only editable ones change", async () => {
    const h = handlers();
    await show(
      <AccountNotes
        notes={[
          note({}),
          note({
            id: "n-2",
            source: "crm",
            crmLabel: "HubSpot",
            authorName: null,
            editable: false,
            body: "Do CRM",
          }),
        ]}
        archived={false}
        inCrm
        {...h}
      />,
    );
    const rows = [...container.querySelectorAll("li")];
    expect(rows[0]?.textContent).toContain("Ana");
    expect(rows[1]?.textContent).toContain("HubSpot");
    expect(byLabel("Edit note", rows[0])).toBeDefined();
    expect(byLabel("Edit note", rows[1])).toBeUndefined();
    expect(byLabel("Remove note", rows[1])).toBeUndefined();
  });

  it("edits a note in place", async () => {
    const h = handlers();
    await show(<AccountNotes notes={[note({})]} archived={false} inCrm={false} {...h} />);
    await click(byLabel("Edit note"));
    const box = container.querySelector("li textarea") as HTMLTextAreaElement | undefined;
    expect(box?.value).toBe("Falou com a diretoria");
    await type(box, "Falou com o financeiro");
    await click(button("Save"));
    expect(h.onEdit).toHaveBeenCalledWith("n-1", "Falou com o financeiro");
  });

  it("asks twice before it removes a note", async () => {
    const h = handlers();
    await show(<AccountNotes notes={[note({})]} archived={false} inCrm={false} {...h} />);
    await click(byLabel("Remove note"));
    expect(h.onRemove).not.toHaveBeenCalled();
    await click(button("Remove"));
    expect(h.onRemove).toHaveBeenCalledWith("n-1");
  });

  it("reads the CRM's notes again only for an account that is in one, and takes no new note when archived", async () => {
    const h = handlers();
    await show(<AccountNotes notes={[]} archived={false} inCrm {...h} />);
    await click(byLabel("Read the CRM's notes again"));
    expect(h.onRefresh).toHaveBeenCalledOnce();
    await show(<AccountNotes notes={[]} archived inCrm={false} {...h} />);
    expect(container.querySelector("textarea")).toBeNull();
  });
});

describe("CrmImportDialog", () => {
  const destinations = [{ id: "conn-1", provider: "hubspot", label: "HubSpot" }];
  const counted = (overrides: Partial<ImportFromCrmResult>): ImportFromCrmResult => ({
    scanned: 10,
    created: 6,
    existing: 3,
    possible: 1,
    failed: 0,
    next: null,
    ...overrides,
  });
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]') ?? undefined;

  it("counts first, writes nothing, and brings the companies in only on a yes", async () => {
    const onImport = vi.fn(async (_id: string, options: { dryRun: boolean }) =>
      options.dryRun ? counted({}) : counted({ existing: 3 }),
    );
    await show(
      <CrmImportDialog
        open
        onOpenChange={vi.fn()}
        destinations={destinations}
        onImport={onImport}
      />,
    );
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onImport).toHaveBeenLastCalledWith("conn-1", { cursor: undefined, dryRun: true });
    expect(dialog()?.textContent).toContain("6 new companies");
    expect(dialog()?.textContent).toContain("3 already here");
    expect(dialog()?.textContent).toContain("1 left out, same name");
    await click(button("Import", dialog()));
    expect(onImport).toHaveBeenLastCalledWith("conn-1", { cursor: undefined, dryRun: false });
    expect(dialog()?.textContent).toContain("6 companies imported");
  });

  it("goes on to the next batch of a CRM bigger than one run", async () => {
    const onImport = vi.fn(async (_id: string, options: { cursor?: string; dryRun: boolean }) =>
      counted({ next: options.cursor ? null : "500" }),
    );
    await show(
      <CrmImportDialog
        open
        onOpenChange={vi.fn()}
        destinations={destinations}
        onImport={onImport}
      />,
    );
    await click(button("Import", dialog()));
    await click(button("Next batch", dialog()));
    expect(onImport).toHaveBeenLastCalledWith("conn-1", { cursor: "500", dryRun: true });
  });

  it("offers nothing to import when the CRM has nothing new and nothing to tie", async () => {
    await show(
      <CrmImportDialog
        open
        onOpenChange={vi.fn()}
        destinations={destinations}
        onImport={async () => counted({ created: 0, existing: 0, possible: 2 })}
      />,
    );
    expect(button("Import", dialog())).toBeUndefined();
  });

  it("says so when the CRM does not answer", async () => {
    await show(
      <CrmImportDialog
        open
        onOpenChange={vi.fn()}
        destinations={destinations}
        onImport={async () => {
          throw new Error("down");
        }}
      />,
    );
    expect(dialog()?.querySelector('[role="alert"]')).not.toBeNull();
  });

  it("shows Receita correlation counts and requires explicit opt-in to import unmatched/B2C companies", async () => {
    const onImport = vi.fn(
      async (
        _id: string,
        _options: { cursor?: string; dryRun: boolean; includeUnmatched?: boolean },
      ) =>
        counted({
          created: 3,
          existing: 0,
          possible: 0,
          receitaMatched: 2,
          receitaUnmatched: 1,
          unmatchedNames: ["Clinica B2C"],
        }),
    );
    await show(
      <CrmImportDialog
        open
        onOpenChange={vi.fn()}
        destinations={destinations}
        onImport={onImport}
      />,
    );
    expect(dialog()?.textContent).toContain("2 confirmed in Receita");
    expect(dialog()?.textContent).toContain("1 not found or inactive in Receita");
    expect(dialog()?.textContent).toContain("Clinica B2C");

    // Importing without checking the box passes includeUnmatched: false
    await click(button("Import", dialog()));
    expect(onImport).toHaveBeenLastCalledWith("conn-1", {
      cursor: undefined,
      dryRun: false,
      includeUnmatched: false,
    });
  });
});
