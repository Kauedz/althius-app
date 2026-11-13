import type { DragEvent } from "react";

const SHADOW_ROOM = 16;

/**
 * Makes the picture that follows the cursor from the card alone. The browser's own picture of a dragged element can
 * take in more of the page than the element, so the card is copied into a clean frame off screen and that copy is
 * handed over. The frame leaves room for the shadow, and the copy keeps the card's own look.
 */
export function setCardDragImage(event: DragEvent, card: HTMLElement) {
  const transfer = event.dataTransfer;
  if (typeof transfer.setDragImage !== "function") return;
  const box = card.getBoundingClientRect();

  const frame = document.createElement("div");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = `position:fixed;top:-10000px;left:-10000px;pointer-events:none;padding:${SHADOW_ROOM}px;width:${box.width + SHADOW_ROOM * 2}px;box-sizing:border-box;`;

  const copy = card.cloneNode(true) as HTMLElement;
  copy.removeAttribute("draggable");
  copy.removeAttribute("aria-label");
  copy.classList.add("shadow-lg", "motion-safe:rotate-2");
  copy.style.width = `${box.width}px`;
  copy.style.boxSizing = "border-box";
  frame.append(copy);
  document.body.append(frame);

  transfer.setDragImage(
    frame,
    event.clientX - box.left + SHADOW_ROOM,
    event.clientY - box.top + SHADOW_ROOM,
  );
  // The browser has taken its picture by the next turn.
  setTimeout(() => frame.remove(), 0);
}
