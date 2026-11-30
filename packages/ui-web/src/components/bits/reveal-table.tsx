/**
 * Table rows that come in one after another, the Reveal stagger (adapted from AnimatedContent in React Bits,
 * github.com/DavidHDev/react-bits; MIT + Commons Clause, see THIRD_PARTY_NOTICES.md) applied to the shared table.
 */

import { TableRow } from "@althius/ui-web/components/ui/table";
import { MotionConfig, motion } from "motion/react";
import type { ComponentProps } from "react";

const EASE = [0.22, 1, 0.36, 1] as const;
/** Only the first rows take part: a long list shows the rest at once instead of making them wait their turn. */
const STAGGERED_ROWS = 20;

const MotionRow = motion.create(TableRow);

/**
 * A row that rises in when it mounts, a little after the one above it (its `index`). It plays on mount, not on
 * scroll: a table sits on screen when its page opens.
 */
export function RevealTableRow({
  index,
  ...props
}: Omit<
  ComponentProps<typeof TableRow>,
  "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd"
> & {
  index: number;
}) {
  // One component either way, so a row that moves past the cut on a re-sort keeps its state.
  return (
    <MotionConfig reducedMotion="user">
      <MotionRow
        {...props}
        initial={index < STAGGERED_ROWS ? { opacity: 0, y: 8 } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: EASE, delay: index * 0.03 }}
      />
    </MotionConfig>
  );
}
