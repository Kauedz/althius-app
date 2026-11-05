import {
  encodeKnowledgeProposal,
  knowledgeProposalPath,
  SPACE_KNOWLEDGE_DOCUMENTS,
} from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { memoryTools } from "./run-tools-memory.js";

function finishCall() {
  return {
    finish: vi.fn(async (value: unknown) => value),
  };
}

describe("propose_knowledge_update", () => {
  it("stores a pending proposal under proposals/", async () => {
    const def = SPACE_KNOWLEDGE_DOCUMENTS[0]!;
    const commit = vi.fn(async () => ({
      path: knowledgeProposalPath(def),
      revision: 1,
      content: "x",
      id: "doc-1",
    }));
    const read = vi.fn(async () => ({ documents: [] }));
    const call = finishCall();
    const result = await memoryTools.propose_knowledge_update!(
      {
        deps: { memory: { read, commit } },
        runId: "run-1",
        thread: { id: "thread-1" },
        context: {},
      } as never,
      {
        ...call,
        args: {
          document: "icp",
          content: "# ICP\n\n- Mid-market SaaS\n",
          reason: "Heard this segment convert better",
        },
      } as never,
    );
    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: "user",
        path: knowledgeProposalPath(def),
        content: encodeKnowledgeProposal({
          reason: "Heard this segment convert better",
          content: "# ICP\n\n- Mid-market SaaS\n",
        }),
      }),
      expect.anything(),
    );
    expect(result).toEqual(
      expect.objectContaining({ ok: true, document: "icp", path: knowledgeProposalPath(def) }),
    );
  });

  it("rejects unknown documents", async () => {
    const call = finishCall();
    const result = await memoryTools.propose_knowledge_update!(
      { deps: { memory: {} }, runId: "run-1", thread: { id: "t" }, context: {} } as never,
      { ...call, args: { document: "pricing", content: "x", reason: "y" } } as never,
    );
    expect(result).toEqual(
      expect.objectContaining({ error: expect.stringContaining("document must be one of") }),
    );
  });
});
