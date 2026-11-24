import { describe, expect, it, vi } from "vitest";
import {
  formatApifyCostApprovalMessage,
  planApifyActorResearch,
  runApifyResearchWithApproval,
} from "./apify-researcher.js";

describe("Apify researcher pre-execution cost & actor approval (G28 #4)", () => {
  it("finds a matching Apify Store actor and emits a cost/approval message before running", async () => {
    const execute = vi.fn(async () => [{ fullName: "Rita Souza", title: "Diretora" }]);
    const lookup = {
      company: "Acme Cargas",
      domain: "acme.com.br",
      roles: ["Compras"],
      limit: 5,
    };

    const plan = planApifyActorResearch(lookup);
    expect(plan).not.toBeNull();
    expect(plan?.actorId).toBeTruthy();
    expect(plan?.estimatedCostUsd).toBeGreaterThan(0);

    const preview = formatApifyCostApprovalMessage(plan!);
    expect(preview).toContain(plan!.actorId);
    expect(preview).toContain(`US$ ${plan!.estimatedCostUsd.toFixed(4)}`);
    expect(preview.toLowerCase()).toContain("aprovar");

    // Must NEVER execute without explicit approval
    const blocked = await runApifyResearchWithApproval({
      lookup,
      approved: false,
      execute,
    });
    expect(blocked.executed).toBe(false);
    expect(blocked.requiresApproval).toBe(true);
    if (!blocked.executed && blocked.requiresApproval) {
      expect(blocked.message).toContain(plan!.actorId);
      expect(blocked.message).toContain("US$");
    }
    expect(execute).not.toHaveBeenCalled();

    // Executes only after explicit approval
    const ran = await runApifyResearchWithApproval({
      lookup,
      approved: true,
      execute,
    });
    expect(ran.executed).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
    if (ran.executed) {
      expect(ran.members).toEqual([{ fullName: "Rita Souza", title: "Diretora" }]);
    }
  });
});
