import { describe, expect, it } from "vitest";
import {
  discoveryChoices,
  findSignalType,
  resolveSignal,
  SIGNAL_ALIASES,
  SIGNAL_DISCOVERY_RECIPES,
  SIGNAL_FAMILIES,
  SIGNAL_NICHES,
  SIGNAL_TYPES,
  SIGNAL_USES,
  signalTypesByFamily,
  signalTypesByNiche,
  signalTypesToDiscover,
  signalTypesToFollow,
} from "./index.js";
import type { SignalFamily, SignalNiche, SignalType } from "./types.js";

describe("Signal Catalog", () => {
  it("garante ids únicos, e que o id de um tipo não repete o de um sinal", () => {
    const familyIds = SIGNAL_FAMILIES.map((f: SignalFamily) => f.id);
    expect(new Set(familyIds).size).toBe(familyIds.length);
    const nicheIds = SIGNAL_NICHES.map((n: SignalNiche) => n.id);
    expect(new Set(nicheIds).size).toBe(nicheIds.length);
    const typeIds = SIGNAL_TYPES.map((t: SignalType) => t.id);
    expect(new Set(typeIds).size).toBe(typeIds.length);
    const kindIds = SIGNAL_TYPES.flatMap((type) => type.kinds.map((kind) => kind.id));
    expect(new Set(kindIds).size).toBe(kindIds.length);
    for (const id of kindIds) expect(typeIds, `${id} repete um sinal`).not.toContain(id);
  });

  it("garante que todo sinal aponta para uma família e para nichos que existem", () => {
    const familyIds = new Set(SIGNAL_FAMILIES.map((f: SignalFamily) => f.id));
    const nicheIds = new Set(SIGNAL_NICHES.map((n: SignalNiche) => n.id));
    for (const signalType of SIGNAL_TYPES) {
      expect(familyIds.has(signalType.familyId)).toBe(true);
      expect(signalType.nicheIds.length).toBeGreaterThan(0);
      for (const nicheId of signalType.nicheIds) expect(nicheIds.has(nicheId)).toBe(true);
    }
  });

  it("garante que toda família tem pelo menos um sinal", () => {
    for (const family of SIGNAL_FAMILIES) {
      expect(signalTypesByFamily(family.id).length).toBeGreaterThanOrEqual(1);
    }
  });

  it("garante que as funções de busca funcionam", () => {
    const pessoas = signalTypesByFamily("pessoas-e-equipes");
    expect(pessoas.map((t) => t.id)).toEqual(["vagas", "movimentacao"]);
    expect(signalTypesByFamily("inexistente")).toEqual([]);
    expect(signalTypesByNiche("agro-b2b").length).toBe(SIGNAL_TYPES.length);
    expect(signalTypesByNiche("nicho-inexistente")).toEqual([]);
    expect(findSignalType("vagas")?.familyId).toBe("pessoas-e-equipes");
    expect(findSignalType("tipo-inexistente")).toBeUndefined();
  });

  it("mantém o catálogo enxuto: 13 sinais, e cada tipo pertence a um deles", () => {
    expect(SIGNAL_FAMILIES).toHaveLength(5);
    expect(SIGNAL_NICHES).toHaveLength(8);
    expect(SIGNAL_TYPES).toHaveLength(13);
    expect(SIGNAL_TYPES.find((type) => type.id === "noticias")?.kinds.length).toBeGreaterThan(5);
    expect(SIGNAL_TYPES.find((type) => type.id === "anuncios")?.kinds.map((k) => k.id)).toEqual([
      "anuncios-meta",
      "anuncios-google",
      "anuncios-linkedin",
    ]);
  });

  it("acha um sinal por um tipo dele e por um id do catálogo antigo", () => {
    expect(resolveSignal("rodadas")?.type.id).toBe("noticias");
    expect(resolveSignal("rodadas")?.kind?.name).toBe("Captação de investimento");
    expect(resolveSignal("noticias")?.kind).toBeUndefined();
    expect(resolveSignal("novo-escritorio")).toMatchObject({
      type: { id: "noticias" },
      kind: { id: "terrenos-imoveis" },
    });
    // O id de um tipo antigo vale mais que o apelido: a expansão está na Receita, não nas notícias.
    expect(resolveSignal("expansao-geografica")?.type.id).toBe("registro");
    expect(resolveSignal("visitas-ao-site")).toBeUndefined();
  });

  it("só tem apelido que leva a um sinal e a um tipo que existem", () => {
    for (const [oldId, alias] of Object.entries(SIGNAL_ALIASES)) {
      const type = SIGNAL_TYPES.find((item) => item.id === alias.signal);
      expect(type, `${oldId} → ${alias.signal}`).toBeDefined();
      if (alias.kind)
        expect(
          type?.kinds.some((kind) => kind.id === alias.kind),
          oldId,
        ).toBe(true);
    }
  });

  it("diz para que serve cada sinal, e nenhum fica sem uso declarado", () => {
    for (const signalType of SIGNAL_TYPES) {
      expect(SIGNAL_USES[signalType.id], `${signalType.id} sem uso`).toBeDefined();
      expect(["acompanhar", "descobrir", "ambos"]).toContain(signalType.use);
    }
    expect(Object.keys(SIGNAL_USES).sort()).toEqual(SIGNAL_TYPES.map((type) => type.id).sort());
  });

  it("tem sinais para acompanhar, para descobrir e para os dois", () => {
    const uses = new Set(SIGNAL_TYPES.map((type) => type.use));
    expect(uses).toEqual(new Set(["acompanhar", "descobrir", "ambos"]));
  });

  it("deixa o teste de atendimento e o reengajamento só para acompanhar", () => {
    for (const id of ["lead-oculto", "reengajamento"]) {
      expect(findSignalType(id)?.use).toBe("acompanhar");
    }
  });

  it("mostra em acompanhar tudo que não é só de descoberta, e na descoberta só o que já tem receita", () => {
    expect(signalTypesToFollow().some((type) => type.use === "descobrir")).toBe(false);
    expect(signalTypesToFollow().length).toBeGreaterThan(0);
    for (const choice of discoveryChoices()) {
      expect(choice.signal.use).not.toBe("acompanhar");
      expect(SIGNAL_DISCOVERY_RECIPES[choice.id]).toBeDefined();
    }
  });

  it("busca na prospecção o que tem fonte de verdade: vagas, Receita, PNCP e BNDES", () => {
    expect(
      discoveryChoices()
        .map((choice) => choice.id)
        .sort(),
    ).toEqual(
      [
        "abertura-de-vagas",
        "crescimento-de-equipes",
        "nova-empresa-aberta",
        "nova-filial-ou-sede",
        "expansao-geografica",
        "licitacoes",
        "financiamento-bndes-finep",
      ].sort(),
    );
    expect(
      signalTypesToDiscover()
        .map((type) => type.id)
        .sort(),
    ).toEqual(["financiamento-bndes-finep", "licitacoes", "registro", "vagas"]);
    expect(discoveryChoices().find((choice) => choice.id === "nova-empresa-aberta")?.name).toBe(
      "Registro na Receita: Empresa nova",
    );
    expect(SIGNAL_DISCOVERY_RECIPES["crescimento-de-equipes"]).toEqual({
      source: "jobs",
      minPostings: 3,
    });
    expect(SIGNAL_DISCOVERY_RECIPES["expansao-geografica"]).toEqual({
      source: "registry",
      openedWithinDays: 365,
      branch: "filial",
      otherStateThanHeadOffice: true,
    });
    expect(SIGNAL_DISCOVERY_RECIPES.licitacoes).toEqual({ source: "tenders", withinDays: 30 });
    expect(SIGNAL_DISCOVERY_RECIPES["financiamento-bndes-finep"]).toEqual({
      source: "bndes",
      withinDays: 365,
    });
  });

  it("só tem receita de descoberta para um sinal ou tipo que existe e que serve para descobrir", () => {
    for (const id of Object.keys(SIGNAL_DISCOVERY_RECIPES)) {
      const found = resolveSignal(id);
      expect(found, id).toBeDefined();
      expect(found?.type.use).not.toBe("acompanhar");
    }
  });
});
