import { cn } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { CaretLeft, CaretRight, Scales } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import cover2 from "../../assets/signals/cover-2.webp";
import cover4 from "../../assets/signals/cover-4.webp";
import { UPCOMING_SIGNALS, UPCOMING_SIGNALS_HERO } from "../../lib/signals/upcoming-signals";

const ROTATE_MS = 8000;

type Slide = { id: string; image: string; content: ReactNode };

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
 * The big banner at the top of Sinais, like a streaming catalog's hero: a drawing behind, the
 * headline in Oswald, and dots to move between slides. It rotates on its own (paused on hover and
 * for reduced motion). Today it promotes the upcoming Reforma Tributária signals.
 */
export function SignalsHero() {
  const { i18n, t } = useLingui();
  const priority = UPCOMING_SIGNALS.filter((signal) => signal.wave === 1);
  const later = UPCOMING_SIGNALS.filter((signal) => signal.wave === 2);
  const slides: Slide[] = [
    {
      id: "reforma",
      image: cover2,
      content: (
        <>
          <ComingSoonBadge />
          <h2 className="max-w-xl font-heading text-[30px] leading-[1.1] font-light tracking-wide text-white uppercase md:text-[38px]">
            {i18n._(UPCOMING_SIGNALS_HERO.title)}
          </h2>
          <p className="max-w-lg text-[14.5px] text-white/80">
            {i18n._(UPCOMING_SIGNALS_HERO.subtitle)}
          </p>
          <ul className="mt-1 flex max-w-2xl flex-wrap gap-1.5">
            {priority.map((signal) => (
              <li
                key={signal.id}
                className="rounded-full bg-white/10 px-3 py-1 text-[12.5px] text-white/90 ring-1 ring-white/15 backdrop-blur-sm"
              >
                {i18n._(signal.name)}
              </li>
            ))}
          </ul>
        </>
      ),
    },
    {
      id: "reforma-fase-2",
      image: cover4,
      content: (
        <>
          <ComingSoonBadge />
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
                {i18n._(signal.name)}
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
      aria-label={i18n._(UPCOMING_SIGNALS_HERO.eyebrow)}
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
          <img
            src={slide.image}
            alt=""
            className="absolute inset-0 -z-10 size-full object-cover object-right opacity-70"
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

/** The upcoming signals as a catalog row of cards that are not clickable: each wears "Em breve". */
export function UpcomingSignalsRow() {
  const { i18n, t } = useLingui();
  return (
    <section className="flex flex-col gap-3" data-testid="upcoming-signals">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-light tracking-wide uppercase">
          <Trans>Tax Reform · coming soon</Trans>
        </h2>
        <span className="text-[12.5px] text-muted-foreground">
          {t`${UPCOMING_SIGNALS.length} signals on the way`}
        </span>
      </div>
      <ul className="rk-scroll -mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
        {UPCOMING_SIGNALS.map((signal) => (
          <li
            key={signal.id}
            aria-disabled="true"
            className="flex w-64 shrink-0 snap-start flex-col gap-2 rounded-xl border border-dashed border-border/80 bg-card/60 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] text-muted-foreground">
                {signal.use === "monitoring"
                  ? t`Monitoring`
                  : signal.use === "prospecting"
                    ? t`Prospecting`
                    : t`Prospecting and monitoring`}
              </span>
              <ComingSoonBadge />
            </div>
            <h3 className="text-[14px] leading-snug font-medium">{i18n._(signal.name)}</h3>
            <p className="line-clamp-3 text-[12.5px] text-muted-foreground">
              {i18n._(signal.description)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
