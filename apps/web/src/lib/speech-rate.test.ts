import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readSpeechRate, SPEECH_RATES, saveSpeechRate, speechRateKey } from "./speech-rate";

describe("speech speed", () => {
  const stored = new Map<string, string>();
  beforeEach(() => {
    stored.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("offers the five speeds, slowest first", () => {
    expect(SPEECH_RATES).toEqual([0.75, 1, 1.25, 1.5, 2]);
  });

  it("keeps each user's own speed", () => {
    saveSpeechRate("user-a", 1.5);
    saveSpeechRate("user-b", 0.75);
    expect(readSpeechRate("user-a")).toBe(1.5);
    expect(readSpeechRate("user-b")).toBe(0.75);
    expect(readSpeechRate("user-c")).toBe(1);
  });

  it("reads normal speed without a user or for a value it does not offer", () => {
    expect(readSpeechRate(null)).toBe(1);
    stored.set(speechRateKey("user-a"), "3");
    expect(readSpeechRate("user-a")).toBe(1);
  });

  it("forgets the choice when it is back to normal", () => {
    saveSpeechRate("user-a", 2);
    saveSpeechRate("user-a", 1);
    expect(stored.has(speechRateKey("user-a"))).toBe(false);
  });

  it("still answers when storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => undefined,
    });
    expect(readSpeechRate("user-a")).toBe(1);
    expect(() => saveSpeechRate("user-a", 1.5)).not.toThrow();
  });
});
