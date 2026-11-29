import { z } from "zod";

/** Who a guided onboarding is for: the workspace owner builds the company profile; a member connects their own tools. */
export const OnboardingTrackSchema = z.enum(["owner", "member"]);
export type OnboardingTrack = z.infer<typeof OnboardingTrackSchema>;

/** The steps of each track, in order. The Orbe leads them in chat, one at a time. */
export const ONBOARDING_STEPS = {
  owner: [
    "welcome",
    "site",
    "icp",
    "discovery",
    "accounts",
    "enrich",
    "senders",
    "sequence",
    "learn",
    "crm",
    "bots",
  ],
  member: ["welcome", "connect"],
} as const satisfies Record<OnboardingTrack, readonly string[]>;

export type OnboardingStepId = (typeof ONBOARDING_STEPS)[OnboardingTrack][number];

export const OnboardingStatusSchema = z.enum([
  /** An existing workspace was offered the tour and has not answered. */
  "invited",
  "active",
  "done",
  "skipped",
]);
export type OnboardingStatus = z.infer<typeof OnboardingStatusSchema>;

export const OnboardingStateSchema = z.object({
  /** Whether there is a guided onboarding for this person at all. Null before it has been offered. */
  status: OnboardingStatusSchema.nullable(),
  track: OnboardingTrackSchema,
  current: z.string().nullable(),
  steps: z.record(z.string(), z.enum(["done", "skipped"])),
  /** The person's own Orbe, where the onboarding happens. */
  botId: z.string(),
});
export type OnboardingState = z.infer<typeof OnboardingStateSchema>;

/** The answers an onboarding card can give, as the option ids a choice block carries. */
export const ONBOARDING_OPTION_PREFIX = "step:";

export function onboardingOptionId(
  action: "next" | "skip" | "skipall" | "start" | "later",
  step?: string,
): string {
  return step
    ? `${ONBOARDING_OPTION_PREFIX}${action}:${step}`
    : `${ONBOARDING_OPTION_PREFIX}${action}`;
}

export function parseOnboardingOptionId(
  optionId: string,
): { action: "next" | "skip" | "skipall" | "start" | "later"; step?: string } | null {
  if (!optionId.startsWith(ONBOARDING_OPTION_PREFIX)) return null;
  const [action, step] = optionId.slice(ONBOARDING_OPTION_PREFIX.length).split(":");
  if (
    action === "next" ||
    action === "skip" ||
    action === "skipall" ||
    action === "start" ||
    action === "later"
  ) {
    return step ? { action, step } : { action };
  }
  return null;
}

/** The step after this one in the track, or null at the end. */
export function nextOnboardingStep(track: OnboardingTrack, step: string | null): string | null {
  const steps: readonly string[] = ONBOARDING_STEPS[track];
  if (step === null) return steps[0] ?? null;
  const index = steps.indexOf(step);
  return index >= 0 ? (steps[index + 1] ?? null) : null;
}

/** The steps the Orbe leads in conversation after the company profile is done; the earlier ones are cards. */
export const LED_ONBOARDING_STEPS: readonly string[] = ONBOARDING_STEPS.owner.slice(3);

/** The steps that come with a picture of the screen they are about. */
export const ONBOARDING_GUIDE_IMAGE_STEPS: readonly string[] = [
  "discovery",
  "accounts",
  "enrich",
  "senders",
  "sequence",
  "learn",
  "crm",
  "bots",
];

/** The free companies a new workspace gets in the discovery step. */
export const ONBOARDING_FREE_COMPANIES = 10;
