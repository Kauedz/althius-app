import { cn } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { CaretLeft, CaretRight, Scales } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { useUpcomingSignals } from "../../lib/signals/upcoming-signals";
import type { ScribbleMap } from "./banner-scribble";
import { drawBannerScribble } from "./banner-scribble";
import { REFORMA_NEXT_SCRIBBLE, REFORMA_SCRIBBLE } from "./banner-scribble-maps";
import { SignalCover } from "./signal-cover";
import { SignalShelf } from "./signal-shelf";

const ROTATE_MS = 8000;

type Slide = { id: string; drawing: ScribbleMap; content: ReactNode };

/** The "Em breve" badge every upcoming signal wears; never a button. */
export function ComingSoonBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-medium tracking-wide text-primary uppercase ring-1 ring-primary/30 ring-inset",
        className,
      )}
    >
      <Trans>Coming soon</Trans>
    </span>
  );
}

/**
 * The banner's drawing, drawn in code at the size it shows so it stays sharp; drawn again when the banner changes
 * size. A slide not yet shown waits to be drawn until it is.
 */
function ScribbleBackdrop({
  drawing,
  seed,
  shown,
}: {
  drawing: ScribbleMap;
  seed: number;
  shown: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [wanted, setWanted] = useState(shown);
  if (shown && !wanted) setWanted(true);
  useEffect(() => {
    const element = canvas.current;
    if (!element || !wanted) return;
    let frame = 0;
    const draw = () => {
      const { width, height } = element.getBoundingClientRect();
      const ctx = width > 0 && height > 0 ? element.getContext("2d") : null;
      if (!ctx) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawBannerScribble(ctx, width, height, drawing, seed);
    };
    if (typeof ResizeObserver === "undefined") {
      draw();
      return;
    }
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [drawing, seed, wanted]);
  return <canvas ref={canvas} className="absolute inset-0 -z-10 size-full opacity-70" />;
}

/**
 * The big banner at the top of Sinais, like a streaming catalog's hero: a drawing behind, the
 * headline in Oswald, and dots to move between slides. It rotates on its own (paused on hover and
 * for reduced motion). Today it promotes the upcoming Reforma Tributária signals.
 */
export function SignalsHero() {
  const { t } = useLingui();
  const upcoming = useUpcomingSignals();
  const priority = upcoming.signals.filter((signal) => signal.wave === 1);
  const later = upcoming.signals.filter((signal) => signal.wave === 2);
  const slides: Slide[] = [
    {
      id: "reforma",
      drawing: REFORMA_SCRIBBLE,
      content: (
        <>
          <ComingSoonBadge className="self-start" />
          <h2 className="max-w-xl font-heading text-[30px] leading-[1.1] font-light tracking-wide text-white uppercase md:text-[38px]">
            {upcoming.hero.title}
          </h2>
          <p className="max-w-lg text-[14.5px] text-white/80">{upcoming.hero.subtitle}</p>
          <ul className="mt-1 flex max-w-2xl flex-wrap gap-1.5">
            {priority.map((signal) => (
              <li
                key={signal.id}
                className="rounded-full bg-white/10 px-3 py-1 text-[12.5px] text-white/90 ring-1 ring-white/15 backdrop-blur-sm"
              >
                {signal.name}
              </li>
            ))}
          </ul>
        </>
      ),
    },
    {
      id: "reforma-fase-2",
      drawing: REFORMA_NEXT_SCRIBBLE,
      content: (
        <>
          <ComingSoonBadge className="self-start" />
          <h2 className="max-w-xl font-heading text-[30px] leading-[1.1] font-light tracking-wide text-white uppercase md:text-[38px]">
            <Trans>Next wave of Tax Reform signals</Trans>
          </h2>
          <p className="max-w-lg text-[14.5px] text-white/80">
            <Trans>
              Selective Tax, tax profile, the reform calendar for each account and rule change
              alerts.
            </Trans>
          </p>
          <ul className="mt-1 flex max-w-2xl flex-wrap gap-1.5">
            {later.map((signal) => (
              <li
                key={signal.id}
                className="rounded-full bg-white/10 px-3 py-1 text-[12.5px] text-white/90 ring-1 ring-white/15 backdrop-blur-sm"
              >
                {signal.name}
              </li>
            ))}
          </ul>
        </>
      ),
    },
  ];
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || slides.length < 2) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(
      () => setIndex((current) => (current + 1) % slides.length),
      ROTATE_MS,
    );
    return () => window.clearInterval(timer);
  }, [paused, slides.length]);
  const go = (delta: number) =>
    setIndex((current) => (current + delta + slides.length) % slides.length);

  return (
    <section
      aria-roledescription="carousel"
      aria-label={upcoming.hero.eyebrow}
      data-testid="signals-hero"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="relative isolate min-h-[260px] shrink-0 overflow-hidden rounded-2xl bg-neutral-950 md:min-h-[300px]"
    >
      {slides.map((slide, slideIndex) => (
        <div
          key={slide.id}
          aria-hidden={slideIndex !== index}
          inert={slideIndex !== index ? true : undefined}
          className={cn(
            "absolute inset-0 transition-opacity duration-700 ease-out motion-reduce:transition-none",
            slideIndex === index ? "opacity-100" : "pointer-events-none opacity-0",
          )}
        >
          <ScribbleBackdrop
            drawing={slide.drawing}
            seed={slideIndex + 7}
            shown={slideIndex === index}
          />
          <div className="absolute inset-0 -z-10 bg-gradient-to-r from-neutral-950 via-neutral-950/85 to-neutral-950/10" />
          <div className="flex h-full flex-col justify-center gap-3 p-6 md:p-10">
            <span className="flex items-center gap-2 text-[12px] tracking-wide text-white/60 uppercase">
              <Scales aria-hidden="true" weight="light" className="size-4" />
              <Trans>Tax Reform</Trans>
            </span>
            {slide.content}
          </div>
        </div>
      ))}
      <div className="absolute end-4 bottom-4 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={() => go(-1)}
          aria-label={t`Previous`}
          className="grid size-8 place-items-center rounded-full bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20"
        >
          <CaretLeft aria-hidden="true" className="size-4" />
        </button>
        <div className="flex items-center gap-1.5">
          {slides.map((slide, slideIndex) => (
            <button
              key={slide.id}
              type="button"
              aria-label={`${slideIndex + 1}/${slides.length}`}
              aria-current={slideIndex === index}
              onClick={() => setIndex(slideIndex)}
              className={cn(
                "h-1.5 rounded-full transition-all duration-300",
                slideIndex === index ? "w-6 bg-white" : "w-1.5 bg-white/40 hover:bg-white/70",
              )}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => go(1)}
          aria-label={t`Next`}
          className="grid size-8 place-items-center rounded-full bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/20"
        >
          <CaretRight aria-hidden="true" className="size-4" />
        </button>
      </div>
    </section>
  );
}

/**
 * The upcoming signals on a shelf like the catalog's, in the same card: its cover, name and phrase, with "Em breve"
 * where the arrow would be. Nothing on the card is a button.
 */
export function UpcomingSignalsShelf() {
  const { t } = useLingui();
  const upcoming = useUpcomingSignals();
  return (
    <div data-testid="upcoming-signals">
      <SignalShelf id="upcoming" title={t`Coming soon`}>
        {upcoming.signals.map((signal) => (
          <li key={signal.id} aria-disabled="true" className="w-60 min-w-0 shrink-0 sm:w-64">
            <article
              aria-label={signal.name}
              className="relative flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card"
            >
              <SignalCover
                id={signal.id}
                className="flex aspect-[2/1] w-full items-start justify-end rounded-t-[inherit] p-3"
              >
                <span
                  aria-hidden="true"
                  className="grid size-8 place-items-center rounded-full bg-background/60 text-foreground backdrop-blur-sm"
                >
                  <Scales weight="light" className="size-4" />
                </span>
              </SignalCover>
              <div className="flex flex-1 flex-col items-center gap-2 p-4 text-center">
                <h3 className="text-base leading-snug font-normal">{signal.name}</h3>
                <p className="line-clamp-2 text-sm text-muted-foreground">{signal.description}</p>
                <div className="mt-auto flex w-full items-end justify-between gap-3 pt-2">
                  <span className="text-label tracking-wide text-muted-foreground uppercase">
                    {signal.use === "monitoring"
                      ? t`Monitoring`
                      : signal.use === "prospecting"
                        ? t`Prospecting`
                        : t`Prospecting and monitoring`}
                  </span>
                  <ComingSoonBadge />
                </div>
              </div>
            </article>
          </li>
        ))}
      </SignalShelf>
    </div>
  );
}
