// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const confetti = vi.fn();
vi.mock("canvas-confetti", () => ({ default: confetti }));

import { celebrate } from "./celebrate";

function fakeAudio(play: () => Promise<void> = async () => {}) {
  const created: { src: string; volume: number; play: ReturnType<typeof vi.fn> }[] = [];
  class FakeAudio {
    src: string;
    volume = 1;
    play = vi.fn(play);
    constructor(src: string) {
      this.src = src;
      created.push(this);
    }
  }
  vi.stubGlobal("Audio", FakeAudio);
  return created;
}

function reducedMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({ matches: reduce && query.includes("reduce") })),
  );
}

beforeEach(() => {
  confetti.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("celebrate", () => {
  it("throws confetti from where the card was dropped", async () => {
    reducedMotion(false);
    fakeAudio();
    vi.stubGlobal("innerWidth", 1000);
    vi.stubGlobal("innerHeight", 500);
    celebrate({ x: 250, y: 100 });
    await vi.waitFor(() => expect(confetti).toHaveBeenCalledTimes(1));
    expect(confetti.mock.calls[0]?.[0]).toMatchObject({ origin: { x: 0.25, y: 0.2 } });
  });

  it("plays the applause recording once, quietly, together with the confetti", async () => {
    reducedMotion(false);
    const sounds = fakeAudio();
    celebrate({ x: 10, y: 10 });
    expect(sounds).toHaveLength(1);
    expect(sounds[0]?.src).toMatch(/cheer-applause/);
    expect(sounds[0]?.volume).toBeGreaterThan(0);
    expect(sounds[0]?.volume).toBeLessThanOrEqual(0.5);
    expect(sounds[0]?.play).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(confetti).toHaveBeenCalledTimes(1));
  });

  it("throws no confetti with reduced motion, but still cheers", async () => {
    reducedMotion(true);
    const sounds = fakeAudio();
    celebrate({ x: 10, y: 10 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(confetti).not.toHaveBeenCalled();
    expect(sounds[0]?.play).toHaveBeenCalledTimes(1);
  });

  it("stays silent, without failing, when the browser blocks the sound or has no audio", async () => {
    reducedMotion(true);
    fakeAudio(async () => {
      throw new Error("blocked until the page is touched");
    });
    expect(() => celebrate({ x: 1, y: 1 })).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    vi.stubGlobal(
      "Audio",
      vi.fn(() => {
        throw new Error("no audio");
      }),
    );
    expect(() => celebrate({ x: 1, y: 1 })).not.toThrow();
  });
});
