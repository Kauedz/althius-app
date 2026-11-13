import { describe, expect, it } from "vitest";
import {
  COMPANY_DATA_CHECK_PRICE_BRL,
  PAID_CHECK_COOLDOWN_DAYS,
  PAID_CHECKS_PER_RUN,
  SIGNAL_COLLECTORS,
  SIGNAL_SOURCES,
  SIGNAL_TYPES,
  signalActivationBlock,
  signalCollector,
  signalTopic,
} from "./index.js";

describe("signal collectors", () => {
  it("says how every signal of the catalog is collected, and nothing else", () => {
    expect(Object.keys(SIGNAL_COLLECTORS).sort()).toEqual(SIGNAL_TYPES.map((t) => t.id).sort());
  });

  it("reads every channel of a signal, and only the one a kind names", () => {
    expect(signalCollector("anuncios").sources).toEqual(["meta-ads", "google-ads", "linkedin-ads"]);
    const instagram = signalCollector("publicacoes-da-empresa");
    expect(instagram.kind).toBe("treg");
    expect(instagram.sources).toEqual(["instagram", "facebook"]);
    expect(instagram.tregEndpoints).toEqual([
      "treg.instagram.user.posts",
      "treg.facebook.user.posts",
    ]);
    expect(instagram.creditsPerCheck).toBe(0);
    expect(signalCollector("anuncios-meta").sources).toEqual(["meta-ads"]);
  });

  it("gives a ready Treg signal at least one Treg source", () => {
    for (const [id, found] of Object.entries(SIGNAL_COLLECTORS)) {
      if (found.kind === "treg" && found.availability === "ready") {
        expect(
          found.sources.some((s) => SIGNAL_SOURCES[s].via === "treg"),
          id,
        ).toBe(true);
      }
    }
  });

  it("asks for Apify only for the kind that reads only Reclame Aqui, and lets it run once connected", () => {
    expect(signalActivationBlock("avaliacoes", new Set())).toEqual({
      reason: "connector",
      connector: "apify",
    });
    expect(signalActivationBlock("avaliacoes", new Set(["apify"]))).toBeNull();
    // The signal as a whole reads Google Maps too, so it needs nothing.
    expect(signalActivationBlock("reputacao", new Set())).toBeNull();
    expect(signalActivationBlock("avaliacoes-google-maps", new Set())).toBeNull();
  });

  it("asks for the probe WhatsApp before the hidden customer, which needs approval", () => {
    expect(signalActivationBlock("lead-oculto", new Set(["apify"]))).toEqual({
      reason: "connector",
      connector: "whatsapp-probe",
    });
    expect(signalCollector("lead-oculto").requiresApproval).toBe(true);
  });

  it("leaves a signal the catalog no longer has to the bot's web search, which can always run", () => {
    const dropped = signalCollector("visitas-ao-site");
    expect(dropped.sources).toEqual([]);
    expect(dropped.availability).toBe("beta");
    expect(signalActivationBlock("visitas-ao-site", new Set())).toBeNull();
    expect(signalActivationBlock("noticias", new Set())).toBeNull();
  });

  it("reads an id of the old catalog through its new signal, with the words of its kind", () => {
    expect(signalCollector("rodadas").sources).toEqual(["news"]);
    expect(signalTopic("rodadas")).toContain("rodada");
    expect(signalTopic("noticias")).toBeUndefined();
    expect(signalTopic("vagas-no-indeed")).toBeUndefined();
    expect(signalCollector("vagas-no-indeed").sources).toEqual(["linkedin-jobs"]);
  });

  it("declares the three coming signals soon, with no source to call", () => {
    for (const id of ["diario-oficial", "licenca-ambiental", "comercio-exterior"]) {
      const found = signalCollector(id);
      expect(found.availability, id).toBe("soon");
      expect(found.sources, id).toEqual([]);
      expect(found.tregEndpoints, id).toEqual([]);
      expect(found.creditsPerCheck, id).toBe(0);
      expect(found.requiresApproval, id).toBe(false);
      expect(signalTopic(id), id).toBeUndefined();
    }
    expect(signalActivationBlock("diario-oficial", new Set())).toEqual({ reason: "soon" });
    expect(signalActivationBlock("comercio-exterior", new Set(["apify"]))).toEqual({
      reason: "soon",
    });
  });

  it("checks a company's own records by its CNPJ, in credits that cover what the service charges", () => {
    const expected = {
      "processos-judiciais": { source: "lawsuits", credits: 50 },
      "divida-ativa": { source: "debts", credits: 5 },
      "compensacao-tributaria": { source: "perdcomp", credits: 8 },
      "cadastro-pat": { source: "pat", credits: 1 },
      frota: { source: "fleet", credits: 39 },
    };
    for (const [id, want] of Object.entries(expected)) {
      const found = signalCollector(id);
      expect(found.kind, id).toBe("company-data");
      expect(found.availability, id).toBe("ready");
      expect(found.sources, id).toEqual([want.source]);
      expect(found.tregEndpoints, id).toEqual([]);
      expect(found.requiredConnectors, id).toEqual([]);
      expect(found.creditsPerCheck, id).toBe(want.credits);
      // A credit stands for R$ 0,10 of cost: the credits never cost the product more than they charge.
      const price =
        COMPANY_DATA_CHECK_PRICE_BRL[want.source as keyof typeof COMPANY_DATA_CHECK_PRICE_BRL];
      expect(want.credits * 0.1, id).toBeGreaterThanOrEqual(price - 1e-9);
      expect(SIGNAL_SOURCES[want.source as keyof typeof SIGNAL_SOURCES].via, id).toBe(
        "company-data",
      );
    }
  });

  it("limits the paid checks: once a month per company and source, and a few per run", () => {
    expect(PAID_CHECK_COOLDOWN_DAYS).toBe(30);
    expect(PAID_CHECKS_PER_RUN).toBeGreaterThan(0);
    expect(PAID_CHECKS_PER_RUN).toBeLessThanOrEqual(10);
  });
});
