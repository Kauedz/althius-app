// @vitest-environment jsdom
import type { LogoAvatarActivity } from "@althius/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { avatarTier, useSuccessFlash, visualStateFor } from "./avatar-state.js";

describe("visualStateFor", () => {
  it.each([
    ["idle", "ocioso"],
    ["thinking", "pensando"],
    ["reading", "pensando"],
    ["computer", "pensando"],
    ["writing", "respondendo"],
    ["working", "respondendo"],
    ["waiting", "aguardando"],
    ["error", "erro"],
  ] as const)("%s -> %s", (activity, state) => {
    expect(visualStateFor(activity)).toBe(state);
  });
});

describe("avatarTier", () => {
  it.each([
    [16, "xs"],
    [24, "sm"],
    [32, "md"],
    [48, "lg"],
  ] as const)("%ipx -> %s", (size, tier) => expect(avatarTier(size)).toBe(tier));
});

describe("useSuccessFlash", () => {
  let flash = false;
  function Probe({ activity }: { activity: LogoAvatarActivity }) {
    flash = useSuccessFlash(activity);
    return null;
  }
  function mount(first: LogoAvatarActivity) {
    const root = createRoot(document.createElement("div"));
    act(() => root.render(<Probe activity={first} />));
    return (next: LogoAvatarActivity) => act(() => root.render(<Probe activity={next} />));
  }
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("fires once for 1.6s when work ends in idle", () => {
    const set = mount("thinking");
    expect(flash).toBe(false);
    set("idle");
    expect(flash).toBe(true);
    act(() => vi.advanceTimersByTime(1599));
    expect(flash).toBe(true);
    act(() => vi.advanceTimersByTime(2));
    expect(flash).toBe(false);
  });

  it.each(["error", "waiting"] as const)("does not fire when work ends in %s", (next) => {
    const set = mount("working");
    set(next);
    expect(flash).toBe(false);
  });
});
