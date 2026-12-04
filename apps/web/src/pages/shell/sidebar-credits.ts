// OpenBot SidebarStorageCard levels, applied to platform credits (see sidebar-credits-card.tsx).
import type { PlatformCreditsSummary } from "@althius/contracts";

export type SidebarCreditsLevel = "low" | "full";

/** Low once a tenth or less of the month's credits is left; full when none are left (OpenBot storage levels). */
export function creditsAlertLevel(
  credits: PlatformCreditsSummary | null | undefined,
): SidebarCreditsLevel | null {
  if (!credits || credits.monthlyAllowance <= 0) return null;
  if (credits.total <= 0) return "full";
  return credits.total <= credits.monthlyAllowance * 0.1 ? "low" : null;
}

const DISMISS_KEY = "althius.sidebar.creditsAlertDismissed";

/** A dismissed low alert stays hidden until the credits renew; an empty balance always shows. */
export function creditsAlertDismissed(credits: PlatformCreditsSummary, storage?: Storage): boolean {
  try {
    return (storage ?? window.localStorage).getItem(DISMISS_KEY) === credits.resetsAt;
  } catch {
    return false;
  }
}

export function dismissCreditsAlert(credits: PlatformCreditsSummary): void {
  try {
    window.localStorage.setItem(DISMISS_KEY, credits.resetsAt);
  } catch {
    // Private mode: the alert just comes back next time.
  }
}

export function usedRatio(credits: PlatformCreditsSummary): number {
  const total = credits.monthlyAllowance + credits.topup;
  return total > 0 ? Math.min(1, Math.max(0, (total - credits.total) / total)) : 1;
}
