import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPartialTranscripts, MAX_PARTIALS, PARTIAL_EVERY_MS } from "./partial-transcripts";

function setup(options: { wanted?: () => boolean } = {}) {
  let size = 0;
  const pending: { resolve: (text: string) => void; signal: AbortSignal }[] = [];
  const transcribe = vi.fn(
    (_audio: Blob, signal: AbortSignal) =>
      new Promise<string>((resolve) => pending.push({ resolve, signal })),
  );
  const onPartial = vi.fn();
  const partials = createPartialTranscripts({
    recording: () => (size ? new Blob([new Uint8Array(size)]) : null),
    wanted: options.wanted ?? (() => true),
    transcribe,
    onPartial,
  });
  return {
    partials,
    transcribe,
    onPartial,
    pending,
    grow: (bytes = 100) => {
      size += bytes;
    },
  };
}

describe("partial transcripts while the caller talks", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sends the recording so far and shows what came back", async () => {
    const { partials, transcribe, onPartial, pending, grow } = setup();
    partials.start();
    grow();
    await vi.advanceTimersByTimeAsync(PARTIAL_EVERY_MS);
    expect(transcribe).toHaveBeenCalledOnce();
    pending[0]?.resolve(" quero falar ");
    await vi.advanceTimersByTimeAsync(0);
    expect(onPartial).toHaveBeenCalledWith("quero falar");
    partials.stop();
  });

  it("asks one at a time and only when the recording grew", async () => {
    const { partials, transcribe, pending, grow } = setup();
    partials.start();
    grow();
    await vi.advanceTimersByTimeAsync(PARTIAL_EVERY_MS * 3);
    expect(transcribe).toHaveBeenCalledOnce();
    pending[0]?.resolve("quero");
    await vi.advanceTimersByTimeAsync(PARTIAL_EVERY_MS * 2);
    // Nothing new was recorded since the last one.
    expect(transcribe).toHaveBeenCalledOnce();
    grow();
    await vi.advanceTimersByTimeAsync(PARTIAL_EVERY_MS);
    expect(transcribe).toHaveBeenCalledTimes(2);
    partials.stop();
  });

  it("drops a partial that arrives after the final took over", async () => {
    const { partials, onPartial, pending, grow } = setup();
    partials.start();
    grow();
    await vi.advanceTimersByTimeAsync(PARTIAL_EVERY_MS);
    partials.stop();
    expect(pending[0]?.signal.aborted).toBe(true);
    pending[0]?.resolve("tarde demais");
    await vi.advanceTimersByTimeAsync(0);
    expect(onPartial).not.toHaveBeenCalled();
  });

  it("waits while the turn is not the caller's, and stops at the cap", async () => {
    let wanted = false;
    const { partials, transcribe, pending, grow } = setup({ wanted: () => wanted });
    partials.start();
    grow();
    await vi.advanceTimersByTimeAsync(PARTIAL_EVERY_MS * 2);
    expect(transcribe).not.toHaveBeenCalled();
    wanted = true;
    for (let index = 0; index < MAX_PARTIALS + 3; index += 1) {
      grow();
      await vi.advanceTimersByTimeAsync(PARTIAL_EVERY_MS);
      pending.at(-1)?.resolve("texto");
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(transcribe).toHaveBeenCalledTimes(MAX_PARTIALS);
    partials.stop();
  });

  it("skips a partial that failed and keeps going", async () => {
    const onPartial = vi.fn();
    let size = 0;
    const transcribe = vi
      .fn<(audio: Blob, signal: AbortSignal) => Promise<string>>()
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValue("de novo");
    const partials = createPartialTranscripts({
      recording: () => {
        size += 10;
        return new Blob([new Uint8Array(size)]);
      },
      wanted: () => true,
      transcribe,
      onPartial,
    });
    partials.start();
    await vi.advanceTimersByTimeAsync(PARTIAL_EVERY_MS * 2);
    expect(onPartial).toHaveBeenCalledWith("de novo");
    partials.stop();
  });
});
