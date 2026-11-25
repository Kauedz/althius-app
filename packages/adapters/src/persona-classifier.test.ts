import { addContactToAccount, toContactDto } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import type {
  ConnectedCommitteeApp,
  ConnectedCommitteeSource,
} from "./committee-connected-providers.js";
import { findCommittee } from "./committee-tools.js";
import { classifyPersona, classifyPersonaDeterministic } from "./persona-classifier.js";

describe("G29 — Classificação determinística e fallback LLM de personas", () => {
  it("classifica corretamente uma fixture variada de cargos (Decisor, Champion, Influenciador, Outros)", () => {
    const cases: Array<{ title: string; expected: string }> = [
      { title: "CEO & Fundador", expected: "decision_maker" },
      { title: "Sócio-Administrador", expected: "decision_maker" },
      { title: "Diretor Comercial", expected: "decision_maker" },
      { title: "VP de Operações", expected: "decision_maker" },
      { title: "CFO", expected: "decision_maker" },
      { title: "Gerente de Marketing", expected: "champion" },
      { title: "Coordenador Comercial", expected: "champion" },
      { title: "Head de Vendas", expected: "champion" },
      { title: "Líder de RevOps", expected: "champion" },
      { title: "Analista de TI", expected: "influencer" },
      { title: "Especialista em Compras", expected: "influencer" },
      { title: "Arquiteto de Soluções", expected: "influencer" },
      { title: "Advogado Corporativo / Jurídico", expected: "influencer" },
      { title: "Controller", expected: "influencer" },
      { title: "Recepcionista", expected: "other" },
      { title: "Estagiário Administrativo", expected: "other" },
      { title: "", expected: "other" },
    ];

    for (const item of cases) {
      const result = classifyPersonaDeterministic({ title: item.title });
      expect(result.persona, `cargo "${item.title}"`).toBe(item.expected);
    }
  });

  it("classifica liderança de área adjacente (Jurídico/Compras) como Influenciador quando targetAreas difere", () => {
    const result = classifyPersonaDeterministic({
      title: "Gerente Jurídico",
      targetAreas: ["vendas", "marketing"],
    });
    expect(result.persona).toBe("influencer");
  });

  it("respeita perfis de persona definidos no ICP Grifo quando fornecidos", () => {
    const result = classifyPersonaDeterministic({
      title: "Parceiro de Crescimento",
      icpPersonas: [
        {
          persona: "champion",
          titles: ["Parceiro de Crescimento"],
          buyingRole: "Patrocinador interno",
        },
      ],
    });
    expect(result.persona).toBe("champion");
    expect(result.source).toBe("icp_profile");
  });

  it("aciona llmFallback somente quando a regra determinística não decide ('other')", async () => {
    const llmFallback = vi.fn().mockResolvedValue({
      persona: "champion" as const,
      reason: "Cargo customizado identificado pelo contexto.",
    });

    // Deterministic decides -> LLM must NOT be called
    const decisor = await classifyPersona({ title: "Diretora Financeira", llmFallback });
    expect(decisor.persona).toBe("decision_maker");
    expect(decisor.source).toBe("deterministic");
    expect(llmFallback).not.toHaveBeenCalled();

    // Deterministic returns "other" -> LLM IS called
    const custom = await classifyPersona({
      title: "Embaixador de Projetos Especiais",
      llmFallback,
    });
    expect(custom.persona).toBe("champion");
    expect(custom.source).toBe("llm");
    expect(llmFallback).toHaveBeenCalledTimes(1);
  });

  it("persiste e recupera a persona ('decision_maker', 'champion', 'influencer', 'other') por conta via addContactToAccount e findCommittee", async () => {
    const storedRows: Array<Record<string, unknown>> = [];
    const prisma = {
      targetAccount: {
        findFirst: vi.fn().mockResolvedValue({
          id: "acc-g29",
          spaceId: "space-g29",
          name: "Evolut Logistica",
          domain: "evolutlog.com.br",
        }),
      },
      targetContact: {
        findMany: vi
          .fn()
          .mockImplementation(
            async ({ where }: { where: { accountId: string; spaceId: string } }) =>
              storedRows.filter(
                (r) => r.accountId === where.accountId && r.spaceId === where.spaceId,
              ),
          ),
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
          const row = {
            id: `contact-${storedRows.length + 1}`,
            accountId: data.accountId,
            spaceId: data.spaceId,
            name: data.name,
            role: data.role ?? null,
            email: data.email ?? null,
            phone: data.phone ?? null,
            linkedinUrl: data.linkedinUrl ?? null,
            photo: null,
            provenance: data.provenance ?? null,
            committeeRole: data.committeeRole ?? null,
            committeeStatus: data.committeeStatus ?? null,
            createdAt: new Date("2026-11-24T12:00:00Z"),
            account: { name: "Evolut Logistica" },
            handles: [],
          };
          storedRows.push(row);
          return row;
        }),
      },
    };

    // 1) Direct persistence of "other" persona
    const otherRow = await addContactToAccount(prisma as never, {
      spaceId: "space-g29",
      accountId: "acc-g29",
      name: "Carlos Auxiliar",
      role: "Assistente Administrativo",
      committeeRole: "other",
      committeeStatus: "suggested",
    });
    expect(toContactDto(otherRow as never).committeeRole).toBe("other");

    // 2) Automatic classification inside findCommittee via connected provider (G28)
    const connected = new Map<ConnectedCommitteeApp, ConnectedCommitteeSource>([
      [
        "apollo",
        {
          app: "apollo",
          people: vi.fn().mockResolvedValue([
            {
              fullName: "Ana Paula Silva",
              title: "CEO",
              company: "Evolut Logistica",
              linkedinUrl: "https://linkedin.com/in/anapaula",
            },
            {
              fullName: "Bruno Costa",
              title: "Gerente Comercial",
              company: "Evolut Logistica",
              linkedinUrl: "https://linkedin.com/in/brunocosta",
            },
            {
              fullName: "Fernanda Lima",
              title: "Analista de Compras",
              company: "Evolut Logistica",
              linkedinUrl: "https://linkedin.com/in/fernandalima",
            },
          ]),
        },
      ],
    ]);

    const result = await findCommittee({
      prisma: prisma as never,
      connected,
      credits: {
        organizationOf: vi.fn().mockResolvedValue("org-g29"),
        spend: vi.fn().mockResolvedValue({ ok: true, entryId: "e-g29" }),
        recordCost: vi.fn(),
      } as never,
      effectKey: "g29-test",
      runId: "run-g29",
      botId: "bot-1",
      context: { spaceId: "space-g29", userId: "user-1" },
      args: { accountId: "acc-g29", people: 3, include: [] },
    });

    expect(result).toMatchObject({ found: 3 });
    const people = (result as { people: Array<{ name: string; persona?: string }> }).people;
    expect(people.map((p) => [p.name, p.persona])).toEqual([
      ["Ana Paula Silva", "decision_maker"],
      ["Bruno Costa", "champion"],
      ["Fernanda Lima", "influencer"],
    ]);

    // Verify persisted rows in account carry the classified committeeRole
    const saved = await prisma.targetContact.findMany({
      where: { accountId: "acc-g29", spaceId: "space-g29" },
    });
    const byName = Object.fromEntries(
      saved.map((r: { name: string }) => [r.name, toContactDto(r as never).committeeRole]),
    );
    expect(byName).toEqual({
      "Carlos Auxiliar": "other",
      "Ana Paula Silva": "decision_maker",
      "Bruno Costa": "champion",
      "Fernanda Lima": "influencer",
    });
  });
});
