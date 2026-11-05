import { describe, expect, it } from "vitest";
import {
  SIGNAL_COLLECTORS,
  SIGNAL_SOURCES,
  SIGNAL_TYPES,
  signalActivationBlock,
  signalCollector,
} from "./index.js";

describe("signal collectors", () => {
  it("says how every signal of the catalog is collected, and nothing else", () => {
    expect(Object.keys(SIGNAL_COLLECTORS).sort()).toEqual(SIGNAL_TYPES.map((t) => t.id).sort());
  });

  it("lists the Treg endpoints of a Treg signal and prices it per source", () => {
    const ads = signalCollector("publicacoes-da-empresa");
    expect(ads.kind).toBe("treg");
    expect(ads.tregEndpoints).toEqual([
      "harvestapi.linkedin.company.posts",
      "treg.instagram.user.posts",
      "treg.facebook.user.posts",
    ]);
    expect(ads.creditsPerCheck).toBe(3);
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

  it("asks for Apify before a Reclame Aqui signal and lets it run once connected", () => {
    expect(signalActivationBlock("avaliacoes", new Set())).toEqual({
      reason: "connector",
      connector: "apify",
    });
    expect(signalActivationBlock("avaliacoes", new Set(["apify"]))).toBeNull();
  });

  it("asks for the probe WhatsApp before the hidden customer, which needs approval", () => {
    expect(signalActivationBlock("lead-oculto", new Set(["apify"]))).toEqual({
      reason: "connector",
      connector: "whatsapp-probe",
    });
    expect(signalCollector("lead-oculto").requiresApproval).toBe(true);
  });

  it("keeps a signal with no source yet off", () => {
    expect(signalActivationBlock("visitas-ao-site", new Set(["apify", "crm"]))).toEqual({
      reason: "soon",
    });
    expect(signalActivationBlock("rodadas", new Set())).toBeNull();
  });
});
