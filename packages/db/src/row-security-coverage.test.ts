import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ROW_SECURITY_MODELS } from "./row-security.js";

/**
 * Space-owned models that still have no row-level security policy. This list may only shrink:
 * a new model with a `spaceId` fails the test below until it is protected.
 */
const NOT_YET_PROTECTED = new Set([
  "AiDataConsent",
  "ActionAutoReviewPreference",
  "SpaceKey",
  "SpaceMember",
  "Invitation",
  "SpaceModelPreference",
  "SpaceVoicePreference",
  "BotSection",
  "BotDeletion",
  "ChatGroup",
  "CloudAgent",
  "ExternalEffect",
  "CapabilityInstall",
  "AgentHome",
  "BrowserProfile",
  "NotificationPreference",
  "SpaceMemoryConfig",
  "MessagingLinkCode",
  "ModelCreditEntry",
  "PlatformCreditEntry",
  "SpendConfirmation",
]);

function modelsWithSpaceId(schema: string): string[] {
  return [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)]
    .filter(([, , body]) => /^\s+spaceId\s/m.test(body ?? ""))
    .map(([, name]) => name ?? "");
}

describe("row-level security coverage", () => {
  const schema = readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
  const owned = modelsWithSpaceId(schema);

  it("protects every model that belongs to a Space", () => {
    expect(owned.length).toBeGreaterThan(0);
    const unprotected = owned.filter((name) => !ROW_SECURITY_MODELS.has(name)).sort();
    expect(unprotected).toEqual([...NOT_YET_PROTECTED].sort());
  });

  it("names only models that exist and are still unprotected", () => {
    for (const name of NOT_YET_PROTECTED) {
      expect(owned, name).toContain(name);
      expect(ROW_SECURITY_MODELS.has(name), name).toBe(false);
    }
  });
});
