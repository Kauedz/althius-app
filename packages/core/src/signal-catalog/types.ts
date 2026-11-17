import type { SignalSourceId } from "./collectors.js";

export interface SignalFamily {
  id: string;
  name: string;
  group: string;
}

/** What a signal is for: watching an account you have, finding companies you do not, or both. */
export type SignalUse = "acompanhar" | "descobrir" | "ambos";

/**
 * One way to narrow a signal: the words that make a search about it and, when it reads fewer than all of its signal's
 * sources, which ones. "News" is every news; its kind says funding, a merger or an incident.
 */
export interface SignalKind {
  id: string;
  name: string;
  /** Words added to the search for this kind. */
  topic?: string;
  /** The sources this kind reads, when not every source of its signal. */
  sources?: SignalSourceId[];
}

export interface SignalType {
  id: string;
  familyId: string;
  name: string;
  description: string;
  nicheIds: string[];
  use: SignalUse;
  /** What the person can narrow it to; none means the signal is only one thing. */
  kinds: SignalKind[];
}

export interface SignalNiche {
  id: string;
  name: string;
  suggestedRoles: string[];
  /** 2-digit IBGE CNAE divisions that natively operate in this niche (empty = applies across sectors). */
  cnaeDivisions?: readonly string[];
  /** Functional departments present across most B2B companies regardless of CNAE. */
  transversal?: boolean;
}
