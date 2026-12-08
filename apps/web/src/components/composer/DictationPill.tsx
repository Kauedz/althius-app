import { Spinner } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { ChevronLeft, Mic } from "lucide-react";
import type { CSSProperties, PointerEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { dictation } from "../../lib/dictation";
import "./dictation-pill.css";
import type { DictateState } from "./use-dictate-to-draft";

/** How far left a held press slides before it cancels, in px. */
const CANCEL_DISTANCE = 64;
/** A press this long, released, stops the dictation; a shorter one latches it until the next tap. */
const HOLD_AFTER_MS = 300;
const SLIDE_MIN = 4;
const ATTACK_MS = 40;
const RELEASE_MS = 240;
const FLOOR = 0.1;
const WAVE_EVERY = 4;
const WAVE_MAX = 80;
const DT_MAX = 0.05;

type Wave = { hist: number[]; tick: number; acc: number };

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** One frame of the level history scrolling right to left, the newest bar at the right edge. */
function drawWave(wave: Wave, canvas: HTMLCanvasElement, level: number, color: string) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const W = Math.max(1, Math.round(rect.width * dpr));
  const H = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  wave.acc = Math.max(wave.acc, level);
  wave.tick = (wave.tick + 1) % WAVE_EVERY;
  if (wave.tick === 0) {
    wave.hist.push(wave.acc);
    wave.acc = 0;
    if (wave.hist.length > WAVE_MAX) wave.hist.shift();
  }
  const barWidth = 2 * dpr;
  const step = 3 * dpr;
  const shift = (wave.tick / WAVE_EVERY) * step;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = color;
  for (let i = 0; i < wave.hist.length; i += 1) {
    const v = wave.hist[wave.hist.length - 1 - i] ?? 0;
    const x = W - (i + 1) * step - shift;
    if (x + barWidth < 0) break;
    const h = Math.max(barWidth, (FLOOR + (1 - FLOOR) * v) * H);
    const edge = Math.min(1, Math.max(0, (x + barWidth / 2) / (W * 0.55)));
    ctx.globalAlpha = (0.35 + 0.65 * v) * (edge * edge * (3 - 2 * edge));
    ctx.beginPath();
    ctx.roundRect(x, (H - h) / 2, barWidth, h, barWidth / 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/**
 * The dictation microphone. A circle at rest; while it listens it opens leftwards into a capsule with the elapsed
 * time and a waveform that follows the voice. Tap to start and tap to stop, or hold and let go; slide left while
 * holding, or press Escape, to throw the recording away. `live` is false until the microphone is really open (a
 * permission prompt can come first), so letting go during the prompt does not stop it.
 */
export function DictationPill({
  state,
  live,
  disabled,
  onStart,
  onFinish,
  onCancel,
}: {
  state: DictateState;
  live: boolean;
  disabled?: boolean;
  onStart: () => void;
  onFinish: () => void;
  onCancel: () => void;
}) {
  const { t } = useLingui();
  const listening = state === "listening";
  const transcribing = state === "transcribing";
  const [pressed, setPressed] = useState(false);
  const [input, setInput] = useState<"pointer" | "key">("pointer");
  const rootRef = useRef<HTMLButtonElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const waveRef = useRef<HTMLCanvasElement>(null);
  const press = useRef({
    pointerId: null as number | null,
    downX: 0,
    downAt: 0,
    own: false,
    sliding: false,
  });
  const latest = useRef({ listening, live, onStart, onFinish, onCancel });
  latest.current = { listening, live, onStart, onFinish, onCancel };

  // The level and the clock are drawn each frame while listening, off React's render path.
  useEffect(() => {
    if (!listening) return;
    const wave: Wave = { hist: [], tick: 0, acc: 0 };
    const startedAt = performance.now();
    let target = 0;
    let env = 0;
    let last = startedAt;
    let raf = 0;
    const color = rootRef.current ? getComputedStyle(rootRef.current).color : "currentColor";
    const off = dictation.subscribeLevel((level) => {
      target = Math.min(1, level);
    });
    if (timeRef.current) timeRef.current.textContent = "0:00";
    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, DT_MAX);
      last = now;
      const tau = Math.max(1, target > env ? ATTACK_MS : RELEASE_MS) / 1000;
      env += (target - env) * (1 - Math.exp(-dt / tau));
      const text = clock(now - startedAt);
      if (timeRef.current && timeRef.current.textContent !== text)
        timeRef.current.textContent = text;
      if (waveRef.current) drawWave(wave, waveRef.current, env, color);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, [listening]);

  // Letting the window or tab go while a finger is down ends the recording instead of leaving it open.
  useEffect(() => {
    if (!pressed) return;
    const stop = () => {
      if (latest.current.live) latest.current.onFinish();
    };
    const onVisibility = () => {
      if (document.hidden) stop();
    };
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [pressed]);

  const settleSlide = () => {
    const root = rootRef.current;
    press.current.sliding = false;
    if (!root) return;
    delete root.dataset.sliding;
    root.style.setProperty("--dp-slide", "0px");
    root.style.setProperty("--dp-cancel", "0");
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (disabled || event.button !== 0 || !event.isPrimary || p.pointerId !== null) return;
    p.pointerId = event.pointerId;
    p.downX = event.clientX;
    p.downAt = performance.now();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // the pointer is already gone
    }
    setPressed(true);
    setInput("pointer");
    p.own = !latest.current.listening;
    if (p.own) latest.current.onStart();
  };

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    const root = rootRef.current;
    if (!root || p.pointerId !== event.pointerId || !latest.current.listening) return;
    const dx = event.clientX - p.downX;
    if (!p.sliding && dx > -SLIDE_MIN) return;
    p.sliding = true;
    root.dataset.sliding = "";
    const pull = Math.min(CANCEL_DISTANCE + 24, Math.max(0, -dx));
    root.style.setProperty("--dp-slide", `${-pull}px`);
    const progress = Math.min(1, pull / CANCEL_DISTANCE);
    root.style.setProperty("--dp-cancel", progress.toFixed(3));
    if (progress >= 1) {
      settleSlide();
      latest.current.onCancel();
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (event.pointerId !== p.pointerId) return;
    p.pointerId = null;
    setPressed(false);
    if (p.sliding) settleSlide();
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // already released
    }
    const now = latest.current;
    if (!now.listening) return;
    const held = performance.now() - p.downAt;
    if (p.own) {
      // A long press stops on release, but only once the microphone is open: a permission prompt eats the release.
      if (held >= HOLD_AFTER_MS && now.live) now.onFinish();
    } else {
      now.onFinish();
    }
  };

  const toggleByKey = () => {
    setInput("key");
    if (latest.current.listening) latest.current.onFinish();
    else latest.current.onStart();
  };

  return (
    <button
      ref={rootRef}
      type="button"
      disabled={disabled || transcribing}
      aria-label={listening ? t`Stop dictation` : t`Dictate`}
      aria-pressed={listening}
      aria-busy={transcribing || undefined}
      className="dictation-pill"
      data-state={state}
      data-pressed={pressed ? "" : undefined}
      data-input={input}
      style={{ "--dp-clock-w": "40px", "--dp-wave-w": "112px" } as CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={onPointerUp}
      onKeyDown={(event) => {
        if (event.key === "Escape" && latest.current.listening) {
          setInput("key");
          latest.current.onCancel();
          return;
        }
        if ((event.key === " " || event.key === "Enter") && !event.repeat) {
          event.preventDefault();
          toggleByKey();
        }
      }}
      onClick={(event) => {
        // A click with no pointer behind it (a screen reader's activate) still toggles.
        if (
          event.detail === 0 &&
          press.current.pointerId === null &&
          !("pointerType" in event.nativeEvent && event.nativeEvent.pointerType)
        ) {
          toggleByKey();
        }
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <span className="dictation-pill__capsule" aria-hidden="true" />
      <canvas ref={waveRef} className="dictation-pill__wave" />
      <span className="dictation-pill__cancel" aria-hidden="true">
        <ChevronLeft size={12} strokeWidth={2.2} />
        <span>{t`Cancel`}</span>
      </span>
      <span ref={timeRef} className="dictation-pill__time" aria-hidden="true">
        0:00
      </span>
      <span className="dictation-pill__glyph">
        <span className="dictation-pill__mic">
          <Mic size={16} strokeWidth={2} />
        </span>
        <span className="dictation-pill__busy" aria-hidden="true">
          <Spinner className="size-4" />
        </span>
        <span className="dictation-pill__stop" aria-hidden="true" />
      </span>
    </button>
  );
}
