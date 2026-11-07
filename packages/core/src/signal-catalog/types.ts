export interface SignalFamily {
  id: string;
  name: string;
  group: string;
}

/** What a signal is for: watching an account you have, finding companies you do not, or both. */
export type SignalUse = "acompanhar" | "descobrir" | "ambos";

export interface SignalType {
  id: string;
  familyId: string;
  name: string;
  description: string;
  nicheIds: string[];
  use: SignalUse;
}

export interface SignalNiche {
  id: string;
  name: string;
  suggestedRoles: string[];
}
