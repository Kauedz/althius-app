// @vitest-environment jsdom

import type { AnnouncementDto } from "@althius/contracts";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnnouncementCard } from "./AnnouncementCard";

const hoisted = vi.hoisted(() => ({
  enabled: true,
  list: vi.fn<() => Promise<AnnouncementDto[]>>(),
  dismiss: vi.fn<(input: { id: string }) => Promise<{ ok: true }>>(),
}));

vi.mock("react-router-dom", () => ({
  Link: ({ to, children, ...props }: { to: string; children: ReactNode } & ComponentProps<"a">) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({ t: (parts: TemplateStringsArray) => parts.join("") }),
}));

vi.mock("@althius/ui-web", () => ({
  Badge: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  Button: ({ children, ...props }: ComponentProps<"button">) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  Card: ({ children, className }: { children: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
}));

vi.mock("../lib/bootstrap", () => ({
  getAnnouncementsEnabled: () => hoisted.enabled,
  subscribeAnnouncementsEnabled: () => () => {},
}));

vi.mock("../lib/rpc", () => ({
  rpc: {
    announcements: {
      list: () => hoisted.list(),
      dismiss: (input: { id: string }) => hoisted.dismiss(input),
    },
  },
}));

describe("AnnouncementCard", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    hoisted.enabled = true;
    hoisted.list.mockReset();
    hoisted.dismiss.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders plain text safely without executing HTML and dismisses on click", async () => {
    hoisted.list.mockResolvedValue([
      {
        id: "rel-1",
        label: "New",
        title: "SQL analysis <script>x</script>",
        body: "Explore data tables.",
        ctaLabel: "Open docs",
        ctaUrl: "https://docs.example.com/sql",
        published: true,
        startsAt: null,
        endsAt: null,
        createdAt: "2026-11-18T00:00:00.000Z",
        updatedAt: "2026-11-18T00:00:00.000Z",
      },
    ]);
    hoisted.dismiss.mockResolvedValue({ ok: true });

    await act(async () => {
      root.render(<AnnouncementCard />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("SQL analysis <script>x</script>");
    const link = container.querySelector('a[href="https://docs.example.com/sql"]');
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");

    const dismissButton = container.querySelector(
      'button[aria-label="Dismiss"]',
    ) as HTMLButtonElement;
    await act(async () => {
      dismissButton.click();
      await Promise.resolve();
    });

    expect(hoisted.dismiss).toHaveBeenCalledWith({ id: "rel-1" });
    expect(container.textContent).toBe("");
  });

  it("renders nothing when flag is disabled", async () => {
    hoisted.enabled = false;
    await act(async () => {
      root.render(<AnnouncementCard />);
      await Promise.resolve();
    });
    expect(container.textContent).toBe("");
    expect(hoisted.list).not.toHaveBeenCalled();
  });
});
