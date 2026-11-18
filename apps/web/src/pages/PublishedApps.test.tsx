// @vitest-environment jsdom

import type { PublishedPageSummary } from "@althius/contracts";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublishedAppsPage } from "./PublishedApps";

const hoisted = vi.hoisted(() => ({
  list: vi.fn<() => Promise<PublishedPageSummary[]>>(),
  unpublish: vi.fn<(input: { id: string }) => Promise<PublishedPageSummary>>(),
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
  Skeleton: ({ className }: { className?: string }) => <div className={className} />,
}));

vi.mock("../lib/rpc", () => ({
  rpc: {
    publishedPages: {
      list: () => hoisted.list(),
      unpublish: (input: { id: string }) => hoisted.unpublish(input),
    },
  },
}));

describe("PublishedAppsPage", () => {
  const sample: PublishedPageSummary = {
    id: "page-1",
    spaceId: "space-1",
    botId: "bot-1",
    botName: "Analyst",
    slug: "abcdefghijklmnop",
    title: "Q4 Pipeline Dashboard",
    url: "https://app.example.com/api/p/abcdefghijklmnop",
    access: "link",
    status: "live",
    fileCount: 2,
    totalBytes: 2048,
    contentHash: "hash-1",
    publishedAt: "2026-11-18T12:00:00.000Z",
    unpublishedAt: null,
  };

  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    hoisted.list.mockReset();
    hoisted.unpublish.mockReset();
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

  it("renders sandboxed preview cards and unpublishes a live page", async () => {
    hoisted.list.mockResolvedValue([sample]);
    hoisted.unpublish.mockResolvedValue({
      ...sample,
      status: "unpublished",
      unpublishedAt: "2026-11-18T12:10:00.000Z",
    });

    await act(async () => {
      root.render(<PublishedAppsPage />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Q4 Pipeline Dashboard");
    const frame = container.querySelector("iframe");
    expect(frame?.getAttribute("sandbox")).toBe("allow-scripts");

    const buttons = Array.from(container.querySelectorAll("button"));
    const unpublishButton = buttons.find((btn) =>
      btn.textContent?.toLowerCase().includes("unpublish"),
    );
    expect(unpublishButton).toBeTruthy();

    await act(async () => {
      unpublishButton?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(hoisted.unpublish).toHaveBeenCalledWith({ id: "page-1" });
    expect(container.textContent).toContain("Offline");
  });
});
