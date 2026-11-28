// @vitest-environment jsdom

import type { SenderAccount } from "@althius/contracts";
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

import { SenderAccounts } from "./sender-accounts";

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

function render(
  accounts: SenderAccount[] = [],
  extras: {
    bridged?: SenderAccount["channel"][];
    bridge?: {
      start: (channel: SenderAccount["channel"]) => Promise<{ status: "waiting" }>;
      submit: (
        channel: SenderAccount["channel"],
        loginId: string,
        stepId: string,
        values: Record<string, string>,
      ) => Promise<{ status: "waiting" }>;
      wait: (
        channel: SenderAccount["channel"],
        loginId: string,
        stepId: string,
      ) => Promise<{ status: "waiting" }>;
      cancel: (channel: SenderAccount["channel"], loginId: string) => Promise<void>;
    };
  } = {},
) {
  const props = {
    onConnect: vi.fn(async () => {}),
    onDisconnect: vi.fn(async () => {}),
  };
  act(() =>
    root.render(
      <SenderAccounts
        accounts={accounts}
        bridged={extras.bridged}
        bridge={extras.bridge}
        {...props}
      />,
    ),
  );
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

describe("SenderAccounts", () => {
  it("shows the three channels, each with the state of the account the person has", () => {
    render(
      [
        account("email", "connected"),
        account("linkedin", "attention"),
        account("whatsapp", "pending"),
      ],
      {
        bridged: ["whatsapp", "linkedin"],
        bridge: {
          start: vi.fn(),
          submit: vi.fn(),
          wait: vi.fn(),
          cancel: vi.fn(),
        },
      },
    );
    expect(row("Email").textContent).toContain("Connected");
    expect(row("LinkedIn").textContent).toContain("Needs attention");
    expect(row("WhatsApp").textContent).toContain("Connecting");
  });

  it("connects e-mail through the hook and disconnects a connected one", async () => {
    const props = render([account("email", "connected")], {
      bridged: ["whatsapp", "linkedin"],
      bridge: { start: vi.fn(), submit: vi.fn(), wait: vi.fn(), cancel: vi.fn() },
    });
    // The state opens a small panel with the way out, so a connected account is not one click from leaving.
    expect(button(row("Email"), "Disconnect")).toBeUndefined();
    await act(async () => button(row("Email"), "Connected")?.click());
    await act(async () => button(row("Email"), "Disconnect")?.click());
    expect(props.onDisconnect).toHaveBeenCalledWith("email");
  });

  it("disables WhatsApp and LinkedIn until a bridge is available", () => {
    render();
    expect(button(row("WhatsApp"), "Connect")?.hasAttribute("disabled")).toBe(true);
    expect(button(row("LinkedIn"), "Connect")?.hasAttribute("disabled")).toBe(true);
    expect(button(row("Email"), "Connect")?.hasAttribute("disabled")).toBe(false);
  });
});

describe("a channel connected through a bridge", () => {
  function renderBridged() {
    const bridge = {
      start: vi.fn(async () => ({ status: "waiting" as const })),
      submit: vi.fn(async () => ({ status: "waiting" as const })),
      wait: vi.fn(async () => ({ status: "waiting" as const })),
      cancel: vi.fn(async () => {}),
    };
    const props = {
      onConnect: vi.fn(async () => {}),
      onDisconnect: vi.fn(async () => {}),
    };
    act(() =>
      root.render(
        <SenderAccounts accounts={[]} bridged={["whatsapp"]} bridge={bridge} {...props} />,
      ),
    );
    return { bridge, props };
  }
  const connect = (name: string) =>
    [...row(name).querySelectorAll("button")].find((b) => b.textContent === "Connect");

  it("opens the notice of the risk instead of calling onConnect", async () => {
    const { props, bridge } = renderBridged();
    await act(async () => connect("WhatsApp")?.click());
    expect(document.body.textContent).toContain("at your own risk");
    expect(props.onConnect).not.toHaveBeenCalled();
    expect(bridge.start).not.toHaveBeenCalled();
  });

  it("enables only the bridged channel", () => {
    renderBridged();
    expect(connect("WhatsApp")?.disabled).toBe(false);
    expect(connect("LinkedIn")?.disabled).toBe(true);
  });
});

describe("the e-mail account", () => {
  it("connects without a bridge, from the mailbox the person picks", async () => {
    const props = render();
    const connect = [...row("Email").querySelectorAll("button")].find(
      (b) => b.textContent === "Connect",
    );
    expect(connect?.disabled).toBe(false);
    await act(async () => connect?.click());
    const choices = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")];
    expect(choices.map((item) => item.textContent)).toEqual(["Gmail", "Outlook"]);
    await act(async () => choices[1]?.click());
    expect(props.onConnect).toHaveBeenCalledWith("email", "outlook");
  });
});
