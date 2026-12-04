import type { CreditCodeOutcome } from "@althius/contracts";
import { CREDIT_CODE_OUTCOMES } from "@althius/contracts";

/** The reason the server gave for refusing a code, when it is one it names. */
export function redeemRefusal(error: unknown): Exclude<CreditCodeOutcome, "redeemed"> | null {
  const message = error instanceof Error ? error.message : "";
  const outcome = CREDIT_CODE_OUTCOMES.find((known) => known === message);
  return outcome && outcome !== "redeemed" ? outcome : null;
}
