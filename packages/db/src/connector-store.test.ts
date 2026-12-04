import { describe, expect, it, vi } from "vitest";
import { recordConnectorPairingRequest } from "./connector-store.js";

describe("connector pairing requests", () => {
  it("reuses a live request for the same sender", async () => {
    const request = {
      code: "ABC234",
      senderId: "5511999990000",
      name: "Contato",
      expiresAt: new Date("2026-12-04T13:00:00.000Z"),
    };
    const prisma = {
      connectorPairingRequest: {
        deleteMany: vi.fn(async () => ({ count: 0 })),
        findMany: vi.fn(async () => [request]),
        create: vi.fn(async () => request),
      },
    };
    const result = await recordConnectorPairingRequest(
      prisma as never,
      { spaceId: "space", linkId: "link", senderId: request.senderId, name: request.name },
      new Date("2026-12-04T12:00:00.000Z"),
    );
    expect(result).toEqual({ code: request.code, created: false });
    expect(prisma.connectorPairingRequest.create).not.toHaveBeenCalled();
  });
});
