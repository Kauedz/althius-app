export const NOTICE_SOUND_STORAGE_KEY = "althius.noticeSound";

function storage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

/** On unless the person turned it off: a notice that arrives silently is easy to miss. */
export function getNoticeSoundEnabled(): boolean {
  try {
    return storage()?.getItem(NOTICE_SOUND_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setNoticeSoundEnabled(enabled: boolean): void {
  try {
    storage()?.setItem(NOTICE_SOUND_STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // Private mode: the sound simply stays on.
  }
}

const NOTES_HZ = [880, 1175] as const;
const NOTE_SECONDS = 0.11;
const NOTE_GAIN = 0.05;

/** A short, soft two-note chime for a notice, unless the person turned the sound off. Never throws. */
export function playNoticeSound(): void {
  if (!getNoticeSoundEnabled()) return;
  const Context =
    globalThis.AudioContext ??
    (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return;
  try {
    const context = new Context();
    // A browser holds audio until the person has used the page; then this stays silent instead of failing.
    void context.resume().catch(() => undefined);
    const start = context.currentTime + 0.02;
    NOTES_HZ.forEach((hz, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = start + index * NOTE_SECONDS;
      oscillator.type = "sine";
      oscillator.frequency.value = hz;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(NOTE_GAIN, at + 0.02);
      gain.gain.linearRampToValueAtTime(0, at + NOTE_SECONDS);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + NOTE_SECONDS + 0.02);
    });
    window.setTimeout(() => void context.close().catch(() => undefined), 600);
  } catch {
    // No audio device: the toast is still there.
  }
}
