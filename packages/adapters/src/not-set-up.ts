/**
 * What a tool hands back when the service behind it is not connected. The model is told to say so plainly and offer what
 * it can still do, so a missing service never reads as an empty result and never leaks a supplier's name.
 */
export const NOT_SET_UP = {
  stop: true,
  reason: "not_configured",
  guidance:
    "Tell the person in plain words that this is not connected yet and that they can connect it in Settings. Offer what you can still do now, such as researching on the web. Never present this as zero results, do not retry it, and do not name any supplier.",
} as const;
