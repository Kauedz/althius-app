/**
 * Detects internal or synthetic command texts that originate from UI buttons or internal
 * app orchestrations and should not be displayed as raw user chat bubbles.
 */
export function isInternalCommandText(text: string): boolean {
  if (!text || typeof text !== "string") return false;
  const trimmed = text.trim();
  if (!trimmed) return false;

  // 1. Starts with `call <tool_with_underscore>`
  if (/^call\s+[a-z0-9]+_[a-z0-9_]+/i.test(trimmed)) {
    return true;
  }

  // 2. Starts with known synthetic app phrases
  if (
    /^(?:Use estes apps conectados|Use these connected apps|Run the company search)/i.test(trimmed)
  ) {
    return true;
  }

  // 3. Exact or leading tool id for known internal commands
  if (
    /^(?:committee_find|signal_add|discovery_round_run|contact_add|sequence_propose|account_mark_in_crm)(?:\s|$|:)/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  // 4. Contains a tool id with underscore followed by using/usando accountId
  if (
    /\b[a-z0-9]+_[a-z0-9_]+\b.*?\b(?:usando(?:\s+o|\s+esse|\s+este)?\s+accountId|using(?:\s+that|\s+the|\s+this)?\s+account\s*id)\b/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  return false;
}
