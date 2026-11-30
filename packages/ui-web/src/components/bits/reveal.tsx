/**
 * Reveal, adapted from AnimatedContent in React Bits (https://reactbits.dev, github.com/DavidHDev/react-bits).
 * Copyright (c) 2026 David Haz. MIT + Commons Clause: used here as part of the Althius application; the component itself
 * is not sold, sublicensed or redistributed on its own. See THIRD_PARTY_NOTICES.md.
 * Changed for Althius: ported from GSAP to motion (already in the app), with a group that staggers its items.
 */
import type { Variants } from "motion/react";
import { MotionConfig, motion } from "motion/react";
import type { ReactNode } from "react";

const EASE = [0.22, 1, 0.36, 1] as const;

/** Where the browser cannot tell what is on screen (tests, old browsers), everything shows at once. */
function inViewProps(amount: number) {
  return typeof IntersectionObserver === "undefined"
    ? ({ initial: false, animate: "shown" } as const)
    : ({ initial: "hidden", whileInView: "shown", viewport: { once: true, amount } } as const);
}

function itemVariants(distance: number, blur: number): Variants {
  return {
    hidden: { opacity: 0, y: distance, filter: `blur(${blur}px)` },
    shown: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: 0.55, ease: EASE } },
  };
}

/** One block that rises and comes into focus the first time it scrolls into view. */
export function Reveal({
  children,
  className,
  delay = 0,
  distance = 14,
  blur = 6,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  distance?: number;
  blur?: number;
}) {
  const variants: Variants = {
    hidden: { opacity: 0, y: distance, filter: `blur(${blur}px)` },
    shown: {
      opacity: 1,
      y: 0,
      filter: "blur(0px)",
      transition: { duration: 0.55, ease: EASE, delay },
    },
  };
  return (
    <MotionConfig reducedMotion="user">
      <motion.div className={className} {...inViewProps(0.15)} variants={variants}>
        {children}
      </motion.div>
    </MotionConfig>
  );
}

/** A list whose items come in one after another when it scrolls into view. Its children are `RevealItem`s. */
export function RevealGroup({
  children,
  className,
  stagger = 0.06,
  as = "ul",
}: {
  children: ReactNode;
  className?: string;
  stagger?: number;
  as?: "ul" | "ol" | "div";
}) {
  const Component = as === "ul" ? motion.ul : as === "ol" ? motion.ol : motion.div;
  return (
    <MotionConfig reducedMotion="user">
      <Component
        className={className}
        {...inViewProps(0.05)}
        variants={{ hidden: {}, shown: { transition: { staggerChildren: stagger } } }}
      >
        {children}
      </Component>
    </MotionConfig>
  );
}

/** One item of a `RevealGroup`. */
export function RevealItem({
  children,
  className,
  as = "li",
  distance = 14,
  blur = 6,
}: {
  children: ReactNode;
  className?: string;
  as?: "li" | "div";
  distance?: number;
  blur?: number;
}) {
  const Component = as === "li" ? motion.li : motion.div;
  return (
    <Component className={className} variants={itemVariants(distance, blur)}>
      {children}
    </Component>
  );
}

/**
 * Something that has just arrived (a new chat message): it rises and fades in once when it mounts with `play`, and
 * simply shows otherwise, so what was already there when the screen opened stays put. No blur: a filter left on a
 * message would trap the fixed-position menus inside it.
 */
export function Arrive({
  play,
  children,
  className,
}: {
  play: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        className={className}
        initial={play ? { opacity: 0, y: 10 } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.38, ease: EASE }}
      >
        {children}
      </motion.div>
    </MotionConfig>
  );
}
