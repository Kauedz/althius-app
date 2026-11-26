// @vitest-environment jsdom

import type { AccountDetail, Contact } from "@althius/contracts";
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

import { committeeProvidersKey } from "../../lib/accounts/committee-methods";
import { chooseOption } from "../../lib/select-test-utils";
import { accountDisplayName } from "./account-actions";
import { CommitteeSearch } from "./committee-search";

const account = {
  id: "acc-1",
  spaceId: "space-1",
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
  { id: "apollo", name: "Apollo", connected: true, authKind: "oauth" as const },
  { id: "clay", name: "Clay", connected: false, authKind: "oauth" as const },
  { id: "hunter", name: "Hunter.io", connected: true, authKind: "oauth" as const },
  { id: "lusha", name: "Lusha", connected: true, authKind: "oauth" as const },
  { id: "tomba", name: "Tomba", connected: false, authKind: "oauth" as const },
  { id: "treg", name: "Treg.to", connected: false, authKind: "api_key" as const },
  { id: "kipflow", name: "Kipflow", connected: false, authKind: "api_key" as const },
  { id: "speedio", name: "Speedio", connected: false, authKind: "api_key" as const },
  { id: "driva", name: "Driva.io", connected: false, authKind: "api_key" as const },
];

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.localStorage.clear();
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
      <MemoryRouter>
        <CommitteeSearch
          account={account}
          contacts={[contact({})]}
          bots={[{ id: "bot-1", name: "Prospector" }]}
          connectors={CONNECTORS}
          lgpd={{ remembered, accept }}
          onAsk={onAsk}
          {...over}
        />
      </MemoryRouter>,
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

const method = (id: string) => container.querySelector<HTMLElement>(`[data-method="${id}"]`);
const chip = (methodId: string, label: string) =>
  [...(method(methodId)?.querySelectorAll<HTMLButtonElement>('[data-slot="segment"]') ?? [])].find(
    (b) => b.textContent?.trim() === label,
  );
const TITLES: Record<string, string> = {
  profiles: "Professional profiles",
  emails: "Email finder",
  public: "Public records",
  phones: "Phone finder",
};
const searchChip = (methodId: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('[data-slot="chip"]')].find(
    (b) => b.textContent?.trim() === TITLES[methodId],
  );
const toggle = (methodId: string) => click(searchChip(methodId));

