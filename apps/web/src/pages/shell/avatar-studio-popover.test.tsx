// @vitest-environment jsdom

import type { BotAvatarSet } from "@althius/contracts";
import { DEFAULT_BOT_AVATAR_COLOR } from "@althius/ui-web";
import type { ReactNode } from "react";
import { act, useState } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
}));

import { AvatarStudioPopover } from "./avatar-studio-popover";

let container: HTMLDivElement;
let root: Root;
const changed = vi.fn<(value: string, avatarSet?: BotAvatarSet) => void>();

function Harness({
  value: initial,
  avatarSet: initialSet,
}: {
  value: string;
  avatarSet?: BotAvatarSet;
}) {
  const [value, setValue] = useState(initial);
  const [avatarSet, setAvatarSet] = useState(initialSet);
  return (
    <AvatarStudioPopover
      value={value}
      identity="sample-bot"
      avatarSet={avatarSet}
      onChange={(next, nextSet) => {
        changed(next, nextSet);
        setValue(next);
        if (nextSet !== undefined) setAvatarSet(nextSet);
      }}
    />
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as typeof window.matchMedia;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  changed.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
function button(name: string) {
  const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (node) => node.getAttribute("aria-label") === name || node.textContent === name,
  );
  if (!found) throw new Error(`Missing button ${name}`);
  return found;
}
async function click(name: string) {
  await act(async () => button(name).click());
}
async function render(value: string, avatarSet?: BotAvatarSet, key = "initial") {
  await act(async () => root.render(<Harness key={key} value={value} avatarSet={avatarSet} />));
}

describe("selectable bot icon sets", () => {
  it("keeps a legacy appearance on open, saves an Orbe switch, and restores the saved set on reload", async () => {
    await render("#10B981");
    await click("Customize bot avatar");
    expect(button("Signal").getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector(".alt-sinal")).not.toBeNull();
    expect(changed).not.toHaveBeenCalled();
    await click("Orbe");
    expect(changed).toHaveBeenLastCalledWith("#10B981", "althius");
    expect(document.querySelector(".alt-pico")).not.toBeNull();
    await render("#10B981", "althius", "reload");
    await click("Customize bot avatar");
    expect(button("Orbe").getAttribute("aria-selected")).toBe("true");
    await click("Signal");
    expect(changed).toHaveBeenLastCalledWith("#10B981", "organic");
    expect(document.querySelector(".alt-sinal")).not.toBeNull();
  });

  it("offers colors only, with no shape grid", async () => {
    await render("#10B981");
    await click("Customize bot avatar");
    expect(document.querySelector('button[aria-label^="Shape "]')).toBeNull();
    expect(document.querySelector('[data-testid="avatar-studio-default"]')).toBeNull();
  });

  it("saves a chosen color as a plain color", async () => {
    await render("#10B981");
    await click("Customize bot avatar");
    await click("Color #EF4444");
    expect(changed).toHaveBeenLastCalledWith("#EF4444", undefined);
  });
  it("leaves a photo intact until the user explicitly selects another set", async () => {
    const photo = "data:image/png;base64,abc";
    await render(photo);
    expect(document.querySelector(`img[src="${photo}"]`)).not.toBeNull();
    await click("Customize bot avatar");
    expect(changed).not.toHaveBeenCalled();
    expect(document.querySelector(`img[src="${photo}"]`)).not.toBeNull();
    await click("Orbe");
    expect(changed).toHaveBeenLastCalledWith(DEFAULT_BOT_AVATAR_COLOR, "althius");
    expect(document.querySelector(`img[src="${photo}"]`)).toBeNull();
  });

  it("reads a legacy shape value, keeps its set and saves a plain colour", async () => {
    await render("#8B5CF6::shape_2", "organic");
    await click("Customize bot avatar");
    expect(changed).not.toHaveBeenCalled();
    await click("Color #10B981");
    expect(changed).toHaveBeenLastCalledWith("#10B981", undefined);
    expect(button("Signal").getAttribute("aria-selected")).toBe("true");
    await click("Orbe");
    expect(changed).toHaveBeenLastCalledWith("#10B981", "althius");
  });
});
