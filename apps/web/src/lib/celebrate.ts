import type confetti from "canvas-confetti";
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

type ConfettiFn = typeof confetti;

let confettiFn: ConfettiFn | null = null;
let confettiPromise: Promise<ConfettiFn> | null = null;

let cachedAudio: HTMLAudioElement | null = null;
let cachedAudioCtor: typeof Audio | null = null;

let audioContext: AudioContext | null = null;
let audioContextCtor: typeof AudioContext | null = null;
let decodedCheer: AudioBuffer | null = null;
let cheerBufferPromise: Promise<AudioBuffer | null> | null = null;

const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function loadConfetti(): Promise<ConfettiFn> {
  if (confettiFn) return Promise.resolve(confettiFn);
  confettiPromise ??= import("canvas-confetti").then(({ default: fn }) => {
    confettiFn = fn;
    return fn;
  });
  return confettiPromise;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof globalThis === "undefined") return null;
  const host = globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext };
  return typeof host.AudioContext === "function"
    ? host.AudioContext
    : typeof host.webkitAudioContext === "function"
      ? host.webkitAudioContext
      : null;
}

function syncAudioContextHost(): typeof AudioContext | null {
  const Ctor = getAudioContextCtor();
  if (Ctor !== audioContextCtor) {
    audioContext = null;
    audioContextCtor = Ctor;
    decodedCheer = null;
    cheerBufferPromise = null;
  }
  return Ctor;
}

function ensureAudioElement(): HTMLAudioElement | null {
  if (typeof Audio !== "function") return null;
  if (cachedAudio && cachedAudioCtor === Audio) return cachedAudio;
  try {
    const audio = new Audio(cheerUrl);
    audio.preload = "auto";
    audio.volume = CHEER_VOLUME;
    cachedAudio = audio;
    cachedAudioCtor = Audio;
    return audio;
  } catch {
    return null;
  }
}

function warmDecodedCheer(): void {
  const Ctor = syncAudioContextHost();
  if (decodedCheer || cheerBufferPromise) return;
  if (!Ctor || typeof fetch !== "function") return;
  try {
    audioContext ??= new Ctor();
  } catch {
    return;
  }
  const ctx = audioContext;
  cheerBufferPromise = fetch(cheerUrl)
    .then((response) => (response.ok ? response.arrayBuffer() : null))
    .then((bytes) => (bytes ? ctx.decodeAudioData(bytes) : null))
    .then((buffer) => {
      if (buffer && audioContext === ctx) decodedCheer = buffer;
      return buffer;
    })
    .catch(() => {
      if (audioContext === ctx) cheerBufferPromise = null;
      return null;
    });
}

function playDecodedCheer(): boolean {
  syncAudioContextHost();
  if (!audioContext || !decodedCheer) return false;
  try {
    if (audioContext.state === "suspended") {
      void audioContext.resume().catch(() => {});
    }
    const source = audioContext.createBufferSource();
    source.buffer = decodedCheer;
    const gain = audioContext.createGain();
    gain.gain.value = CHEER_VOLUME;
    source.connect(gain);
    gain.connect(audioContext.destination);
    source.start(0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Preloads the applause sound (and decoded Web Audio buffer) plus the confetti chunk when a user opens a stage
 * picker or starts dragging a card, so winning plays immediately with no download or decode delay.
 */
export function warmCelebration(): void {
  if (getAudioContextCtor() && typeof fetch === "function") {
    warmDecodedCheer();
  } else {
    ensureAudioElement();
  }
  if (!prefersReducedMotion()) {
    void loadConfetti().catch(() => {});
  }
}

/** A short recording of applause and cheering. A blocked or missing audio device only means no sound. */
function cheer() {
  if (playDecodedCheer()) return;
  try {
    const audio = ensureAudioElement();
    if (!audio) return;
    audio.volume = CHEER_VOLUME;
    try {
      audio.currentTime = 0;
    } catch {
      // Unloaded elements in some environments reject seeking before metadata loads.
    }
    void audio.play().catch(() => {});
    warmDecodedCheer();
  } catch {
    // No sound is not a failure.
  }
}

function fireConfetti(confetti: ConfettiFn, origin: CelebrationOrigin) {
  void confetti({
    particleCount: 90,
    spread: 70,
    startVelocity: 32,
    ticks: 160,
    zIndex: 10_000,
    origin: { x: origin.x / window.innerWidth, y: origin.y / window.innerHeight },
  });
}

function burst(origin: CelebrationOrigin) {
  try {
    if (confettiFn) {
      fireConfetti(confettiFn, origin);
      return;
    }
    // Loaded only when a company is won (or warmed right before): most sessions never need the package.
    void loadConfetti()
      .then((confetti) => fireConfetti(confetti, origin))
      .catch(() => {});
  } catch {
    // The confetti is a nicety; it never gets in the way of the win.
  }
}

/** A company was won: confetti from where it was dropped (not with reduced motion) and a quiet cheer. */
export function celebrate(origin: CelebrationOrigin): void {
  cheer();
  if (!prefersReducedMotion()) burst(origin);
}
