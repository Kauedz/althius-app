// Typed Unipile errors and what each one lets us conclude about a send:
//  - definite refusal (4xx except 408 and 429): Unipile refused, nothing went out;
//  - uncertain (5xx, 408, 429, network, unreadable response): the message may have gone out;
//  - missing configuration: Unipile was never called.
// An uncertain failure is never sent again on its own: a person decides.

export type UnipileFailureKind = "definite_refusal" | "uncertain" | "config_missing";

/** The kind of a non-2xx HTTP response. */
export function classifyHttpFailure(status: number): "definite_refusal" | "uncertain" {
  return status >= 400 && status < 500 && status !== 408 && status !== 429
    ? "definite_refusal"
    : "uncertain";
}

/** Unipile answered, but not with 2xx. */
export class UnipileRequestError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(`Unipile answered HTTP ${status}`);
    this.name = "UnipileRequestError";
  }

  get kind(): "definite_refusal" | "uncertain" {
    return classifyHttpFailure(this.status);
  }
}

/**
 * Unipile refused (non-2xx) and the body of the refusal said why, when it did. Every HTTP error of the single
 * client is of this class; `reason` is only set for a definite refusal (4xx).
 */
export class UnipileChatRequestError extends UnipileRequestError {
  constructor(
    status: number,
    retryAfterSeconds: number | null,
    readonly reason: string | null,
  ) {
    super(status, retryAfterSeconds);
    this.name = "UnipileChatRequestError";
  }
}

/**
 * Unipile answered 2xx but the answer does not match its schema (usually no id for what was sent): the message
 * probably went out, so the outcome is uncertain. `issues` names the paths that failed, never the values.
 */
export class UnipileUnreadableResponse extends Error {
  readonly kind = "uncertain" as const;

  constructor(readonly issues: string[] = []) {
    super(
      `Unipile answered 2xx with a response we cannot read${issues.length ? ` (${issues.join(", ")})` : ""}`,
    );
    this.name = "UnipileUnreadableResponse";
  }
}

/** Something the connection needs is missing or invalid. `fields` are field names, never values. */
export class UnipileConfigMissingError extends Error {
  readonly kind = "config_missing" as const;

  constructor(readonly fields: string[]) {
    super(`Unipile configuration is missing or invalid: ${fields.join(", ")}`);
    this.name = "UnipileConfigMissingError";
  }
}

/** The kind of any error from a call: network, timeout and anything unknown are uncertain. */
export function failureKind(error: unknown): UnipileFailureKind {
  const kind = (error as { kind?: unknown } | null)?.kind;
  return kind === "definite_refusal" || kind === "uncertain" || kind === "config_missing"
    ? kind
    : "uncertain";
}

/**
 * The reason of a Unipile refusal, as a code the person responsible can read. The text of the response decides
 * (lowercased); the status only helps. Without a hint it becomes `http_<status>`.
 * unconfirmed: the shape of Unipile v2 errors; the hints below are words the search found.
 */
export function classifyProviderError(status: number, bodyText: string): string {
  const text = bodyText.toLowerCase();
  if (/credit/.test(text) || status === 402) return "insufficient_credits";
  if (
    /(already|pending).*(invit|connect|relation)|(invit|connect|relation).*(already|pending)|already_?invited/.test(
      text,
    )
  ) {
    return "invite_already_pending";
  }
  if (/(too.?long|max.*(length|char)|exceed|character.?limit|note.*limit)/.test(text)) {
    return "invite_note_too_long";
  }
  if (/(subscription|premium|sales.?navigator|recruiter|upgrade|not.?entitled|plan)/.test(text)) {
    return "subscription_required";
  }
  if (
    /(not.?connected|not.?a.?connection|no.?relation|cannot.?message|first.?degree|not.?allowed.*messag|messag.*not.?allowed)/.test(
      text,
    )
  ) {
    return "not_connected";
  }
  if (
    /(invalid|unknown|not.?found).*(user|recipient|profile|number|phone)|(user|recipient|profile|number|phone).*(invalid|not.?found|not exist)/.test(
      text,
    )
  ) {
    return "recipient_not_found";
  }
  if (/(limit|quota|restrict)/.test(text)) return "provider_limit_reached";
  return `http_${status}`;
}
