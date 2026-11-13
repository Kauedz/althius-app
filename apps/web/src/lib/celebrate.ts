/** Where the celebration starts, in viewport pixels: the point a card was dropped. */
export interface CelebrationOrigin {
  x: number;
  y: number;
}

const CLAPS = 36;
const SPAN_SECONDS = 1.3;
/** Loudest clap: the cheer is meant to be heard, not to startle. */
const CLAP_GAIN = 0.07;

const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function audioContext(): AudioContext | null {
  const host = globalThis as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Context = host.AudioContext ?? host.webkitAudioContext;
  return Context ? new Context() : null;
}

/**
 * A short, quiet applause made on the spot: bursts of filtered noise that thicken and thin out, then two soft notes
 * going up. Nothing is downloaded, so there is no sound file to license. An audio device that is blocked or missing
 * only means no sound.
 */
function cheer() {
  try {
    const context = audioContext();
    if (!context) return;
    void context.resume().catch(() => {});
    const start = context.currentTime + 0.02;

    const length = Math.floor(context.sampleRate * 0.05);
    const noise = context.createBuffer(1, length, context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < length; i++) samples[i] = Math.random() * 2 - 1;

    for (let i = 0; i < CLAPS; i++) {
      const progress = i / (CLAPS - 1);
      const at = start + progress ** 0.85 * SPAN_SECONDS;
      const crowd = Math.sin(Math.PI * progress) * 0.7 + 0.3;
      const source = context.createBufferSource();
      source.buffer = noise;
      const band = context.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = 1500 + Math.random() * 2500;
      band.Q.value = 0.8;
      const level = context.createGain();
      const peak = CLAP_GAIN * crowd * (0.5 + Math.random() * 0.5);
      level.gain.setValueAtTime(0.0001, at);
      level.gain.linearRampToValueAtTime(peak, at + 0.002);
      level.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
      source.connect(band).connect(level).connect(context.destination);
      source.start(at);
    }

    [523.25, 783.99].forEach((frequency, index) => {
      const at = start + index * 0.1;
      const tone = context.createOscillator();
      tone.type = "triangle";
      tone.frequency.value = frequency;
      const level = context.createGain();
      level.gain.setValueAtTime(0.0001, at);
      level.gain.linearRampToValueAtTime(0.035, at + 0.01);
      level.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);
      tone.connect(level).connect(context.destination);
      tone.start(at);
      tone.stop(at + 0.3);
    });

    setTimeout(() => void context.close().catch(() => {}), (SPAN_SECONDS + 0.6) * 1000);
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
