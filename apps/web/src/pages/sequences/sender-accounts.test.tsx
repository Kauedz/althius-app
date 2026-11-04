// @vitest-environment jsdom

import type { SenderAccount, UnipileSetupState } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { SenderAccounts } from "./sender-accounts";

const setup = (overrides: Partial<UnipileSetupState> = {}): UnipileSetupState => ({
  canConfigure: true,
  configured: true,
  webhookUrl: "https://app.example/api/v1/unipile/webhook",
  ...overrides,
});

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

function render(accounts: SenderAccount[] = [], state: UnipileSetupState = setup()) {
  const props = {
    onConnect: vi.fn(async () => {}),
    onDisconnect: vi.fn(async () => {}),
    onSaveCredentials: vi.fn(async () => {}),
  };
  act(() => root.render(<SenderAccounts accounts={accounts} setup={state} {...props} />));
  return props;
}

const account = (
  channel: SenderAccount["channel"],
  status: SenderAccount["status"],
): SenderAccount => ({
  channel,
  status,
  connectedAt: status === "pending" ? null : "2026-11-01T00:00:00.000Z",
});

const row = (name: string) =>
  [...container.querySelectorAll("li")].find((li) => li.textContent?.includes(name)) as HTMLElement;
const button = (scope: ParentNode, label: string) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent === label);

function setValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("SenderAccounts", () => {
  it("shows the three channels, each with the state of the account the person has", () => {
    render([
      account("email", "connected"),
      account("linkedin", "attention"),
      account("whatsapp", "pending"),
    ]);
    expect(row("Email").textContent).toContain("Connected");
    expect(row("LinkedIn").textContent).toContain("Needs attention");
    expect(row("WhatsApp").textContent).toContain("Waiting for Unipile");
  });

  it("connects a channel, reconnects one that needs attention and disconnects a connected one", async () => {
    const props = render([account("email", "connected"), account("linkedin", "attention")]);
    await act(async () => button(row("WhatsApp"), "Connect")?.click());
    expect(props.onConnect).toHaveBeenCalledWith("whatsapp", false);
    await act(async () => button(row("LinkedIn"), "Reconnect")?.click());
    expect(props.onConnect).toHaveBeenCalledWith("linkedin", true);
    await act(async () => button(row("Email"), "Disconnect")?.click());
    expect(props.onDisconnect).toHaveBeenCalledWith("email");
  });

  it("lets an admin save the credentials, and shows where Unipile should call", async () => {
    const props = render([], setup({ configured: false }));
    expect(container.textContent).toContain("https://app.example/api/v1/unipile/webhook");
    expect(button(row("WhatsApp"), "Connect")?.hasAttribute("disabled")).toBe(true);
    const key = container.querySelector<HTMLInputElement>('input[aria-label="API key"]');
    const secret = container.querySelector<HTMLInputElement>('input[aria-label="Webhook secret"]');
    if (!key || !secret) throw new Error("credential fields missing");
    expect(key.type).toBe("password");
    expect(secret.type).toBe("password");
    await act(async () => {
      setValue(key, "the-key");
      setValue(secret, "the-secret");
    });
    await act(async () => button(container, "Save")?.click());
    expect(props.onSaveCredentials).toHaveBeenCalledWith({
      apiKey: "the-key",
      webhookSecret: "the-secret",
    });
  });

  it("asks someone else to set Unipile up when the person cannot", () => {
    render([], setup({ configured: false, canConfigure: false }));
    expect(container.querySelector("input")).toBeNull();
    expect(container.textContent).toContain("An admin needs to set up Unipile first");
  });

  it("shows no credential form once Unipile is set up", () => {
    render();
    expect(container.querySelector("input")).toBeNull();
    expect(button(row("WhatsApp"), "Connect")?.hasAttribute("disabled")).toBe(false);
  });
});

describe("a channel connected through a bridge", () => {
  function renderBridged(state: UnipileSetupState = setup({ configured: false })) {
    const bridge = {
      start: vi.fn(async () => ({ status: "waiting" as const })),
      submit: vi.fn(async () => ({ status: "waiting" as const })),
      wait: vi.fn(async () => ({ status: "waiting" as const })),
      cancel: vi.fn(async () => {}),
    };
    const props = {
      onConnect: vi.fn(async () => {}),
      onDisconnect: vi.fn(async () => {}),
      onSaveCredentials: vi.fn(async () => {}),
    };
    act(() =>
      root.render(
        <SenderAccounts
          accounts={[]}
          setup={state}
          bridged={["whatsapp"]}
          bridge={bridge}
          {...props}
        />,
      ),
    );
    return { bridge, props };
  }
  const connect = (name: string) =>
    [...row(name).querySelectorAll("button")].find((b) => b.textContent === "Connect");

  it("opens the notice of the risk instead of leaving for Unipile", async () => {
    const { props, bridge } = renderBridged();
    await act(async () => connect("WhatsApp")?.click());
    expect(document.body.textContent).toContain("at your own risk");
    expect(props.onConnect).not.toHaveBeenCalled();
    expect(bridge.start).not.toHaveBeenCalled();
  });

  it("connects without Unipile being set up", () => {
    renderBridged();
    expect(connect("WhatsApp")?.disabled).toBe(false);
    expect(connect("LinkedIn")?.disabled).toBe(true);
  });

  it("leaves a channel that is not bridged to Unipile", async () => {
    const { props } = renderBridged(setup());
    await act(async () => connect("LinkedIn")?.click());
    expect(props.onConnect).toHaveBeenCalledWith("linkedin", false);
  });
});

describe("the e-mail account", () => {
  it("can be connected without Unipile, since it is the person's Gmail", () => {
    const props = render([], setup({ configured: false }));
    const connect = [...row("Email").querySelectorAll("button")].find(
      (b) => b.textContent === "Connect",
    );
    expect(connect?.disabled).toBe(false);
    expect(props.onConnect).not.toHaveBeenCalled();
  });
});
