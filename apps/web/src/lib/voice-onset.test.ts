import { describe, expect, it, vi } from "vitest";
import {
  createVoiceOnset,
  VOICE_ONSET_CALIBRATE_MS,
  VOICE_ONSET_HOLD_MS,
  VOICE_ONSET_MIN_LEVEL,
} from "./voice-onset";

const TICK = 70;

/** Feeds one level every tick from `from` for `ms`, returning the time it stopped. */
function feed(onset: ReturnType<typeof createVoiceOnset>, level: number, from: number, ms: number) {
  let now = from;
  for (; now < from + ms; now += TICK) onset.hear(level, now);
  return now;
}

describe("the caller's voice over a reply", () => {
  it("cuts in once the voice holds above the bar after the echo is learned", () => {
    const onOnset = vi.fn();
    const onset = createVoiceOnset({ onOnset });
    let now = feed(onset, 0.05, 0, VOICE_ONSET_CALIBRATE_MS);
    now = feed(onset, 0.6, now, VOICE_ONSET_HOLD_MS - TICK);
    expect(onOnset).not.toHaveBeenCalled();
    feed(onset, 0.6, now, TICK * 2);
    expect(onOnset).toHaveBeenCalledOnce();
  });

  it("never fires on the bot's own echo, however long the reply", () => {
    const onOnset = vi.fn();
    const onset = createVoiceOnset({ onOnset });
    // The echo that leaks through is learned during calibration and stays under the bar after it.
    const now = feed(onset, 0.15, 0, VOICE_ONSET_CALIBRATE_MS);
    feed(onset, 0.15 * 2, now, 10_000);
    expect(onOnset).not.toHaveBeenCalled();
  });

  it("ignores a short sound such as a cough or a click", () => {
    const onOnset = vi.fn();
    const onset = createVoiceOnset({ onOnset });
    let now = feed(onset, 0, 0, VOICE_ONSET_CALIBRATE_MS);
    now = feed(onset, 0.9, now, TICK * 2);
    now = feed(onset, 0, now, TICK * 3);
    feed(onset, 0.9, now, TICK * 2);
    expect(onOnset).not.toHaveBeenCalled();
  });

  it("needs at least the quietest voice even in a silent room", () => {
    const onOnset = vi.fn();
    const onset = createVoiceOnset({ onOnset });
    const now = feed(onset, 0, 0, VOICE_ONSET_CALIBRATE_MS);
    feed(onset, VOICE_ONSET_MIN_LEVEL / 2, now, 2_000);
    expect(onOnset).not.toHaveBeenCalled();
  });

  it("fires once per reply and again after a reset", () => {
    const onOnset = vi.fn();
    const onset = createVoiceOnset({ onOnset });
    let now = feed(onset, 0, 0, VOICE_ONSET_CALIBRATE_MS);
    now = feed(onset, 0.8, now, 2_000);
    expect(onOnset).toHaveBeenCalledOnce();
    onset.reset();
    now = feed(onset, 0, now, VOICE_ONSET_CALIBRATE_MS);
    feed(onset, 0.8, now, 2_000);
    expect(onOnset).toHaveBeenCalledTimes(2);
  });
});
