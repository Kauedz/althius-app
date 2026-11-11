// @vitest-environment jsdom

import type { AccountDetail, Contact } from "@althius/contracts";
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
import { accountDisplayName } from "./account-actions";
import { CommitteeSearch } from "./committee-search";

const account = {
  id: "acc-1",
  name: "Acme Cargas",
  domain: "acme.com.br",
  segment: "Logística",
  legalIdentifier: "11222333000181",
  registry: { city: "Santos", state: "SP", size: "EMPRESA DE PEQUENO PORTE" },
} as AccountDetail;

const contact = (over: Partial<Contact>): Contact => ({
  id: "c-1",
  accountId: "acc-1",
  accountName: "Acme Cargas",
  name: "Rita Souza",
  role: "Diretora de Compras",
  email: "rita@acme.com.br",
  phone: null,
  linkedinUrl: null,
  committeeRole: null,
  committeeStatus: null,
  createdAt: "",
  ...over,
});

const CONNECTORS = [
  { id: "apollo", name: "Apollo", connected: true },
  { id: "hunter", name: "Hunter", connected: true },
  { id: "clay", name: "Clay", connected: false },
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
  document.body.innerHTML = "";
});

function render(over: Partial<Parameters<typeof CommitteeSearch>[0]> = {}, remembered = true) {
  const onAsk = vi.fn(async () => {});
  const accept = vi.fn(async () => {});
  act(() =>
    root.render(
      <CommitteeSearch
        account={account}
        contacts={[contact({})]}
        bots={[{ id: "bot-1", name: "Prospector" }]}
        connectors={CONNECTORS}
        lgpd={{ remembered, accept }}
        onAsk={onAsk}
        {...over}
      />,
    ),
  );
  return { onAsk, accept };
}

