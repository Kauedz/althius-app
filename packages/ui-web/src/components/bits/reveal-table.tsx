/**
 * Table rows that come in one after another, the Reveal stagger (adapted from AnimatedContent in React Bits,
 * github.com/DavidHDev/react-bits; MIT + Commons Clause, see THIRD_PARTY_NOTICES.md) applied to the shared table.
 */

import { TableBody, TableRow } from "@althius/ui-web/components/ui/table";
import { MotionConfig, motion } from "motion/react";
import type { ComponentProps } from "react";

const EASE = [0.22, 1, 0.36, 1] as const;

const MotionBody = motion.create(TableBody);
const MotionRow = motion.create(TableRow);

/**
 * A table body whose `RevealTableRow`s rise in one after another when it mounts; a row added later rises on its own.
 * It plays on mount, not on scroll: a table sits on screen when its page opens, and a tbody is not observed reliably.
 */
export function RevealTableBody({
  stagger = 0.035,
  ...props
}: Omit<
  ComponentProps<typeof TableBody>,
  "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd"
> & {
  stagger?: number;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <MotionBody
        {...props}
        initial="hidden"
        animate="shown"
        variants={{ hidden: {}, shown: { transition: { staggerChildren: stagger } } }}
      />
    </MotionConfig>
  );
}

/** One row of a `RevealTableBody`. */
export function RevealTableRow(
  props: Omit<
    ComponentProps<typeof TableRow>,
    "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd"
  >,
) {
  return (
    <MotionRow
      {...props}
      variants={{
        hidden: { opacity: 0, y: 8 },
        shown: { opacity: 1, y: 0, transition: { duration: 0.4, ease: EASE } },
      }}
    />
  );
}
