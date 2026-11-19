// @vitest-environment jsdom

import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.hoisted(() => vi.fn());
const broadcast = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());
const flags = vi.hoisted(() => ({ broadcastEnabled: true }));

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
}));

vi.mock("../../lib/bootstrap", () => ({
  getTeamMapBroadcastEnabled: () => flags.broadcastEnabled,
  subscribeTeamMapEnabled: () => () => {},
  getScreensGridEnabled: () => false,
  subscribeScreensGridEnabled: () => () => {},
}));

vi.mock("../../lib/rpc", () => ({
  rpc: {
    teamMap: { list, broadcast },
  },
}));

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((acc, part, idx) => acc + part + (values[idx] ?? ""), ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@althius/ui-web", () => ({
  Badge: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  BotAvatar: ({ identity }: { identity: string }) => <span data-avatar={identity} />,
  BrandPulse: () => <span data-testid="brand-pulse" />,
  Button: ({
    variant: _v,
    size: _s,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props} />
  ),
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Spinner: () => <span data-testid="spinner" />,
  Textarea: (props: ComponentProps<"textarea">) => <textarea {...props} />,
}));

import { TeamMapPage } from "./TeamMapPage";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  flags.broadcastEnabled = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  list.mockReset();
  broadcast.mockReset();
  navigate.mockReset();
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  setter.call(el, value);
  el.selectionStart = value.length;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("TeamMapPage (F5)", () => {
  it("renders grouped bots, previews @mentions, and handles >10 confirmation bar", async () => {
    const manyBots = Array.from({ length: 12 }, (_, idx) => ({
      id: `b-${idx}`,
      name: idx === 0 ? "Maya" : idx === 1 ? "Theo" : `Bot${idx}`,
      description: "",
      sectionId: "sec-1",
      parentBotId: null,
      color: "blue",
      fleetManagement: false,
      chiefOfStaff: false,
      workStatus: idx === 0 ? ("working" as const) : ("idle" as const),
    }));

    list.mockResolvedValue({
      bots: manyBots,
      sections: [
        {
          id: "sec-1",
          name: "Growth",
          position: 0,
          botIds: manyBots.map((b) => b.id),
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
    broadcast
      .mockResolvedValueOnce({
        requiresConfirm: true,
        recipientCount: 12,
        deliveredTo: [],
        chiefRouted: false,
        stopped: false,
        unknownTags: [],
      })
      .mockResolvedValueOnce({
        deliveredTo: manyBots.map((b) => ({ botId: b.id, name: b.name })),
        chiefRouted: false,
        stopped: false,
        unknownTags: [],
      });

    await act(async () => {
      root.render(<TeamMapPage />);
    });
    await flush();

    expect(container.querySelector('button[aria-label="Maya, Working"]')).not.toBeNull();

    const textarea = container.querySelector<HTMLTextAreaElement>("textarea")!;
    await act(async () => setTextareaValue(textarea, "@everyone status check"));

    expect(container.querySelector('[data-testid="team-map-preview"]')?.textContent).toContain(
      "Maya, Theo +10",
    );

    const sendBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!;
    await act(async () => sendBtn.click());
    await flush();

    expect(broadcast).toHaveBeenCalledWith({
      message: "@everyone status check",
      confirmAll: undefined,
    });
    expect(container.querySelector('[data-testid="team-map-confirm"]')).not.toBeNull();

    const confirmBtn = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Confirm",
    )!;
    await act(async () => confirmBtn.click());
    await flush();

    expect(broadcast).toHaveBeenLastCalledWith({
      message: "@everyone status check",
      confirmAll: true,
    });
  });

  it("opens bot chat when clicking a node", async () => {
    list.mockResolvedValue({
      bots: [
        {
          id: "bot-7",
          name: "Clara",
          description: "SDR",
          sectionId: null,
          parentBotId: null,
          color: "blue",
          fleetManagement: true,
          chiefOfStaff: true,
          workStatus: "stopped",
        },
      ],
      sections: [],
    });

    await act(async () => {
      root.render(<TeamMapPage />);
    });
    await flush();

    const node = container.querySelector<HTMLButtonElement>('button[aria-label="Clara, Stopped"]')!;
    await act(async () => node.click());
    expect(navigate).toHaveBeenCalledWith("/app/bot-7");
  });
});
