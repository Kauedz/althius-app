import { SequenceStepInput } from "@althius/contracts";
import { humanizeToolName, planActionGate, resolveActionApprovalDetail } from "@althius/core";
import { createSequence } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import { findCommittee } from "./committee-tools.js";
import { fitsRegistry } from "./discovery-provider.js";

describe("Reprodução dos 4 bugs especificados em docs/bug-althius.md", () => {
  it("Bug 1 (Conectores): expõe o nome 'Composio' e submete leitura de schema (COMPOSIO_GET_TOOL_SCHEMAS) a revisão/aprovação", () => {
    const label = humanizeToolName("COMPOSIO_GET_TOOL_SCHEMAS");
    const resolved = resolveActionApprovalDetail({
      toolName: "COMPOSIO_GET_TOOL_SCHEMAS",
      readOnly: true,
      rules: [],
    });
    const gate = planActionGate({
      resolved,
      mode: "auto",
      consequential: false,
      reviewOnly: true,
      checkerConfigured: true,
    });

    // Esperado pelo spec: nunca exibir "Composio" na UI e nunca enviar get_tool_schemas para julgamento/card de revisão
    expect(label.toLowerCase()).not.toContain("composio");
    expect(gate).toBe("allow");
  });

  it("Bug 2 (Enriquecimento): para sem fallback na web/Computador quando os provedores de dados falham ou não acham decisores", async () => {
    const prisma = {
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          name: "Acme Logística",
          domain: "acmelogistica.com.br",
          legalIdentifier: "11222333000181",
        })),
      },
      targetContact: {
        findMany: vi.fn(async () => []),
      },
    };
    const provider = {
      company: vi.fn(async () => null),
      committee: vi.fn(async () => []),
      workEmail: vi.fn(async () => null),
      phone: vi.fn(async () => null),
    };
    const credits = {
      organizationOf: vi.fn(async () => "org-1"),
      spend: vi.fn(async () => ({ ok: true, entryId: "e-1" })),
      recordCost: vi.fn(async () => undefined),
    };

    const result = await findCommittee({
      prisma: prisma as never,
      provider: provider as never,
      credits: credits as never,
      context: { spaceId: "space-1", userId: "user-1" },
      botId: "bot-1",
      runId: "run-1",
      effectKey: "eff-1",
      // Um app conectado que não acha ninguém: é aí que a busca deve cair na web.
      connected: new Map([["apollo", { app: "apollo", people: async () => [] }]]),
      args: { accountId: "acc-1", people: 3 },
    } as never);

    // Esperado pelo spec: quando os provedores não retornam pessoas, deve instruir fallback automático
    // buscando no site da empresa (acmelogistica.com.br) / web / Computador para extrair a diretoria.
    expect(result).toHaveProperty("fallbackGuidance");
    expect(String((result as { fallbackGuidance?: string }).fallbackGuidance)).toMatch(
      /acmelogistica\.com\.br|web_fetch|web_search|computer/i,
    );
  });

  it("Bug 3 (Descoberta e Sinais): uma empresa achada por sinal só é descartada por um filtro cadastral que ela contraria de fato", () => {
    const found = (profile: Record<string, unknown>, cnpj?: string) => ({
      name: "TechLog Transportes",
      domain: "techlog.com.br",
      city: "São Paulo",
      state: "SP",
      country: "BR",
      ...(cnpj ? { cnpj } : {}),
      evidence: {
        typeId: "hiring",
        phrase: "Contratando 5 vendedores B2B em São Paulo",
        source: "linkedin.com",
        url: "https://linkedin.com/jobs/view/123",
      },
      profile,
    });
    const filters = {
      country: "BR",
      states: ["SP"],
      cnaes: ["4930202"],
      sizes: ["demais" as const],
      openedFrom: "2020-01-01",
      signal: "hiring",
    };

    // Sem CNPJ não há como conferir CNAE nem data de abertura: isso não é uma contradição, a empresa fica na
    // revisão em vez de ser descartada. Só um dado conferido que contraria o filtro a derruba.
    expect(fitsRegistry(found({ size: "demais" }), filters)).toBe(true);
    expect(fitsRegistry(found({ size: "micro" }), filters)).toBe(false);
    // Com o cadastro conferido e aderente, entra, e a evidência do sinal continua na empresa.
    expect(
      fitsRegistry(
        found(
          {
            size: "demais",
            cnae: { code: "4930202", description: "Transporte rodoviário" },
            openedAt: "2021-03-01",
          },
          "11222333000181",
        ),
        filters,
      ),
    ).toBe(true);
    // Cadastro conferido mas fora do filtro: fica de fora.
    expect(
      fitsRegistry(
        found(
          {
            size: "demais",
            cnae: { code: "4930202", description: "Transporte rodoviário" },
            openedAt: "2010-03-01",
          },
          "11222333000181",
        ),
        filters,
      ),
    ).toBe(false);
  });

  it("Bug 4 (Cadências): permite criar passo de LinkedIn para contato sem LinkedIn e não suporta ramificação condicional em árvore", async () => {
    const prisma = {
      targetAccount: {
        findFirst: vi.fn(async () => ({
          id: "acc-1",
          archivedAt: null,
          assignedUserId: "user-1",
          createdByUserId: "user-1",
        })),
      },
      targetContact: {
        findMany: vi.fn(async () => [
          {
            id: "contact-no-linkedin",
            email: "diretora@acme.com.br",
            phone: null,
            linkedinUrl: null,
          },
        ]),
      },
      targetSequence: {
        create: vi.fn(async ({ data }: { data: unknown }) => ({
          id: "seq-1",
          accountId: "acc-1",
          name: "Cadência B2B",
          status: "proposed",
          pauseReason: null,
          endedBy: null,
          approvedAt: null,
          createdAt: new Date(),
          account: { name: "Acme", domain: "acme.com.br" },
          createdByBot: null,
          createdByUser: { name: "Kauê" },
          steps: [],
          ...(data as object),
        })),
      },
    };

    const created = await createSequence(
      prisma as never,
      "space-1",
      {
        accountId: "acc-1",
        name: "Cadência sem LinkedIn",
        steps: [
          {
            channel: "linkedin",
            linkedinKind: "connection_note",
            contactId: "contact-no-linkedin",
            delayDays: 1,
            title: "Convite LinkedIn",
            body: "Olá, tudo bem?",
          },
        ],
      },
      { createdByUserId: "user-1" },
    );

    const parsedStep = SequenceStepInput.safeParse({
      channel: "email",
      delayDays: 2,
      title: "Follow-up pós convite",
      subject: "Estrutura antes do desembaraço",
      body: "Olá, tudo bem?",
      condition: "connection_accepted",
      branch: "yes",
    });

    // Esperado pelo spec:
    // 1) Recusar passo de LinkedIn quando o contato não possui linkedinUrl cadastrado
    expect(created.ok).toBe(false);
    // 2) Preservar metadados de árvore condicional (condition / branch) no schema do passo
    expect(parsedStep.success && "condition" in parsedStep.data).toBe(true);
  });
});
