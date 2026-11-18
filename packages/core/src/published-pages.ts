export const MAX_PUBLISHED_FILES = 200;
export const MAX_PUBLISHED_TOTAL_BYTES = 5 * 1024 * 1024;
export const LIVE_MIN_MS = 60_000;
export const PUBLISHED_PAGE_ARTIFACT_MIME_TYPE = "application/vnd.althius.published-page+json";
export const PUBLISHED_PAGE_CSP = "sandbox allow-scripts";

export function publishedPagePublicUrl(input: {
  slug: string;
  apiUrl: string;
  publishedAppsOrigin?: string;
}): string {
  const base = (input.publishedAppsOrigin?.trim() || input.apiUrl).replace(/\/+$/, "");
  return `${base}/api/p/${encodeURIComponent(input.slug)}`;
}

/**
 * E8: Hosting published bot HTML on the same origin as the app is safe only while sandbox CSP
 * strips `allow-same-origin`. Refuse startup if same-origin hosting is ever configured without it.
 */
export function assertSafePublishedAppsOrigin(input: {
  publishedAppsOrigin?: string;
  webOrigin: string;
  sandboxCspActive: boolean;
}): void {
  const configured = input.publishedAppsOrigin?.trim();
  if (!configured) return;
  let parsed: URL;
  try {
    parsed = new URL(configured);
  } catch {
    throw new Error("PUBLISHED_APPS_ORIGIN must be a valid http or https URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("PUBLISHED_APPS_ORIGIN must use http or https");
  }
  const appOrigin = new URL(input.webOrigin).origin;
  if (parsed.origin === appOrigin && !input.sandboxCspActive) {
    throw new Error(
      "PUBLISHED_APPS_ORIGIN cannot share the same origin as WEB_ORIGIN unless sandbox CSP is active",
    );
  }
}
