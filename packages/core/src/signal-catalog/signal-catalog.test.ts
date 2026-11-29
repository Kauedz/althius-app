import { discoveryCreditsPerCompany, segmentById } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import {
  discoverableSignalsForSegment,
  discoveryChoices,
  findSignalType,
  nichesForDiscovery,
  resolveSignal,
  SEGMENT_SUGGESTIONS,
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
  suggestedSignalsForSegment,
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

  it("mantém o catálogo enxuto: 14 sinais ativos, e cada tipo pertence a um deles", () => {
    expect(SIGNAL_FAMILIES).toHaveLength(5);
    expect(SIGNAL_NICHES).toHaveLength(10);
    expect(SIGNAL_TYPES).toHaveLength(14);
    expect(SIGNAL_TYPES.some((type) => type.id === "engajou-instagram")).toBe(true);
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

  it("busca na prospecção apenas o que tem fonte real: vagas, Receita, PNCP, BNDES e anúncios da Meta", () => {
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
        "anuncios-meta",
        "anuncios-google",
        "anuncios-linkedin",
      ].sort(),
    );
    expect(
      signalTypesToDiscover()
        .map((type) => type.id)
        .sort(),
    ).toEqual(["anuncios", "financiamento-bndes-finep", "licitacoes", "registro", "vagas"]);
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
    expect(SIGNAL_DISCOVERY_RECIPES["anuncios-meta"]).toEqual({ source: "ads" });
    expect(SIGNAL_DISCOVERY_RECIPES["anuncios-google"]).toEqual({ source: "ads" });
    expect(SIGNAL_DISCOVERY_RECIPES["anuncios-linkedin"]).toEqual({ source: "ads" });
  });

  it("só tem receita de descoberta para um sinal ou tipo que existe e que serve para descobrir", () => {
    for (const id of Object.keys(SIGNAL_DISCOVERY_RECIPES)) {
      const found = resolveSignal(id);
      expect(found, id).toBeDefined();
      expect(found?.type.use).not.toBe("acompanhar");
    }
  });

  it("só sugestiona por segmento o que existe no catálogo, e nada repetido", () => {
    for (const [segment, suggestions] of Object.entries(SEGMENT_SUGGESTIONS)) {
      expect(segmentById(segment), segment).toBeDefined();
      const ids = suggestions?.signalIds ?? [];
      expect(new Set(ids).size, segment).toBe(ids.length);
      for (const id of ids) expect(resolveSignal(id), `${segment} → ${id}`).toBeDefined();
      for (const nicheId of suggestions?.nicheIds ?? []) {
        expect(
          SIGNAL_NICHES.some((niche) => niche.id === nicheId),
          `${segment} → ${nicheId}`,
        ).toBe(true);
      }
    }
  });

  it("sugestiona para vendas vagas comerciais e liderança, sem sinais removidos", () => {
    const sales = suggestedSignalsForSegment("sales").map((item) => item.id);
    expect(sales.slice(0, 4)).toEqual([
      "contratacao-gtm-revops",
      "nova-lideranca",
      "abertura-de-vagas",
      "crescimento-de-equipes",
    ]);
    expect(sales).not.toContain("licenca-ambiental");
    expect(sales).not.toContain("diario-oficial");
    expect(sales).not.toContain("processos-judiciais");
    expect(sales).not.toContain("frota");
    expect(sales).not.toContain("loja-virtual");
  });

  it("sugestiona para jurídico recuperação judicial, vagas, licitações e anúncios", () => {
    const legal = suggestedSignalsForSegment("legal");
    expect(legal.slice(0, 4).map((item) => item.id)).toEqual([
      "processos-e-recuperacao",
      "abertura-de-vagas",
      "licitacoes",
      "anuncios-meta",
    ]);
    expect(legal[0]?.name).toBe("Notícias: Processo ou recuperação judicial");
    expect(legal.every((item) => !item.soon)).toBe(true);
  });

  it("sugestiona para indústria, comércio exterior, agro, construção e logística apenas sinais ativos", () => {
    const industry = suggestedSignalsForSegment("manufacturing").map((item) => item.id);
    expect(industry.slice(0, 4)).toEqual([
      "nova-filial-ou-sede",
      "licitacoes",
      "abertura-de-vagas",
      "financiamento-bndes-finep",
    ]);
    const trade = suggestedSignalsForSegment("foreign_trade");
    expect(trade[0]?.id).toBe("nova-filial-ou-sede");
    expect(suggestedSignalsForSegment("agribusiness")[0]?.id).toBe("financiamento-bndes-finep");
    expect(suggestedSignalsForSegment("construction")[0]?.id).toBe("licitacoes");
    expect(suggestedSignalsForSegment("logistics")[0]?.id).toBe("nova-filial-ou-sede");
    expect(SEGMENT_SUGGESTIONS.health).toBeUndefined();
    const generic = suggestedSignalsForSegment("health");
    expect(generic.map((item) => item.id).sort()).toEqual(
      discoveryChoices()
        .map((choice) => choice.id)
        .sort(),
    );
    expect(generic.every((item) => !item.soon)).toBe(true);
    expect(suggestedSignalsForSegment(undefined)).toEqual(suggestedSignalsForSegment("health"));
  });

  it("precifica todos os sinais ativos de descoberta por entrega sem depender de tabela cara externa", () => {
    for (const id of Object.keys(SIGNAL_DISCOVERY_RECIPES)) {
      expect(discoveryCreditsPerCompany({ signal: id }), id).toBe(1);
    }
  });

  it("acopla sinais descobríveis e nichos de vagas ao CNAE e segmento selecionados", () => {
    const legalSignals = discoverableSignalsForSegment("legal");
    expect(legalSignals.every((s) => SIGNAL_DISCOVERY_RECIPES[s.id] !== undefined)).toBe(true);
    expect(legalSignals[0]?.id).toBe("abertura-de-vagas");

    const legalNiches = nichesForDiscovery(undefined, ["6911701"]);
    expect(legalNiches.recommended.map((n) => n.id)).toContain("juridico-empresarial");
    expect(legalNiches.recommended.map((n) => n.id)).not.toContain("comex-e-importacao");
    expect(legalNiches.other.map((n) => n.id)).toContain("comex-e-importacao");

    const comexNiches = nichesForDiscovery("foreign_trade");
    expect(comexNiches.recommended[0]?.id).toBe("comex-e-importacao");
    expect(comexNiches.other.map((n) => n.id)).toContain("agro-b2b");
  });
});