describe("CommitteeSearch (G28)", () => {
  it("lists four methods with user connectors including Lusha, Tomba, and Treg.to (no Althius default)", () => {
    render();
    const providers = (id: string) =>
      [...(method(id)?.querySelectorAll('[data-slot="segment"]') ?? [])].map((b) =>
        b.textContent?.trim(),
      );
    expect(providers("profiles")).toEqual([
      "Apollo",
      "Clay",
      "Lusha",
      "Tomba",
      "Treg.to",
      "Kipflow",
      "Speedio",
      "Driva.io",
      "All",
    ]);
    expect(providers("emails")).toEqual([
      "Apollo",
      "Clay",
      "Hunter.io",
      "Lusha",
      "Tomba",
      "Treg.to",
      "Kipflow",
      "Speedio",
      "Driva.io",
      "All",
    ]);
    expect(providers("phones")).toEqual([
      "Apollo",
      "Clay",
      "Lusha",
      "Tomba",
      "Treg.to",
      "Speedio",
      "Driva.io",
      "All",
    ]);
    expect(method("public")?.textContent).toBe("Public recordsReceita");

    // Defaults to "All" (connected user providers), reserving 0 credits
    for (const id of ["profiles", "emails", "phones"]) {
      expect(chip(id, "All")?.getAttribute("aria-pressed")).toBe("true");
    }
    expect(container.textContent).not.toContain("Reserves");
    expect(container.textContent).toContain("External providers: no credits");
  });

  it("shows a connect hint when no committee connector is connected", () => {
    render({
      connectors: CONNECTORS.map((c) => ({ ...c, connected: false })),
    });
    expect(container.querySelector('[data-testid="committee-no-connectors"]')).not.toBeNull();
  });

  it("connects OAuth apps (e.g., Clay) from their own authorization", async () => {
    let finish: (result: "connected") => void = () => {};
    const onConnect = vi.fn(
      () =>
        new Promise<"connected" | "pending" | "aborted">((resolve) => {
          finish = resolve;
        }),
    );
    render({ onConnect });
    await click(chip("emails", "Clay"));
    const connect = button("Connect Clay");
    await click(connect);
    expect(onConnect).toHaveBeenCalledWith("clay", expect.any(AbortSignal));
    expect(connect?.textContent).toBe("Connecting\u2026");
    await act(async () => finish("connected"));
    expect(connect?.textContent).toBe("Connect Clay");
  });

  it("connects Tomba directly with the workspace's own key and secret", async () => {
    const onSaveByokProvider = vi.fn(async () => {});
    render({ onSaveByokProvider });
    await click(chip("emails", "Tomba"));
    await click(button("Connect with API key"));
    const inputs = [
      ...container.querySelectorAll<HTMLInputElement>('input[type="password"]'),
    ];
    expect(inputs).toHaveLength(2);
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(inputs[0], "key-1");
      inputs[0]!.dispatchEvent(new Event("input", { bubbles: true }));
      setter.call(inputs[1], "secret-1");
      inputs[1]!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Save key"));
    expect(onSaveByokProvider).toHaveBeenCalledWith({
      provider: "tomba",
      token: "key-1",
      secret: "secret-1",
    });
  });

  it("connects Treg.to using an inline API key form (G28 #2)", async () => {
    const onSaveTregKey = vi.fn(async () => {});
    render({ onSaveTregKey });
    await click(chip("profiles", "Treg.to"));
    await click(button("Connect with API key"));
    const input = container.querySelector<HTMLInputElement>('input[type="password"]');
    expect(input).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "treg_ws_secret_key");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Save key"));
    expect(onSaveTregKey).toHaveBeenCalledWith("treg_ws_secret_key");
  });

  it("connects Kipflow and Driva.io via inline BYOK API key and Speedio via Basic Auth", async () => {
    const onSaveByokProvider = vi.fn(async () => {});
    render({ onSaveByokProvider });

    // Kipflow (API key)
    await click(chip("profiles", "Kipflow"));
    await click(button("Connect with API key"));
    const kipflowInput = container.querySelector<HTMLInputElement>(
      '[data-testid="byok-credentials-form-kipflow"] input[type="password"]',
    );
    expect(kipflowInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(kipflowInput, "kipflow_live_token");
      kipflowInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Save key"));
    expect(onSaveByokProvider).toHaveBeenCalledWith({
      provider: "kipflow",
      token: "kipflow_live_token",
    });

    // Speedio (username + password)
    await click(chip("profiles", "Speedio"));
    await click(button("Connect with credentials"));
    const userInput = container.querySelector<HTMLInputElement>(
      '[data-testid="byok-credentials-form-speedio"] input[type="text"]',
    );
    const passInput = container.querySelector<HTMLInputElement>(
      '[data-testid="byok-credentials-form-speedio"] input[type="password"]',
    );
    expect(userInput).not.toBeNull();
    expect(passInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(userInput, "speedio_user");
      userInput?.dispatchEvent(new Event("input", { bubbles: true }));
      setter?.call(passInput, "speedio_pass");
      passInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Save key"));
    expect(onSaveByokProvider).toHaveBeenCalledWith({
      provider: "speedio",
      username: "speedio_user",
      password: "speedio_pass",
    });

    // Driva.io (API key)
    await click(chip("profiles", "Driva.io"));
    await click(button("Connect with API key"));
    const drivaInput = container.querySelector<HTMLInputElement>(
      '[data-testid="byok-credentials-form-driva"] input[type="password"]',
    );
    expect(drivaInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(drivaInput, "driva_bearer_token");
      drivaInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Save key"));
    expect(onSaveByokProvider).toHaveBeenCalledWith({
      provider: "driva",
      token: "driva_bearer_token",
    });
  });

  it("asks the bot with user-connected providers and cost-disclosure instructions", async () => {
    const { onAsk } = render();
    await choose("People", "4");
    await click(button("Find committee"));
    expect(onAsk).toHaveBeenCalledOnce();
    const [botId, text, agentContext, request] = onAsk.mock.calls[0] as unknown as [
      string,
      string,
      string,
      { version: number; people: number; providers: Record<string, string> },
    ];
    expect(botId).toBe("bot-1");
    expect(text).toBe("Find about 4 people in the buying committee of Acme Cargas.");
    expect(agentContext).toContain("Apollo");
    expect(agentContext).toContain("Lusha");
    expect(agentContext).toContain("estimated cost");
    expect(request).toMatchObject({
      version: 1,
      people: 4,
      providers: { profiles: "all", emails: "all", public: "althius", phones: "all" },
    });
  });

  it("keeps one choice per capability and remembers it per space", async () => {
    render();
    await click(chip("emails", "Hunter.io"));
    expect(chip("emails", "Hunter.io")?.getAttribute("aria-pressed")).toBe("true");
    expect(localStorage.getItem(committeeProvidersKey("space-1"))).toContain('"emails":"hunter"');
  });

  it("hides a search switched off and restores its choice when switched back on", async () => {
    render();
    await click(chip("emails", "Hunter.io"));
    await toggle("emails");
    expect(method("emails")).toBeNull();
    await toggle("emails");
    expect(chip("emails", "Hunter.io")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("asks for the data term before the first search", async () => {
    const { onAsk, accept } = render({}, false);
    await click(button("Find committee"));
    expect(onAsk).not.toHaveBeenCalled();
    await click(button("Agree", document.body));
    expect(accept).toHaveBeenCalledWith(false);
    expect(onAsk).toHaveBeenCalledOnce();
  });

  it("uses account display name helper cleanly", () => {
    expect(accountDisplayName(account, "fallback")).toBe("Acme Cargas");
  });
});
