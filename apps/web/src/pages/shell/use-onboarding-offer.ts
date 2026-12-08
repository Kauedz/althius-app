import { useEffect } from "react";
import { getActiveUiLocale } from "../../lib/i18n";
import { rpc } from "../../lib/rpc";

const ASKED_KEY = "althius:onboarding-offer-asked";

/**
 * A person who already uses the app is offered the guided onboarding once, as a card in their Orbe's chat. The server
 * decides whether there is anything to offer; here it is asked at most once a session, and only when the person
 * already has a bot, since a new account is taken through the onboarding page instead.
 */
export function useOnboardingOffer(ready: boolean, primaryBotId?: string): void {
  useEffect(() => {
    if (!ready) return;
    try {
      if (sessionStorage.getItem(ASKED_KEY)) return;
      sessionStorage.setItem(ASKED_KEY, "1");
    } catch {
      // Without session storage it is asked on each load, which the server answers the same way.
    }
    void rpc.onboarding
      .begin({ locale: getActiveUiLocale() === "pt-BR" ? "pt-BR" : "en" })
      .catch(() => undefined);
    // The first bot is made by the server during onboarding, not through the
    // create-bot dialog, so nothing ever starts its focus prompt. Offer the
    // focus card once; the server stays silent when the thread already asks
    // or the person already engaged.
    if (primaryBotId) {
      void rpc.onboarding.promptFocus({ botId: primaryBotId }).catch(() => undefined);
    }
  }, [ready, primaryBotId]);
}
