import cheerUrl from "../assets/sounds/cheer-applause.mp3";

/** Where the celebration starts, in viewport pixels: the point a card was dropped. */
export interface CelebrationOrigin {
  x: number;
  y: number;
}

/**
 * Playback level of the applause recording, as a fraction of the file. The recording peaks near full scale, so 0.4
 * (about 8 dB down) leaves it audible but quiet next to music or a call. This is the one number to change.
 */
const CHEER_VOLUME = 0.4;

const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A short recording of applause and cheering. A blocked or missing audio device only means no sound. */
function cheer() {
  try {
    const audio = new Audio(cheerUrl);
    audio.volume = CHEER_VOLUME;
    void audio.play().catch(() => {});
  } catch {
    // No sound is not a failure.
  }
}

async function burst(origin: CelebrationOrigin) {
  try {
    // Loaded only when a company is won: most sessions never need the package.
    const { default: confetti } = await import("canvas-confetti");
    void confetti({
      particleCount: 90,
      spread: 70,
      startVelocity: 32,
      ticks: 160,
      zIndex: 10_000,
      origin: { x: origin.x / window.innerWidth, y: origin.y / window.innerHeight },
    });
  } catch {
    // The confetti is a nicety; it never gets in the way of the win.
  }
}

/** A company was won: confetti from where it was dropped (not with reduced motion) and a quiet cheer. */
export function celebrate(origin: CelebrationOrigin): void {
  cheer();
  if (!prefersReducedMotion()) void burst(origin);
}
