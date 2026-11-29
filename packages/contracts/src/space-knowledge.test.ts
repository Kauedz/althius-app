import { describe, expect, it } from "vitest";
import {
  canEditSpaceMemoryPath,
  decodeKnowledgeProposal,
  encodeKnowledgeProposal,
  findKnowledgeProposalDef,
  findSpaceKnowledgeDef,
  getSpaceKnowledgeSeed,
  isKnowledgeProposalPath,
  isSpaceKnowledgePath,
  isSpaceSharedMemoryPath,
  knowledgeProposalPath,
  SPACE_KNOWLEDGE_DOCUMENTS,
} from "./space-knowledge.js";

describe("space knowledge catalog", () => {
  it("covers the eight vault documents", () => {
    expect(SPACE_KNOWLEDGE_DOCUMENTS.map((doc) => doc.id)).toEqual([
      "icp",
      "personas",
      "offer",
      "cases",
      "objections",
      "tone",
      "brand",
      "cadence",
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

  it("identifies space-shared paths and enforces role-based editing rules", () => {
    expect(isSpaceSharedMemoryPath("vault/icp.md")).toBe(true);
    expect(isSpaceSharedMemoryPath("icp.md")).toBe(true);
    expect(isSpaceSharedMemoryPath("proposals/offer.md")).toBe(true);
    expect(isSpaceSharedMemoryPath("vault/custom-playbook.md")).toBe(true);
    expect(isSpaceSharedMemoryPath("notes/personal.md")).toBe(false);

    expect(canEditSpaceMemoryPath("vault/icp.md", "owner")).toBe(true);
    expect(canEditSpaceMemoryPath("vault/icp.md", "admin")).toBe(true);
    // Editor (member) edits ICP, personas and the shared memory; a Leitor (viewer) only reads.
    expect(canEditSpaceMemoryPath("vault/icp.md", "member")).toBe(true);
    expect(canEditSpaceMemoryPath("proposals/icp.md", "member")).toBe(true);
    expect(canEditSpaceMemoryPath("vault/icp.md", "viewer")).toBe(false);
    expect(canEditSpaceMemoryPath("notes/personal.md", "viewer")).toBe(false);

    // Case studies are editable by the whole team (owner, admin, member)
    expect(canEditSpaceMemoryPath("vault/cases.md", "member")).toBe(true);
    expect(canEditSpaceMemoryPath("cases.md", "member")).toBe(true);
    expect(canEditSpaceMemoryPath("proposals/cases.md", "member")).toBe(true);

    // Personal notes outside the vault remain editable by members
    expect(canEditSpaceMemoryPath("notes/personal.md", "member")).toBe(true);
  });
});
