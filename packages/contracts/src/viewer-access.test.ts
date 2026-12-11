import { describe, expect, it } from "vitest";
import { appContract, viewerMayCallRpc } from "./index.js";

function procedurePaths(node: object, prefix: readonly string[] = []): string[][] {
  if ("~orpc" in node) return [[...prefix]];
  return Object.entries(node).flatMap(([key, child]) =>
    child && typeof child === "object" ? procedurePaths(child, [...prefix, key]) : [],
  );
}

const procedures = procedurePaths(appContract);

describe("viewer gate", () => {
  it("refuses a procedure nobody reviewed for Leitor", () => {
    // A handler added tomorrow starts closed to Leitor, whatever its name.
    expect(viewerMayCallRpc(["reports", "frobnicate"])).toBe(false);
    expect(viewerMayCallRpc(["threads", "frobnicate"])).toBe(false);
    expect(viewerMayCallRpc(["account", "frobnicate"])).toBe(false);
  });

  it("refuses the workspace changes whose names did not look like writes", () => {
    for (const path of [
      "mcp.assignments.replace",
      "mcp.oauth.begin",
      "mcp.oauth.complete",
      "capabilities.pluginParts",
      "computer.boot",
      "computer.input",
      "computer.takeover",
      "computer.terminalUrl",
      "billing.purchaseCredits",
      "billing.selectFunding",
      "billing.portal",
      "agentSecrets.put",
      "vault.put",
      "vault.reveal",
      "botSecrets.put",
      "funnelTriggers.rewritePrompt",
      "bots.rotateWebhookSecret",
      "automations.rotateWebhookSecret",
      "connections.begin",
      "connections.complete",
      "models.beginOAuth",
      "senderAccounts.matrixStart",
      "trustedLinkSites.trust",
      "teamMap.broadcast",
      "tickets.comment",
      "marketing.ads.accounts.select",
      "availability.chooseForSpace",
      "skills.snapshot",
      "sequences.end",
      "sequences.answer",
      "funnelTriggers.killAutopilot",
      "marketing.engagement.forget",
      "descoberta.enqueueEnrichment",
      "crm.check",
      "accounts.update",
      "memory.save",
    ]) {
      expect(viewerMayCallRpc(path.split(".")), path).toBe(false);
    }
  });

  it("still lets a Leitor read, chat and manage their own settings", () => {
    for (const path of [
      "threads.send",
      "threads.answer",
      "threads.messages",
      "accounts.list",
      "sequences.list",
      "spaces.list",
      "spaces.members.list",
      "spaces.members.acceptInvitation",
      "aiConsent.allow",
      "lgpd.accept",
      "notifications.mute",
      "bootstrap",
      "me",
    ]) {
      expect(viewerMayCallRpc(path.split(".")), path).toBe(true);
    }
  });

  it("only opens procedures that exist in the contract", () => {
    const known = new Set(procedures.map((path) => path.join(".")));
    const allowed = procedures.filter((path) => viewerMayCallRpc(path));
    expect(allowed.length).toBeGreaterThan(0);
    for (const path of allowed) expect(known.has(path.join("."))).toBe(true);
    // Prefixes and partial paths never open a whole namespace.
    expect(viewerMayCallRpc([])).toBe(false);
    expect(viewerMayCallRpc(["threads"])).toBe(false);
  });
});
