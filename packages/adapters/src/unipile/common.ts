// Pieces the contract and the readers share. Nothing here calls Unipile.
import type { ZodType } from "zod";
import { z } from "zod";
import { UnipileUnreadableResponse } from "./errors.js";

/**
 * An id read loosely: non-blank text (trimmed) or a finite number, which becomes text; anything else is
 * `undefined`. An "unconfirmed" field never breaks a read, it just stops counting, and each response's `refine`
 * demands that at least one of the possible ids came.
 */
export const looseId = z
  .unknown()
  .transform((value): string | undefined => {
    if (typeof value === "string") return value.trim() || undefined;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return undefined;
  })
  // Zod 4 insists on a key that is absent unless it says so: an absent id is just an id that did not come.
  .optional();

export const nonBlank = z.string().trim().min(1);

const EMAIL_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const emailAddress = z.string().trim().regex(EMAIL_ADDRESS);

export const httpsUrl = z.string().url().startsWith("https://");

export const isoDateTime = z.string().datetime();

/** An attachment in the body of a send: the content in base64. */
export const outgoingAttachment = z.object({
  filename: nonBlank,
  content_type: nonBlank,
  content: nonBlank,
});

/** The LinkedIn invitation note is optional: blank, the `message` field is left out (never an empty text). */
export function invitationNote(message: string | undefined): { message?: string } {
  return message?.trim() ? { message } : {};
}

export const customHeaders = z.array(z.object({ name: nonBlank, value: z.string() }));

/** A DELETE answers with an object (or nothing that matters): only a non-object answer is unreadable. */
export const acknowledgement = z.object({}).passthrough();

/** The ids of a message send. Without any of them the response is unreadable. */
export const chatSentResponse = z
  .object({ chat_id: looseId, message_id: looseId, id: looseId })
  .refine(
    (value) =>
      value.chat_id !== undefined || value.message_id !== undefined || value.id !== undefined,
    { message: "no id" },
  )
  .transform((value) => ({
    chat_id: value.chat_id ?? null,
    message_id: value.message_id ?? null,
    id: value.id ?? null,
  }));

/** Items of a list: only objects count; the rest is dropped. */
export const recordList = z
  .array(z.unknown())
  .transform((items) =>
    items.filter(
      (item): item is Record<string, unknown> =>
        !!item && typeof item === "object" && !Array.isArray(item),
    ),
  );

/** A LinkedIn profile, loose: the network distance has several names and shapes (see readLinkedInProfile). */
export const profileDistanceFields = {
  network_distance: z.unknown().optional(),
  distance: z.unknown().optional(),
  connection_degree: z.unknown().optional(),
  relation: z.unknown().optional(),
  is_connection: z.unknown().optional(),
};

/** Reads with the schema or throws `UnipileUnreadableResponse` with the failed paths (never the values). */
export function readResponse<S extends ZodType>(schema: S, data: unknown): z.output<S> {
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  throw new UnipileUnreadableResponse(
    parsed.error.issues.map((issue) => issue.path.join(".") || "response"),
  );
}
