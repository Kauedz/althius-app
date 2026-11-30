/**
 * BlurTitle, the word-by-word focus-in of BlurText in React Bits (https://reactbits.dev, github.com/DavidHDev/react-bits).
 * Copyright (c) 2026 David Haz. MIT + Commons Clause: used here as part of the Althius application; the component itself
 * is not sold, sublicensed or redistributed on its own. See THIRD_PARTY_NOTICES.md.
 * Changed for Althius: reduced to words on load over motion, with the real spaces kept, so the text reads as written.
 */
import { MotionConfig, motion } from "motion/react";
import { Fragment } from "react";

const EASE = [0.22, 1, 0.36, 1] as const;

/** A short title whose words come into focus one after another, again whenever the text changes. */
export function BlurTitle({ text, className }: { text: string; className?: string }) {
  const words = text.split(" ");
  return (
    <MotionConfig reducedMotion="user">
      <span key={text} className={className}>
        {words.map((word, index) => (
          <Fragment key={index}>
            {index > 0 ? " " : null}
            <motion.span
              className="inline-block"
              initial={{ opacity: 0, filter: "blur(8px)", y: -6 }}
              animate={{ opacity: 1, filter: "blur(0px)", y: 0 }}
              transition={{ duration: 0.5, ease: EASE, delay: index * 0.08 }}
            >
              {word}
            </motion.span>
          </Fragment>
        ))}
      </span>
    </MotionConfig>
  );
}
