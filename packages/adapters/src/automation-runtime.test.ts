import { describe, expect, it, vi } from "vitest";
import { createAutomationHandlers } from "./automation-runtime.js";

describe("saídas externas da automação", () => {
  it("resolve o contato da conta e conclui sem enviar quando o WhatsApp não está conectado", async () => {
    const send = vi.fn();
    const handlers = createAutomationHandlers({
      prisma: {
        targetContact: {
          findFirst: async () => ({
            id: "contact-1",
            accountId: "account-1",
            name: "Contato de teste",
            phone: "+5511999999999",
            email: null,
          }),
        },
      } as never,
      runtime: {} as never,
      outboundSender: { send } as never,
    });

    const result = await handlers.deliverOutput!({
      spaceId: "space-1",
      target: "whatsapp",
      title: "",
      message: "Olá",
      config: {},
      upstream: { account: { json: { accountId: "account-1" } } },
      approvedInRun: true,
    });

    expect(result.json).toMatchObject({ target: "whatsapp", to: "+5511999999999" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("não falha nem envia quando o contato não tem telefone", async () => {
    const send = vi.fn();
    const handlers = createAutomationHandlers({
      prisma: {
        targetContact: {
          findFirst: async () => ({
            id: "contact-1",
            accountId: "account-1",
            name: "Contato",
            phone: null,
            email: null,
          }),
        },
      } as never,
      runtime: {} as never,
      outboundSender: { send } as never,
    });

    const result = await handlers.deliverOutput!({
      spaceId: "space-1",
      target: "whatsapp",
      title: "",
      message: "Olá",
      config: {},
      upstream: { account: { json: { accountId: "account-1" } } },
      approvedInRun: true,
    });

    expect(result.text).toContain("não enviada");
    expect(result.json).toMatchObject({ sent: false, reason: "missing_destination" });
    expect(send).not.toHaveBeenCalled();
  });
});
