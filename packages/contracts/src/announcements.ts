import { z } from "zod";

// Reject ASCII control characters and Unicode bidi override controls without control-char regexes.
function hasDisallowedTextChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code <= 0x1f ||
      code === 0x7f ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      return true;
    }
  }
  return false;
}
const SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/i;

function safePlainText(min: number, max: number) {
  return z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !hasDisallowedTextChar(value), {
      message: "Control or directional characters are not allowed",
    });
}

const safeHttpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) => {
      if (hasDisallowedTextChar(value)) return false;
      try {
        const url = new URL(value);
        return url.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Link must be an https URL" },
  );

export const AnnouncementIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((value) => SLUG_PATTERN.test(value), {
    message: "Announcement id must use 1-40 letters, digits, hyphens, or underscores",
  });

export const AnnouncementSchema = z.object({
  id: AnnouncementIdSchema,
  label: safePlainText(0, 16),
  title: safePlainText(1, 60),
  body: safePlainText(1, 240),
  ctaLabel: safePlainText(1, 24).nullable().optional(),
  ctaUrl: safeHttpsUrl.nullable().optional(),
  published: z.boolean(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  dismissed: z.boolean().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type AnnouncementDto = z.infer<typeof AnnouncementSchema>;

export const AnnouncementUpsertInputSchema = z
  .object({
    id: AnnouncementIdSchema,
    label: safePlainText(0, 16).default(""),
    title: safePlainText(1, 60),
    body: safePlainText(1, 240),
    ctaLabel: safePlainText(1, 24).nullable().optional(),
    ctaUrl: safeHttpsUrl.nullable().optional(),
    published: z.boolean().default(false),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
  })
  .refine(
    (value) => {
      if (!value.startsAt || !value.endsAt) return true;
      return new Date(value.startsAt).getTime() <= new Date(value.endsAt).getTime();
    },
    { message: "startsAt must be before endsAt" },
  );
export type AnnouncementUpsertInput = z.infer<typeof AnnouncementUpsertInputSchema>;
