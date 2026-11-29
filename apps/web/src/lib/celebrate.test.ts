// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const confetti = vi.fn();
vi.mock("canvas-confetti", () => ({ default: confetti }));

import { celebrate, warmCelebration } from "./celebrate";

function fakeAudio(play: () => Promise<void> = async () => {}) {
  const created: {
    src: string;
    volume: number;
    preload: string;
    currentTime: number;
    load: ReturnType<typeof vi.fn>;
    play: ReturnType<typeof vi.fn>;
  }[] = [];
  class FakeAudio {
    src: string;
    volume = 1;
    preload = "";
    currentTime = 0;
    load = vi.fn();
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

  it("preloads once on warmCelebration and reuses the same Audio element across wins", () => {
    reducedMotion(true);
    const sounds = fakeAudio();
    warmCelebration();
    expect(sounds).toHaveLength(1);
    expect(sounds[0]?.preload).toBe("auto");
    sounds[0]!.currentTime = 2.5;
    celebrate({ x: 10, y: 10 });
    celebrate({ x: 10, y: 10 });
    expect(sounds).toHaveLength(1);
    expect(sounds[0]?.currentTime).toBe(0);
    expect(sounds[0]?.play).toHaveBeenCalledTimes(2);
  });

  it("plays instantly from a decoded Web Audio buffer after warmCelebration", async () => {
    reducedMotion(true);
    const sounds = fakeAudio();
    const start = vi.fn();
    const connect = vi.fn();
    const decoded = { duration: 6.4 };
    const decodeAudioData = vi.fn(async () => decoded);
    class FakeAudioContext {
      state = "running";
      destination = {};
      decodeAudioData = decodeAudioData;
      resume = vi.fn(async () => {});
      createBufferSource = vi.fn(() => ({ buffer: null, connect, start }));
      createGain = vi.fn(() => ({ gain: { value: 1 }, connect }));
    }
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })),
    );

    warmCelebration();
    await vi.waitFor(() => expect(decodeAudioData).toHaveBeenCalledTimes(1));
    celebrate({ x: 10, y: 10 });
    expect(start).toHaveBeenCalledWith(0);
    expect(sounds).toHaveLength(0);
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
