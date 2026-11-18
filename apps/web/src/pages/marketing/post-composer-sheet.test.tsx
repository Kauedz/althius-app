// @vitest-environment jsdom

import type { MarketingChannel } from "@althius/contracts";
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

import { channelDisplayName } from "./channel-label";
import { PostComposerSheet } from "./post-composer-sheet";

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
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function renderSheet(channels: MarketingChannel[]) {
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
        onAskBot={() => undefined}
      />,
    ),
  );
  return document.getElementById("post-channel");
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
