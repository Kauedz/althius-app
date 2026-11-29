// @vitest-environment jsdom

import type { AccountDetail, Contact, Signal } from "@althius/contracts";
import { committeeCreditsCeiling } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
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

import { chooseOption } from "../../lib/select-test-utils";
import { AccountActions } from "./account-actions";

const account = (overrides: Partial<AccountDetail> = {}) =>
  ({
    id: "acc-1",
    name: "Acme Cargas",
    domain: "acme.example",
    archivedAt: null,
    crmName: null,
    crmUrl: null,
    sentToCrmAt: null,
    ...overrides,
  }) as AccountDetail;

const contacts = [
  { id: "c-1", name: "Rita Souza", role: "CFO", email: "rita@acme.example" },
] as Contact[];
const signals = [
  {
    id: "s-1",
    phrase: "Opened 3 jobs",
    source: "linkedin.com",
    firedAt: "2026-10-30T00:00:00.000Z",
  },
] as Signal[];
const bots = [
  { id: "b-1", name: "Chief" },
  { id: "b-2", name: "Ana" },
];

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

function render(props: Partial<Parameters<typeof AccountActions>[0]> = {}) {
  const onAsk = vi.fn(async () => {});
  const onMarkInCrm = vi.fn(async () => {});
  act(() =>
    root.render(
      <AccountActions
        account={account()}
        contacts={contacts}
        signals={signals}
        bots={bots}
        hasSequence={false}
        onAsk={onAsk}
        onMarkInCrm={onMarkInCrm}
        {...props}
      />,
    ),
  );
  return { onAsk, onMarkInCrm };
}

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === label);

function setValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const bodyButton = (name: string) =>
  [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
    (item) => item.textContent?.trim() === name,
  );

describe("AccountActions", () => {
  it("asks the chosen bot with the account, contacts and signals", async () => {
    const { onAsk } = render();
    await act(async () => button("Send to CRM")?.click());
    await chooseOption("Bot", "b-2");
    await act(async () => button("Ask the bot")?.click());
    expect(onAsk).toHaveBeenCalledTimes(1);
    const [botId, text, agentContext] = onAsk.mock.calls[0] as unknown as [string, string, string];
    expect(botId).toBe("b-2");
    for (const part of [
      "Acme Cargas",
      "acme.example",
      "Rita Souza",
      "rita@acme.example",
      "Opened 3 jobs",
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain("acc-1");
    expect(text).not.toContain("account_mark_in_crm");
    expect(agentContext).toContain("acc-1");
    expect(agentContext).toContain("account_mark_in_crm");
  });

  it("marks the account by hand", async () => {
    const { onMarkInCrm } = render();
    await act(async () => button("Send to CRM")?.click());
    await act(async () => button("Mark as in CRM")?.click());
    const name = container.querySelector<HTMLInputElement>('input[aria-label="CRM"]');
    if (!name) throw new Error("CRM field missing");
    await act(async () => setValue(name, "HubSpot"));
    await act(async () => button("Save")?.click());
    expect(onMarkInCrm).toHaveBeenCalledWith({ crmName: "HubSpot" });
  });

  it("shows where an account was sent", () => {
    render({
      account: account({
        sentToCrmAt: "2026-10-31T00:00:00.000Z",
        crmName: "HubSpot",
        crmUrl: "https://app.example/c/1",
      }),
    });
    expect(container.textContent).toContain("Sent to HubSpot");
    expect(container.querySelector('a[href="https://app.example/c/1"]')).not.toBeNull();
    expect(button("Send to CRM")).toBeUndefined();
  });

  it("shows the signals of the catalog before searching, and searches only the ones left ticked", async () => {
    const { onAsk } = render();
    await act(async () => button("Search for new signals")?.click());
    const boxes = [...document.body.querySelectorAll<HTMLElement>('[role="checkbox"]')];
    expect(boxes.length).toBeGreaterThan(3);
    expect(document.body.textContent).toContain("Job openings");
    expect(document.body.textContent).not.toContain("Mystery shopper test");
    // Leave one signal: the search goes only for it.
    for (const box of boxes.slice(1)) await act(async () => box.click());
    await act(async () => bodyButton("Search now")?.click());
    expect(onAsk).toHaveBeenCalledTimes(1);
    const text = (onAsk.mock.calls[0] as unknown as [string, string])[1];
    expect(text.match(/Monitor this buying signal/g)?.length).toBe(1);
  });

  it("asks the bot to search for new signals", async () => {
    const { onAsk } = render();
    await act(async () => button("Search for new signals")?.click());
    await act(async () => bodyButton("Search now")?.click());
    const [botId, text, agentContext] = onAsk.mock.calls[0] as unknown as [string, string, string];
    expect(botId).toBe("b-1");
    expect(text).toContain("Acme Cargas");
    expect(text).not.toContain("signal_add");
    expect(text).not.toContain("acc-1");
    expect(agentContext).toContain("signal_add");
    expect(agentContext).toContain("acc-1");
  });

  it("asks the bot to enrich the account with clean text and shows credit ceiling", async () => {
    const { onAsk } = render();
    // Committee search spends no platform credits, so no reservation is announced.
    expect(committeeCreditsCeiling(3)).toBe(0);
    expect(container.textContent).not.toContain("Reserves");
    const enrich = button("Enrich account");
    expect(enrich?.querySelector('svg[data-mark="enrich"]')).not.toBeNull();
    expect(enrich?.querySelector("svg.lucide-sparkles")).toBeNull();
    await act(async () => enrich?.click());
    expect(onAsk).toHaveBeenCalledTimes(1);
    const [botId, text, agentContext] = onAsk.mock.calls[0] as unknown as [string, string, string];
    expect(botId).toBe("b-1");
    expect(text).toContain("Enrich Acme Cargas");
    expect(text).toContain(
      "find the website, CNPJ, company size and the buying committee with verified contacts.",
    );
    expect(text).not.toContain("acc-1");
    expect(agentContext).toContain("acc-1");
  });

  it("asks the bot to propose a sequence, only when the account has none", async () => {
    const { onAsk } = render();
    await act(async () => button("Propose a sequence")?.click());
    const [botId, text, agentContext] = onAsk.mock.calls[0] as unknown as [string, string, string];
    expect(botId).toBe("b-1");
    expect(text).toContain("Rita Souza");
    expect(text).toContain("Acme Cargas");
    expect(text).not.toContain("sequence_propose");
    expect(text).not.toContain("acc-1");
    expect(agentContext).toContain("sequence_propose");
    expect(agentContext).toContain("acc-1");
    act(() => root.unmount());
    root = createRoot(container);
    render({ hasSequence: true });
    expect(button("Propose a sequence")).toBeUndefined();
  });

  it("offers only the manual way when there is no bot, and nothing for an archived account", () => {
    render({ bots: [] });
    expect(button("Search for new signals")).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(container);
    render({ account: account({ archivedAt: "2026-10-31T00:00:00.000Z" }) });
    expect(container.querySelector("button")).toBeNull();
  });
});
