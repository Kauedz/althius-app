import { cn } from "@althius/ui-web";

/**
 * Quiet column header (OpenMausBot / square-ui list pattern): 12px Oswald caps, 0.18em tracking
 * (Manual v2.0, cap. 07), in the faint ink, so the rows carry the weight. Stays put on vertical
 * scroll; the first column also on horizontal scroll.
 */
export const HEAD =
  "sticky top-0 z-2 h-9 bg-background font-heading text-[12px] font-normal uppercase tracking-[0.18em] text-muted-foreground";
export const FIRST_HEAD = cn(HEAD, "left-0 z-3");

/**
 * The first column stays put on horizontal scroll, so it has a background of its own that hides what slides under it.
 * The row's highlight, which would be hidden by it, is drawn again behind the cell's content: the same one the rest of
 * the row gets when the pointer is over it, and the one a contact opened from its name gets for a moment.
 */
export const FIRST_CELL = cn(
  "sticky left-0 z-1 bg-background",
  "before:pointer-events-none before:absolute before:inset-0 before:-z-1 before:bg-foreground/[0.03] before:opacity-0 before:transition-opacity",
  "group-hover/row:before:opacity-100",
  "group-data-[found=true]/row:before:bg-accent group-data-[found=true]/row:before:opacity-100",
  "group-data-[state=selected]/row:before:bg-muted group-data-[state=selected]/row:before:opacity-100",
);

/** The actions column stays put on horizontal scroll, on the page background (no grey block). */
export const ACTIONS_HEAD = cn(HEAD, "right-0 z-3 bg-background");
export const ACTIONS_CELL = cn(
  "sticky right-0 z-1 bg-background text-right",
  "before:pointer-events-none before:absolute before:inset-0 before:-z-1 before:bg-foreground/[0.03] before:opacity-0 before:transition-opacity",
  "group-hover/row:before:opacity-100",
  "group-data-[found=true]/row:before:bg-accent group-data-[found=true]/row:before:opacity-100",
  "group-data-[state=selected]/row:before:bg-muted group-data-[state=selected]/row:before:opacity-100",
);