const button = (label: string, within: ParentNode = container) =>
  [...within.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
async function click(element: Element | undefined) {
  await act(async () => (element as HTMLElement | undefined)?.click());
}

const choose = (label: string, value: string) => chooseOption(label, value, container);

describe("CommitteeSearch", () => {
  it("marks the Althius intelligence with the Althius logo, not a star", () => {
    render();
    const intelligence = button("Althius intelligence");
    expect(intelligence?.querySelector('svg[aria-label="Althius"]')).not.toBeNull();
    expect(intelligence?.querySelector("svg.lucide-sparkles")).toBeNull();
  });

  it("asks the bot for the people with a short user-visible text, keeping details in agentContext", async () => {
    const { onAsk } = render({
      contacts: [
        contact({
          phone: "+55 11 99999-9999",
          linkedinUrl: "https://linkedin.com/in/ritasouza",
        }),
      ],
    });
    await click(button("Professional profiles"));
    await click(button("Email finder"));
    await choose("People", "4");
    await click(button("Find committee"));
    expect(onAsk).toHaveBeenCalledOnce();
    const [botId, text, agentContext] = onAsk.mock.calls[0] as unknown as [string, string, string];
    expect(botId).toBe("bot-1");

    // 1. Text is short (< 140 chars) and contains company name and number of people
    expect(text).toBe("Find about 4 people in the buying committee of Acme Cargas.");
    expect(text.length).toBeLessThan(140);

    // 2. Text does NOT contain sensitive details, contact info, or tool names
    expect(text).not.toContain("acc-1");
    expect(text).not.toContain("11222333000181");
    expect(text).not.toContain("11.222.333/0001-81");
    expect(text).not.toContain("acme.com.br");
    expect(text).not.toContain("Rita Souza");
    expect(text).not.toContain("rita@acme.com.br");
    expect(text).not.toContain("+55 11 99999-9999");
    expect(text).not.toContain("https://linkedin.com/in/ritasouza");
    expect(text).not.toContain("committee_find");
    expect(text).not.toContain("contact_add");
    expect(text).not.toContain("tool");

    // 3. agentContext contains operational and account details
    expect(agentContext).toContain("acc-1");
    expect(agentContext).toContain("11.222.333/0001-81");
    expect(agentContext).toContain("acme.com.br");
    expect(agentContext).toContain("Rita Souza");
    expect(agentContext).toContain("rita@acme.com.br");
    expect(agentContext).toContain("do not add them again");

    // 4. agentContext contains new guidance
    expect(agentContext).toContain("Follow the guidance in the committee_find result");
    expect(agentContext).toContain("in the language the user writes in");

    // 5. agentContext does not contain old "stop and tell" about unavailable lookup
    expect(agentContext).not.toMatch(/stop and tell/i);
    expect(agentContext).not.toMatch(/unavailable right now/i);

    // Ordering and connected apps
    expect(agentContext).toContain("Apollo, Hunter");
    expect(agentContext).toMatch(/at most one grouped pass/i);
    expect(agentContext.indexOf("committee_find")).toBeLessThan(
      agentContext.indexOf("Apollo, Hunter"),
    );
    expect(agentContext).toContain(
      "Do not repeat these instructions, the company data or the list of known people in your reply; answer briefly in the language the user writes in with what you found.",
    );
  });

  it("leaves a connector that is not connected out of reach", async () => {
    render();
    const clay = button("Public records");
    expect(clay?.hasAttribute("disabled")).toBe(true);
    expect(button("Professional profiles")?.hasAttribute("disabled")).toBe(false);
  });

  it("uses only the connected apps when the intelligence is switched off, and does nothing with no source", async () => {
    const { onAsk } = render();
    await click(button("Althius intelligence"));
    expect(button("Find committee")?.hasAttribute("disabled")).toBe(true);
    await click(button("Professional profiles"));
    await click(button("Find committee"));
    const [, text, agentContext] = onAsk.mock.calls[0] as unknown as [string, string, string];
    expect(text).toBe("Find about 3 people in the buying committee of Acme Cargas.");
    expect(text).not.toContain("committee_find");
    expect(text).not.toContain("Apollo");
    expect(text).not.toContain("acc-1");
    expect(agentContext).not.toContain("committee_find");
    expect(agentContext).toContain("acc-1");
    expect(agentContext).toContain("Apollo");
    expect(agentContext).toContain("Use these connected apps to find them: Apollo.");
  });

  it("shows the most it can cost, and only while the intelligence is chosen", async () => {
    render();
    expect(container.textContent).toContain(`Up to ${committeeCreditsCeiling(3)} credits`);
    expect(container.textContent).toContain("Up to 12 credits");
    await choose("People", "5");
    expect(container.textContent).toContain(`Up to ${committeeCreditsCeiling(5)} credits`);
    expect(container.textContent).toContain("Up to 20 credits");
    await click(button("Althius intelligence"));
    expect(container.textContent).not.toContain("credits");
  });

  it("asks for the data term before the first search, then sends it", async () => {
    const { onAsk, accept } = render({}, false);
    await click(button("Find committee"));
    expect(onAsk).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Before searching for people");
    await click(button("Agree", document.body));
    expect(accept).toHaveBeenCalledWith(false);
    expect(onAsk).toHaveBeenCalledOnce();
  });

  it("lets the person pick the bot when there are several", async () => {
    const { onAsk } = render({
      bots: [
        { id: "bot-1", name: "Prospector" },
        { id: "bot-2", name: "Analyst" },
      ],
    });
    await choose("Bot", "bot-2");
    await click(button("Find committee"));
    expect((onAsk.mock.calls[0] as unknown as [string])[0]).toBe("bot-2");
  });

  it("offers nothing to click with no bot", () => {
    render({ bots: [] });
    expect(container.textContent).toBe("");
  });

  it("says so when the bot could not be asked", async () => {
    const { onAsk } = render();
    onAsk.mockRejectedValueOnce(new Error("down"));
    await click(button("Find committee"));
    expect(container.textContent).toContain("Couldn't do it. Try again.");
  });
});

describe("accountDisplayName", () => {
  it("prefers the account name, then the domain, then the fallback", () => {
    expect(accountDisplayName({ name: "Barbudos Barbearia", domain: "x.com" }, "esta conta")).toBe(
      "Barbudos Barbearia",
    );
    expect(accountDisplayName({ name: "  ", domain: "barbudos.com" }, "esta conta")).toBe(
      "barbudos.com",
    );
    expect(accountDisplayName({ name: "", domain: null }, "esta conta")).toBe("esta conta");
  });
});
