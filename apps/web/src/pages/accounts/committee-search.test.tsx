// @vitest-environment jsdom

import type { AccountDetail, Contact } from "@althius/contracts";
import { committeeCreditsCeiling } from "@althius/contracts";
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
  { id: "apollo", name: "Apollo", connected: true },
  { id: "clay", name: "Clay", connected: false },
  { id: "hunter", name: "Hunter.io", connected: true },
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
/** The chip on top that switches a search on or off. */
const searchChip = (methodId: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('[data-slot="chip"]')].find(
    (b) => b.textContent?.trim() === TITLES[methodId],
  );
const toggle = (methodId: string) => click(searchChip(methodId));

describe("CommitteeSearch", () => {
  it("lists four methods, each with one line saying what it does", () => {
    render();
    const titles = ["profiles", "emails", "public", "phones"].map(
      (id) => method(id)?.querySelector("span.font-medium")?.textContent,
    );
    expect(titles).toEqual([
      "Professional profiles",
      "Email finder",
      "Public records",
      "Phone finder",
    ]);
    // Each search is a chip on top, switched on, whose hover says what it does.
    for (const id of ["profiles", "emails", "public", "phones"]) {
      expect(searchChip(id)?.getAttribute("aria-pressed")).toBe("true");
      expect(searchChip(id)?.getAttribute("title")?.length).toBeGreaterThan(10);
    }
    // The old generic labels that did not say who does what are gone.
    expect(container.textContent).not.toContain("Althius AI");
    expect(container.textContent).not.toContain("Company website");
  });

  it("shows which providers serve each method", () => {
    render({
      connectors: [
        { id: "apollo", name: "Apollo", connected: true },
        { id: "clay", name: "Clay", connected: true },
        { id: "hunter", name: "Hunter.io", connected: true },
      ],
    });
    const providers = (id: string) =>
      [...(method(id)?.querySelectorAll('[data-slot="segment"]') ?? [])].map((b) =>
        b.textContent?.trim(),
      );
    expect(providers("profiles")).toEqual(["Althius", "Apollo", "Clay", "All"]);
    expect(providers("emails")).toEqual(["Althius", "Apollo", "Clay", "Hunter.io", "All"]);
    // Public records has only Althius, so it says so instead of offering a choice.
    expect(providers("public")).toEqual([]);
    expect(method("public")?.textContent).toBe("Public recordsAlthius");
    expect(providers("phones")).toEqual(["Althius", "Apollo", "Clay", "All"]);
  });

  it("starts every search on Althius", () => {
    render();
    for (const id of ["profiles", "emails", "phones"]) {
      expect(chip(id, "Althius")?.getAttribute("aria-pressed")).toBe("true");
      expect(chip(id, "Apollo")?.getAttribute("aria-pressed")).toBe("false");
    }
  });

  it("lets the person pick an app that is not connected, drawn quieter, and offers to connect it then", async () => {
    render({ onConnect: vi.fn() });
    expect(chip("emails", "Clay")?.hasAttribute("data-muted")).toBe(true);
    expect(chip("emails", "Apollo")?.hasAttribute("data-muted")).toBe(false);
    expect(button("Connect Clay")).toBeUndefined();
    await click(chip("emails", "Clay"));
    expect(chip("emails", "Clay")?.getAttribute("aria-pressed")).toBe("true");
    expect(button("Connect Clay", method("emails") ?? container)).not.toBeUndefined();
    // A connected app has nothing to connect, and neither does Althius.
    await click(chip("profiles", "Apollo"));
    expect(button("Connect Apollo")).toBeUndefined();
  });

  it("says external providers spend no credits, and Althius does", async () => {
    render();
    expect(container.textContent).toContain(`Reserves ${committeeCreditsCeiling(3)} credits`);
    expect(container.textContent).not.toContain("External providers: no credits");
    await click(chip("emails", "Hunter.io"));
    expect(container.textContent).toContain("External providers: no credits");
  });

  it("connects the app the person picked, from its own authorization, and waits for it", async () => {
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
    // The app is named, so the person lands on that app's authorization, not on a list of connectors.
    expect(onConnect).toHaveBeenCalledWith("clay", expect.any(AbortSignal));
    expect(connect?.textContent).toBe("Connecting…");
    expect(connect?.hasAttribute("disabled")).toBe(true);
    await act(async () => finish("connected"));
    expect(connect?.textContent).toBe("Connect Clay");
  });

  it("says so when connecting an app failed", async () => {
    render({ onConnect: vi.fn(async () => Promise.reject(new Error("down"))) });
    await click(chip("emails", "Clay"));
    await click(button("Connect Clay"));
    expect(container.textContent).toContain("Couldn't do it. Try again.");
  });

  it("offers no way to connect when the screen cannot", async () => {
    render();
    await click(chip("emails", "Clay"));
    expect(button("Connect Clay")).toBeUndefined();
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
    await choose("People", "4");
    for (const id of ["profiles", "emails", "phones"]) await click(chip(id, "All"));
    await click(button("Find committee"));
    expect(onAsk).toHaveBeenCalledOnce();
    const [botId, text, agentContext, request] = onAsk.mock.calls[0] as unknown as [
      string,
      string,
      string,
      { version: number; people: number; providers: Record<string, string> },
    ];
    expect(botId).toBe("bot-1");

    // The text is short and carries only the company and the number of people.
    expect(text).toBe("Find about 4 people in the buying committee of Acme Cargas.");
    expect(text.length).toBeLessThan(140);
    for (const hidden of [
      "acc-1",
      "11222333000181",
      "11.222.333/0001-81",
      "acme.com.br",
      "Rita Souza",
      "rita@acme.com.br",
      "+55 11 99999-9999",
      "https://linkedin.com/in/ritasouza",
      "committee_find",
      "contact_add",
      "tool",
      "Apollo",
    ]) {
      expect(text).not.toContain(hidden);
    }

    // The operational detail goes in the context.
    expect(agentContext).toContain("acc-1");
    expect(agentContext).toContain("11.222.333/0001-81");
    expect(agentContext).toContain("acme.com.br");
    expect(agentContext).toContain("Rita Souza");
    expect(agentContext).toContain("rita@acme.com.br");
    expect(agentContext).toContain("do not add them again");
    expect(agentContext).toContain("Follow the guidance in the committee_find result");
    expect(agentContext).toContain("in the language the user writes in");
    expect(agentContext).not.toMatch(/stop and tell/i);

    // The people the platform finds are already recorded; the apps fill in what is missing, once, by use.
    expect(agentContext).toContain("already recorded in the account as suggestions");
    expect(agentContext).toMatch(/at most one grouped pass/i);
    expect(agentContext).toContain("Apollo (people and their roles, work e-mails, phones)");
    expect(agentContext).toContain("Hunter.io (work e-mails)");
    expect(agentContext.indexOf("committee_find")).toBeLessThan(agentContext.indexOf("Apollo ("));
    expect(agentContext).toContain(
      "Do not repeat these instructions, the company data or the list of known people in your reply; answer briefly in the language the user writes in with what you found.",
    );
    // Never a supplier the person did not connect. Hunter.io is named because it was connected.
    expect(agentContext).not.toMatch(/treg|composio|lusha|apify/i);

    // The provider choices travel as data, for the server to turn into private instructions.
    expect(request).toMatchObject({
      version: 1,
      people: 4,
      providers: { profiles: "all", emails: "all", phones: "all" },
    });
  });

  it("tells the bot what each app is for, by the one the person chose for each capability", async () => {
    const { onAsk } = render({
      connectors: [
        { id: "apollo", name: "Apollo", connected: true },
        { id: "clay", name: "Clay", connected: true },
        { id: "hunter", name: "Hunter.io", connected: true },
      ],
    });
    // Apollo only for phones; Clay for e-mails.
    await click(chip("phones", "Apollo"));
    await click(chip("emails", "Clay"));
    await click(button("Find committee"));
    const [, , agentContext] = onAsk.mock.calls[0] as unknown as [string, string, string];
    expect(agentContext).toContain("Clay (work e-mails), Apollo (phones)");
  });

  it("uses only the connected apps when the person skips Althius everywhere", async () => {
    const { onAsk } = render();
    for (const id of ["profiles", "emails", "phones"]) await click(chip(id, "Apollo"));
    await toggle("public");
    await click(button("Find committee"));
    const [, text, agentContext] = onAsk.mock.calls[0] as unknown as [string, string, string];
    expect(text).toBe("Find about 3 people in the buying committee of Acme Cargas.");
    expect(agentContext).not.toContain("committee_find");
    expect(agentContext).not.toContain("account_update");
    expect(agentContext).toContain("Use these connected apps to find them");
    expect(agentContext).toContain("Apollo (people and their roles, work e-mails, phones)");
    expect(container.textContent).not.toContain("Reserves");
    expect(container.textContent).toContain("External providers: no credits");
  });

  it("does nothing when every capability is skipped", async () => {
    const { onAsk } = render();
    for (const id of ["profiles", "emails", "public", "phones"]) await toggle(id);
    expect(button("Find committee")?.hasAttribute("disabled")).toBe(true);
    await click(button("Find committee"));
    expect(onAsk).not.toHaveBeenCalled();
  });

  it("keeps one choice per capability and remembers it for this space", async () => {
    render();
    await click(chip("emails", "Hunter.io"));
    expect(chip("emails", "Hunter.io")?.getAttribute("aria-pressed")).toBe("true");
    expect(chip("emails", "Althius")?.getAttribute("aria-pressed")).toBe("false");
    expect(chip("emails", "All")?.getAttribute("aria-pressed")).toBe("false");
    expect(localStorage.getItem(committeeProvidersKey("space-1"))).toContain('"emails":"hunter"');

    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(chip("emails", "Hunter.io")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("hides a search switched off, and brings back its provider when it is switched on again", async () => {
    render();
    await click(chip("emails", "Hunter.io"));
    await toggle("emails");
    expect(searchChip("emails")?.getAttribute("aria-pressed")).toBe("false");
    expect(method("emails")).toBeNull();
    expect(localStorage.getItem(committeeProvidersKey("space-1"))).toContain('"emails":"none"');
    await toggle("emails");
    expect(chip("emails", "Hunter.io")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("asks the bot to confirm the company's registry data only when Public records is on", async () => {
    const { onAsk } = render();
    await click(button("Find committee"));
    const on = (onAsk.mock.calls[0] as unknown as [string, string, string])[2];
    expect(on).toContain("public registry data");
    expect(on).toContain("still to be confirmed");
    // The partners of the company come from the registry, by their own tool, at no cost.
    expect(on).toContain("committee_partners");
    expect(on).toContain("with their qualification and no cost");
    onAsk.mockClear();
    await toggle("public");
    await click(button("Find committee"));
    const off = (onAsk.mock.calls[0] as unknown as [string, string, string])[2];
    expect(off).not.toContain("public registry data");
    expect(off).not.toContain("committee_partners");
  });

  it("counts only the capabilities Althius Intelligence handles, and stops when it handles none", async () => {
    render();
    expect(container.textContent).toContain(`Reserves ${committeeCreditsCeiling(3)} credits`);
    await choose("People", "5");
    expect(container.textContent).toContain(`Reserves ${committeeCreditsCeiling(5)} credits`);
    await click(chip("profiles", "Apollo"));
    expect(container.textContent).toContain("Reserves 20 credits");
    await click(chip("emails", "Hunter.io"));
    await toggle("phones");
    expect(container.textContent).not.toContain("Reserves");
    expect(container.textContent).toContain("External providers: no credits");
  });

  it("asks Althius Intelligence only for what was left switched on", async () => {
    const { onAsk } = render();
    const ask = async () => {
      onAsk.mockClear();
      await click(button("Find committee"));
      return (onAsk.mock.calls[0] as unknown as [string, string, string])[2];
    };
    expect(await ask()).toContain('include=["email","phone"]');
    await toggle("phones");
    expect(await ask()).toContain('include=["email"]');
    await toggle("emails");
    expect(await ask()).toContain("include=[]");
    // Switching phones back on brings back the provider it had.
    await toggle("phones");
    expect(await ask()).toContain('include=["phone"]');
  });

  it("keeps an app for phones when Althius Intelligence is not chosen there, so it only fills what was missing", async () => {
    const { onAsk } = render();
    await click(chip("phones", "Apollo"));
    await click(button("Find committee"));
    const context = (onAsk.mock.calls[0] as unknown as [string, string, string])[2];
    expect(context).toContain("Only if committee_find returned people");
    expect(context).toContain("phones");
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
