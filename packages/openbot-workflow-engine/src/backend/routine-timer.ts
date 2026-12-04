// Copiado do OpenBot: src/backend/routine-timer.ts (somente RoutineDueSource).
import { Effect } from "effect";

export interface RoutineDueSource {
  nextDueAt(): string | null;
  processDue(now: Date, active: () => boolean): Effect.Effect<void, { readonly cause: unknown }>;
}
