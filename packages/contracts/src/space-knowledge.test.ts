import { describe, expect, it } from "vitest";
import {
  decodeKnowledgeProposal,
  encodeKnowledgeProposal,
  findKnowledgeProposalDef,
  findSpaceKnowledgeDef,
  getSpaceKnowledgeSeed,
  isKnowledgeProposalPath,
  isSpaceKnowledgePath,
  knowledgeProposalPath,
  SPACE_KNOWLEDGE_DOCUMENTS,
} from "./space-knowledge.js";

describe("space knowledge catalog", () => {
  it("covers the six vault documents", () => {
    expect(SPACE_KNOWLEDGE_DOCUMENTS.map((doc) => doc.id)).toEqual([
      "icp",
      "personas",
      "offer",
      "cases",
      "objections",
      "tone",
    ]);
    for (const doc of SPACE_KNOWLEDGE_DOCUMENTS) {
      expect(doc.vaultPath).toBe(`vault/${doc.filename}`);
      expect(isSpaceKnowledgePath(doc.vaultPath)).toBe(true);
      expect(isSpaceKnowledgePath(doc.unvaultPath)).toBe(true);
      expect(findSpaceKnowledgeDef(doc.vaultPath)?.id).toBe(doc.id);
      expect(knowledgeProposalPath(doc)).toBe(`proposals/${doc.filename}`);
      expect(isKnowledgeProposalPath(knowledgeProposalPath(doc))).toBe(true);
      expect(findKnowledgeProposalDef(knowledgeProposalPath(doc))?.id).toBe(doc.id);
      expect(getSpaceKnowledgeSeed(doc, "pt-BR")).toContain("#");
      expect(getSpaceKnowledgeSeed(doc, "en")).toContain("#");
    }
  });

  it("round-trips a proposal envelope", () => {
    const encoded = encodeKnowledgeProposal({
      reason: "Prospect asked about mid-market SaaS",
      content: "# ICP\n\n- Mid-market SaaS\n",
    });
    expect(encoded).toContain("althius-knowledge-proposal");
    expect(decodeKnowledgeProposal(encoded)).toEqual({
      reason: "Prospect asked about mid-market SaaS",
      content: "# ICP\n\n- Mid-market SaaS\n",
    });
  });
});
