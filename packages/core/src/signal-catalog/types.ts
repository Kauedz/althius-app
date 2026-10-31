export interface SignalFamily {
  id: string;
  name: string;
  group: string;
}

export interface SignalType {
  id: string;
  familyId: string;
  name: string;
  description: string;
  nicheIds: string[];
}

export interface SignalNiche {
  id: string;
  name: string;
  suggestedRoles: string[];
}
