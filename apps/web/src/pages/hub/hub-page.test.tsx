// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

vi.mock("../accounts/interactions-inbox", () => ({
  WorkspaceInteractionsInbox: () => <div data-testid="workspace-inbox" />,
}));

vi.mock("./agenda-tab", () => ({
  AgendaTab: ({
    createTrigger,
    createMeetingTrigger,
  }: {
    createTrigger?: number;
    createMeetingTrigger?: number;
  }) => (
    <div
      data-testid="hub-agenda-tab"
      data-cal-trigger={String(createTrigger ?? 0)}
      data-meeting-trigger={String(createMeetingTrigger ?? 0)}
    />
  ),
}));

import { HubPage } from "./hub-page";

let container: HTMLDivElement;
let root: Root;
let currentSearch = "";

function Probe() {
  currentSearch = useLocation().search;
  return null;
}

async function mount(entry = "/app/hub") {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[entry]}>
        <Probe />
        <HubPage />
      </MemoryRouter>,
    );
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  currentSearch = "";
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("HubPage", () => {
  it("opens on Inbox by default and switches cleanly to Agenda", async () => {
    await mount("/app/hub");
    const tabs = [...container.querySelectorAll('[role="tab"]')].map((el) =>
      el.textContent?.trim(),
    );
    expect(tabs).toEqual(["Inbox", "Agenda"]);
    expect(container.querySelector('[data-testid="workspace-inbox"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="hub-agenda-tab"]')).toBeNull();

    const agendaTab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (btn) => btn.textContent?.trim() === "Agenda",
    );
    await act(async () => agendaTab?.click());
    expect(currentSearch).toBe("?tab=agenda");
    expect(container.querySelector('[data-testid="hub-agenda-tab"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="workspace-inbox"]')).toBeNull();
  });

  it("opens directly on Agenda via ?tab=agenda and triggers New meeting and New calendar actions", async () => {
    await mount("/app/hub?tab=agenda");
    const agenda = () => container.querySelector('[data-testid="hub-agenda-tab"]');
    expect(agenda()).not.toBeNull();
    expect(agenda()?.getAttribute("data-meeting-trigger")).toBe("0");
    expect(agenda()?.getAttribute("data-cal-trigger")).toBe("0");

    const newMeeting = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("New meeting"),
    );
    const newCalendar = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("New calendar"),
    );
    expect(newMeeting).toBeDefined();
    expect(newCalendar).toBeDefined();

    await act(async () => newMeeting?.click());
    await act(async () => newCalendar?.click());
    expect(agenda()?.getAttribute("data-meeting-trigger")).toBe("1");
    expect(agenda()?.getAttribute("data-cal-trigger")).toBe("1");
  });
});
