// @vitest-environment jsdom

import type { ContentPost, MarketingChannel } from "@althius/contracts";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});
vi.mock("@lingui/core/macro", () => ({
  t: (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, ""),
}));
vi.mock("@althius/ui-web", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@althius/ui-web")>()),
  toast: hoisted.toast,
}));

import { channelDisplayName } from "./channel-label";
import {
  clampPostDrawerWidth,
  PostComposerSheet,
  readPostDrawerWidth,
} from "./post-composer-sheet";

const CUID = "cmwmf7x4a000307tfjmb86585";

function channel(accountLabel: string): MarketingChannel {
  return {
    id: CUID,
    spaceId: "space-1",
    platform: "instagram",
    accountLabel,
    externalAccountId: "instagram:default",
    connectionId: "conn-1",
    status: "connected",
    dailyLimit: 5,
    lastError: null,
    lastVerifiedAt: null,
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
  };
}

const unnamed = (name: string) => `${name} (no name)`;

describe("channelDisplayName", () => {
  it("prefers the saved handle or account name", () => {
    expect(channelDisplayName(channel("@althius"), unnamed)).toBe("@althius");
  });

  it("never returns an empty label or an internal id", () => {
    expect(channelDisplayName(channel("  "), unnamed)).toBe("Instagram (no name)");
    expect(channelDisplayName(channel(CUID), unnamed)).toBe("Instagram (no name)");
    expect(channelDisplayName(channel("0b8c4c9e-1f27-4d0a-9d52-6a8d3b6a1c11"), unnamed)).toBe(
      "Instagram (no name)",
    );
  });
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  document.documentElement.dir = "";
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function renderSheet(
  channels: MarketingChannel[],
  overrides: Partial<ComponentProps<typeof PostComposerSheet>> = {},
) {
  const noop = vi.fn(async () => {
    throw new Error("unused");
  });
  await act(async () =>
    root.render(
      <PostComposerSheet
        open
        post={null}
        defaultDateKey="2027-01-10"
        channels={channels}
        busy={false}
        onOpenChange={() => undefined}
        onCreate={noop}
        onUpdate={noop}
        onApprove={noop}
        onReject={noop}
        onDuplicate={noop}
        onVerify={noop}
        onDelete={noop}
        onAskBot={() => undefined}
        {...overrides}
      />,
    ),
  );
  return document.getElementById("post-channel");
}

function post(status: ContentPost["status"] = "draft"): ContentPost {
  return {
    id: "post-1",
    spaceId: "space-1",
    channelId: null,
    platform: "instagram",
    format: "post",
    title: "Launch post",
    caption: "caption",
    hashtags: [],
    status,
    scheduledAt: "2027-01-10T09:00:00.000Z",
    publishedAt: null,
    externalPostId: null,
    externalUrl: null,
    approvedByUserId: null,
    approvedAt: null,
    approvedHash: null,
    proposedByBotId: "bot-1",
    lastError: null,
    attempts: 0,
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
    assets: [],
  };
}

describe("PostComposerSheet", () => {
  it("shows the channel name in the Channel select, not its id", async () => {
    const trigger = await renderSheet([channel("@althius")]);
    expect(trigger?.textContent).toContain("@althius");
    expect(document.body.textContent).not.toContain(CUID);
  });

  it("falls back to a platform-based label when the channel has no usable name", async () => {
    const trigger = await renderSheet([channel("")]);
    expect(trigger?.textContent).toContain("Instagram (no name)");
    expect(document.body.textContent).not.toContain(CUID);
  });

  it("pads the body like the header and keeps fields shrinkable", async () => {
    await renderSheet([channel("@althius")]);
    const body = document.getElementById("post-title")?.closest("div.flex-1");
    expect(body?.className).toContain("px-4");
    expect(body?.className).toContain("min-w-0");
    for (const id of ["post-platform", "post-format", "post-channel"]) {
      expect(document.getElementById(id)?.className).toContain("w-full");
    }
    expect(document.getElementById("post-scheduled")?.className).toContain("min-w-0");
  });
});

describe("post drawer width", () => {
  it("clamps the requested width between the minimum and the viewport-aware maximum", () => {
    expect(clampPostDrawerWidth(10, 1200)).toBe(420);
    expect(clampPostDrawerWidth(5000, 1200)).toBe(1100);
    expect(clampPostDrawerWidth(5000, 800)).toBe(736);
  });

  it("restores the saved width and applies it to the sheet and resize handle", async () => {
    vi.stubGlobal("innerWidth", 1200);
    localStorage.setItem("althius:marketing-post-drawer-width", "5000");
    expect(readPostDrawerWidth(1200)).toBe(1100);
    await renderSheet([channel("@althius")]);
    const handle = document.querySelector('[data-testid="post-drawer-resize-handle"]');
    expect(handle?.getAttribute("role")).toBe("separator");
    expect(handle?.getAttribute("aria-orientation")).toBe("vertical");
    expect(handle?.getAttribute("aria-valuenow")).toBe("1100");
    expect((document.querySelector('[data-testid="post-drawer"]') as HTMLElement).style.width).toBe(
      "1100px",
    );
  });

  it("resizes by 24px with the arrow keys and persists the new width", async () => {
    localStorage.setItem("althius:marketing-post-drawer-width", "500");
    await renderSheet([channel("@althius")]);
    const handle = document.querySelector('[data-testid="post-drawer-resize-handle"]')!;
    await act(async () => {
      handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    expect(handle.getAttribute("aria-valuenow")).toBe("524");
    expect(localStorage.getItem("althius:marketing-post-drawer-width")).toBe("524");
  });
});

describe("post drawer delete", () => {
  it("deletes only after confirmation, then closes the drawer and toasts", async () => {
    const onDelete = vi.fn(async () => undefined);
    const onOpenChange = vi.fn();
    await renderSheet([channel("@althius")], { post: post(), onDelete, onOpenChange });
    const button = document.querySelector<HTMLButtonElement>('[data-testid="post-drawer-delete"]')!;
    expect(button.disabled).toBe(false);
    await act(async () => button.click());
    expect(onDelete).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="delete-post-dialog"]')).not.toBeNull();
    await act(async () => {
      (document.querySelector('[data-testid="delete-post-confirm"]') as HTMLElement).click();
    });
    expect(onDelete).toHaveBeenCalledWith("post-1");
    expect(hoisted.toast.success).toHaveBeenCalledWith("Post deleted");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("disables delete while the post is publishing", async () => {
    await renderSheet([channel("@althius")], { post: post("publishing") });
    expect(
      document.querySelector<HTMLButtonElement>('[data-testid="post-drawer-delete"]')?.disabled,
    ).toBe(true);
  });
});
