import { describe, expect, it } from "vitest";
import {
  findSignalType,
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
  it("garante ids únicos em cada lista", () => {
    const familyIds = SIGNAL_FAMILIES.map((f: SignalFamily) => f.id);
    const uniqueFamilyIds = new Set(familyIds);
    expect(uniqueFamilyIds.size).toBe(familyIds.length);

    const nicheIds = SIGNAL_NICHES.map((n: SignalNiche) => n.id);
    const uniqueNicheIds = new Set(nicheIds);
    expect(uniqueNicheIds.size).toBe(nicheIds.length);

    const typeIds = SIGNAL_TYPES.map((t: SignalType) => t.id);
    const uniqueTypeIds = new Set(typeIds);
    expect(uniqueTypeIds.size).toBe(typeIds.length);
  });

  it("garante que todo SignalType aponta para uma família existente", () => {
    const familyIds = new Set(SIGNAL_FAMILIES.map((f: SignalFamily) => f.id));
    for (const signalType of SIGNAL_TYPES) {
      expect(familyIds.has(signalType.familyId)).toBe(true);
    }
  });

  it("garante que todo nicheId citado em SignalType existe", () => {
    const nicheIds = new Set(SIGNAL_NICHES.map((n: SignalNiche) => n.id));
    for (const signalType of SIGNAL_TYPES) {
      expect(signalType.nicheIds.length).toBeGreaterThan(0);
      for (const nicheId of signalType.nicheIds) {
        expect(nicheIds.has(nicheId)).toBe(true);
      }
    }
  });

  it("garante que toda família tem pelo menos um tipo", () => {
    for (const family of SIGNAL_FAMILIES) {
      const types = signalTypesByFamily(family.id);
      expect(types.length).toBeGreaterThanOrEqual(1);
    }
  });

  it("garante que as funções de busca funcionam", () => {
    // signalTypesByFamily
    const vagasTypes = signalTypesByFamily("vagas-e-equipes");
    expect(vagasTypes.length).toBeGreaterThan(0);
    expect(vagasTypes.every((t: SignalType) => t.familyId === "vagas-e-equipes")).toBe(true);
    expect(signalTypesByFamily("inexistente")).toEqual([]);

    // signalTypesByNiche
    const agroTypes = signalTypesByNiche("agro-b2b");
    expect(agroTypes.length).toBeGreaterThan(0);
    expect(agroTypes.every((t: SignalType) => t.nicheIds.includes("agro-b2b"))).toBe(true);
    expect(signalTypesByNiche("nicho-inexistente")).toEqual([]);

    // findSignalType
    const abertura = findSignalType("abertura-de-vagas");
    expect(abertura).toBeDefined();
    expect(abertura?.id).toBe("abertura-de-vagas");
    expect(abertura?.familyId).toBe("vagas-e-equipes");
    expect(findSignalType("tipo-inexistente")).toBeUndefined();
  });

  it("garante que as contagens batem com o protótipo", () => {
    expect(SIGNAL_FAMILIES).toHaveLength(18);
    expect(SIGNAL_NICHES).toHaveLength(8);
    expect(SIGNAL_TYPES).toHaveLength(70);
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

  it("deixa o cliente oculto e o comportamento no site só para acompanhar", () => {
    for (const id of ["lead-oculto", "visitas-ao-site", "negociacao-parada"]) {
      expect(findSignalType(id)?.use).toBe("acompanhar");
    }
  });

  it("mostra em acompanhar tudo que não é só de descoberta, e na descoberta só o que já tem receita", () => {
    expect(signalTypesToFollow().some((type) => type.use === "descobrir")).toBe(false);
    expect(signalTypesToFollow().length).toBeGreaterThan(0);
    const discover = signalTypesToDiscover();
    expect(discover.length).toBeGreaterThan(0);
    for (const type of discover) {
      expect(type.use).not.toBe("acompanhar");
      expect(SIGNAL_DISCOVERY_RECIPES[type.id]).toBeDefined();
    }
  });

  it("só tem receita de descoberta para sinal que existe e que serve para descobrir", () => {
    for (const id of Object.keys(SIGNAL_DISCOVERY_RECIPES)) {
      expect(findSignalType(id)?.use).not.toBe("acompanhar");
    }
  });
});
