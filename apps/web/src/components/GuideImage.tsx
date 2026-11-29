import { ONBOARDING_GUIDE_IMAGE_STEPS } from "@althius/contracts";
import { useLingui } from "@lingui/react/macro";
import { getActiveUiLocale } from "../lib/i18n";

/**
 * The picture of a screen that an onboarding step shows in the chat. Only a known step has one, and the file is the
 * app's own, in Portuguese or in English, so nothing a bot writes can point this at another address.
 */
export function GuideImage({ step }: { step: string }) {
  const { t } = useLingui();
  if (!ONBOARDING_GUIDE_IMAGE_STEPS.includes(step)) return null;
  const language = getActiveUiLocale() === "pt-BR" ? "pt-BR" : "en";
  return (
    <img
      src={`/onboarding/${step}.${language}.jpg`}
      alt={t`An example of this screen`}
      loading="lazy"
      decoding="async"
      data-testid="guide-image"
      className="h-auto max-w-[min(100%,34rem)] rounded-2xl border border-border/60 bg-card"
    />
  );
}
