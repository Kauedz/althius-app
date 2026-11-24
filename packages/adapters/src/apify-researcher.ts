import { type ActorPeopleLookup, PEOPLE_ACTORS, type PeopleActor } from "./apify-actors.js";
import type { EnrichedMember } from "./enrichment.js";

/** Cost and actor plan produced before any Apify actor is executed (G28 #4). */
export interface ApifyResearchPlan {
  actorId: string;
  needs: PeopleActor["needs"];
  input: Record<string, unknown>;
  estimatedResults: number;
  costPerRunUsd: number;
  costPerResultUsd: number;
  estimatedCostUsd: number;
  timeoutSeconds: number;
}

export type ApifyResearchResult =
  | {
      executed: false;
      requiresApproval: true;
      plan: ApifyResearchPlan;
      message: string;
    }
  | {
      executed: true;
      requiresApproval: false;
      plan: ApifyResearchPlan;
      members: EnrichedMember[];
    };

/**
 * Selects the best matching Apify Store actor for a committee scraping request and computes its estimated cost before
 * any execution happens. Never invokes Apify itself.
 */
export function planApifyActorResearch(
  lookup: ActorPeopleLookup,
  actors: readonly PeopleActor[] = PEOPLE_ACTORS,
): ApifyResearchPlan | null {
  const targetResults = Math.max(1, Math.min(100, Math.round(lookup.limit || 10)));
  for (const actor of actors) {
    const input = actor.input(lookup);
    if (!input) continue;
    const estimatedResults = Math.max(targetResults, 10);
    const estimatedCostUsd = Number(
      (actor.costPerRunUsd + estimatedResults * actor.costPerResultUsd).toFixed(4),
    );
    return {
      actorId: actor.id,
      needs: actor.needs,
      input,
      estimatedResults,
      costPerRunUsd: actor.costPerRunUsd,
      costPerResultUsd: actor.costPerResultUsd,
      estimatedCostUsd,
      timeoutSeconds: actor.timeoutSeconds,
    };
  }
  return null;
}

/**
 * Mandatory pre-execution disclosure message for Apify (and paid connectors): always names the exact actor found and
 * the estimated cost in USD, asking for explicit user approval before spending anything.
 */
export function formatApifyCostApprovalMessage(plan: ApifyResearchPlan): string {
  const formattedCost = `US$ ${plan.estimatedCostUsd.toFixed(4)}`;
  return [
    `Encontrei o ator do Apify Store \`${plan.actorId}\` para esta pesquisa.`,
    `Custo estimado na sua conta Apify: ${formattedCost} (base US$ ${plan.costPerRunUsd.toFixed(4)} + ~${plan.estimatedResults} resultados × US$ ${plan.costPerResultUsd.toFixed(4)}).`,
    "Deseja aprovar a execução deste ator com esse custo estimado?",
  ].join(" ");
}

/**
 * Enforces explicit approval before running any Apify actor as a "bot pesquisador" (G28 #4).
 * Without `approved: true`, never executes the actor and returns the cost/actor disclosure message instead.
 */
export async function runApifyResearchWithApproval(input: {
  lookup: ActorPeopleLookup;
  approved: boolean;
  actors?: readonly PeopleActor[];
  execute: (plan: ApifyResearchPlan) => Promise<EnrichedMember[]>;
}): Promise<ApifyResearchResult | { executed: false; requiresApproval: false; error: string }> {
  const plan = planApifyActorResearch(input.lookup, input.actors);
  if (!plan) {
    return {
      executed: false,
      requiresApproval: false,
      error:
        "No Apify Store actor matches the provided company inputs (domain, LinkedIn, or name).",
    };
  }
  if (!input.approved) {
    return {
      executed: false,
      requiresApproval: true,
      plan,
      message: formatApifyCostApprovalMessage(plan),
    };
  }
  const members = await input.execute(plan);
  return {
    executed: true,
    requiresApproval: false,
    plan,
    members,
  };
}
