// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ watchers: new Set<(level: number) => void>() }));
vi.mock("../../lib/dictation", () => ({
  dictation: {
    subscribeLevel: (watcher: (level: number) => void) => {
      fake.watchers.add(watcher);
      return () => fake.watchers.delete(watcher);
    },
  },
}));

import { DictationWaveform } from "./DictationWaveform";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.useRealTimers();
  fake.watchers.clear();
});

it("rests as dots while it hears nothing and grows a bar with the voice, newest on the right", async () => {
  vi.useFakeTimers();
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<DictationWaveform />));
  const bars = () => [
    ...host.querySelectorAll<HTMLElement>('[data-testid="dictation-waveform"] span'),
  ];
  const scaleOf = (bar: HTMLElement) => {
    const match = /scaleY\(([^)]+)\)/.exec(bar.style.transform);
    return match ? Number(match[1]) : Number.NaN;
  };
  expect(bars().every((bar) => scaleOf(bar) === 0.125)).toBe(true);

  await act(async () => {
    for (const watcher of fake.watchers) watcher(0.9);
    vi.advanceTimersByTime(80);
  });
  const scales = bars().map(scaleOf);
  expect(scales.at(-1)).toBeGreaterThan(0.5);
  expect(scales.slice(0, -1).every((scale) => scale === 0.125)).toBe(true);

  await act(async () => root.unmount());
  expect(fake.watchers.size).toBe(0);
});
