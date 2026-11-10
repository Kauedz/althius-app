// @vitest-environment jsdom

import type { AccountDetail, Contact } from "@althius/contracts";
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

  it("asks the bot for the people, with the intelligence first and the connected apps after, and what is already known", async () => {
    const { onAsk } = render();
    await click(button("Apollo"));
    await click(button("Hunter"));
    await choose("People", "4");
    await click(button("Find committee"));
    expect(onAsk).toHaveBeenCalledOnce();
    const [botId, text, agentContext] = onAsk.mock.calls[0] as unknown as [string, string, string];
    expect(botId).toBe("bot-1");
    expect(text).toContain("buying committee of Acme Cargas");
    expect(text).toContain("Find about 4 people");
    expect(text).toContain("Apollo, Hunter");
    expect(text).toMatch(/unavailable right now/i);
    expect(text).toMatch(/do not compensate person by person/i);
    expect(text).toMatch(/at most one grouped pass/i);
    expect(text).toContain("Company: Acme Cargas");
    expect(text).toContain("CNPJ: 11.222.333/0001-81");
    expect(text).toContain("Website: acme.com.br");
    expect(text).toContain("Santos, SP");
    expect(text).toContain("Rita Souza, Diretora de Compras, rita@acme.com.br");
    expect(text).not.toContain("acc-1");
    expect(text).not.toContain("accountId");
    expect(text).not.toContain("contact_add");
    expect(text).not.toContain("committee_find");
    expect(agentContext).toContain("acc-1");
    expect(agentContext).toContain("contact_add");
    expect(agentContext).toContain("committee_find");
    expect(agentContext).toMatch(/unavailable right now/i);
    expect(agentContext).toMatch(/at most one grouped pass/i);
    expect(agentContext.indexOf("committee_find")).toBeLessThan(
      agentContext.indexOf("Apollo, Hunter"),
    );
  });

  it("leaves a connector that is not connected out of reach", async () => {
    render();
    const clay = button("Clay");
    expect(clay?.hasAttribute("disabled")).toBe(true);
    expect(button("Apollo")?.hasAttribute("disabled")).toBe(false);
  });

  it("uses only the connected apps when the intelligence is switched off, and does nothing with no source", async () => {
    const { onAsk } = render();
    await click(button("Althius intelligence"));
    expect(button("Find committee")?.hasAttribute("disabled")).toBe(true);
    await click(button("Apollo"));
    await click(button("Find committee"));
    const [, text, agentContext] = onAsk.mock.calls[0] as unknown as [string, string, string];
    expect(text).not.toContain("committee_find");
    expect(text).toContain("Apollo");
    expect(text).not.toContain("acc-1");
    expect(agentContext).not.toContain("committee_find");
    expect(agentContext).toContain("acc-1");
    expect(agentContext).toContain("Apollo");
  });

  it("shows the most it can cost, and only while the intelligence is chosen", async () => {
    render();
    expect(container.textContent).toContain("Up to 30 credits");
    await choose("People", "5");
    expect(container.textContent).toContain("Up to 50 credits");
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
