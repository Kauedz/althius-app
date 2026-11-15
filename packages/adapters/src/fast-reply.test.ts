import type { MessageBlock } from "@althius/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  role: vi.fn(),
  credential: vi.fn(),
}));
vi.mock("@althius/db", () => ({ appliedModelRole: mocks.role }));
vi.mock("./model-selection.js", () => ({ findConnectedModelCredential: mocks.credential }));

import { fastReplyChoice } from "./fast-reply.js";

const deps = { prisma: {} as never, secretStore: { load: vi.fn() } };
const run = { userId: "u", spaceId: "s", trigger: "user", modelPinned: false };
const noModel = { modelProvider: null, modelId: null, thinkingLevel: null };
const quick: MessageBlock[] = [{ kind: "text", text: "O que é um ICP?" }];
const fast = { provider: "groq", modelId: "small-fast", thinkingLevel: "low" };

function choose(overrides: Partial<Parameters<typeof fastReplyChoice>[1]> = {}) {
  return fastReplyChoice(deps, {
    run,
    current: noModel,
    blocks: quick,
    guest: false,
    ...overrides,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.role.mockResolvedValue({ primary: fast, backups: [] });
  mocks.credential.mockResolvedValue({ id: "c1" });
});

describe("fastReplyChoice", () => {
  it("answers a quick message from the person with the fast model they chose", async () => {
    await expect(choose()).resolves.toEqual({
      modelProvider: "groq",
      modelId: "small-fast",
      thinkingLevel: "low",
    });
  });

  it("keeps the usual model when no fast model was chosen", async () => {
    mocks.role.mockResolvedValue({ primary: null, backups: [] });
    await expect(choose()).resolves.toBeNull();
  });

  it("keeps the usual model when the fast model is not connected, so a reply is never lost", async () => {
    mocks.credential.mockResolvedValue(null);
    await expect(choose()).resolves.toBeNull();
    mocks.credential.mockRejectedValue(new Error("no key"));
    await expect(choose()).resolves.toBeNull();
  });

  it("leaves everything that is not a quick message from the person to the usual model", async () => {
    await expect(
      choose({ blocks: [{ kind: "text", text: "Envie um e-mail à Ana" }] }),
    ).resolves.toBeNull();
    await expect(choose({ run: { ...run, trigger: "routine" } })).resolves.toBeNull();
    await expect(choose({ run: { ...run, modelPinned: true } })).resolves.toBeNull();
    await expect(choose({ guest: true })).resolves.toBeNull();
    await expect(
      choose({ current: { modelProvider: "openai", modelId: "big", thinkingLevel: null } }),
    ).resolves.toBeNull();
    expect(mocks.role).not.toHaveBeenCalled();
  });
});
