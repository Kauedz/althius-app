// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const confetti = vi.fn();
vi.mock("canvas-confetti", () => ({ default: confetti }));

import { celebrate } from "./celebrate";

function fakeAudio() {
  const nodes = {
    gain: {
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
  };
  const connectable = () => {
    const node: Record<string, unknown> = {
      connect: (next: unknown) => next,
      start: vi.fn(),
      stop: vi.fn(),
      frequency: { value: 0 },
      Q: { value: 0 },
      gain: nodes.gain,
    };
    return node;
  };
  const instance = {
    currentTime: 0,
    sampleRate: 8000,
    destination: {},
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    createBuffer: (_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    }),
    createBufferSource: connectable,
    createBiquadFilter: connectable,
    createGain: connectable,
    createOscillator: connectable,
  };
  const created = vi.fn();
  class Context {
    constructor() {
      created();
      Object.assign(this, instance);
    }
  }
  return { Context, created, instance };
}

function reducedMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({ matches: reduce && query.includes("reduce") })),
  );
}

beforeEach(() => {
  confetti.mockClear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("celebrate", () => {
  it("throws confetti from where the card was dropped", async () => {
    reducedMotion(false);
    vi.stubGlobal("innerWidth", 1000);
    vi.stubGlobal("innerHeight", 500);
    celebrate({ x: 250, y: 100 });
    await vi.waitFor(() => expect(confetti).toHaveBeenCalledTimes(1));
    expect(confetti.mock.calls[0]?.[0]).toMatchObject({ origin: { x: 0.25, y: 0.2 } });
  });

  it("throws no confetti with reduced motion, but still cheers", async () => {
    reducedMotion(true);
    const { Context, created } = fakeAudio();
    vi.stubGlobal("AudioContext", Context);
    celebrate({ x: 10, y: 10 });
    await vi.advanceTimersByTimeAsync(50);
    expect(confetti).not.toHaveBeenCalled();
    expect(created).toHaveBeenCalledTimes(1);
  });

  it("plays a short cheer that is quiet and then lets the audio go", () => {
    reducedMotion(true);
    const { Context, instance } = fakeAudio();
    vi.stubGlobal("AudioContext", Context);
    celebrate({ x: 10, y: 10 });
    expect(instance.resume).toHaveBeenCalled();
    vi.advanceTimersByTime(3000);
    expect(instance.close).toHaveBeenCalled();
  });

  it("stays silent, without failing, when the audio is blocked or missing", () => {
    reducedMotion(true);
    vi.stubGlobal(
      "AudioContext",
      vi.fn(() => {
        throw new Error("blocked");
      }),
    );
    expect(() => celebrate({ x: 1, y: 1 })).not.toThrow();
    vi.stubGlobal("AudioContext", undefined);
    expect(() => celebrate({ x: 1, y: 1 })).not.toThrow();
  });
});
