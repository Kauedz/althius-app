import { describe, expect, it, vi } from "vitest";
import {
  SIGNAL_FACT_VERIFIER_RUBRIC_VERSION,
  verifyProseSignalFact,
} from "./signal-fact-verifier.js";

describe("verifyProseSignalFact", () => {
  const althius = { name: "Althius", domain: "althius.com.br" };

  it("fails closed as unqualified when no judge is configured", async () => {
    const res = await verifyProseSignalFact({
      target: althius,
      signalTypeId: "noticias",
      item: {
        url: "https://theserverside.com/microservices",
        title: "11 real benefits of microservices",
        snippet: "Mar 5, 2025 · Real, tangible benefits come to organizations...",
        publishedAt: "2025-03-05",
      },
    });
    expect(res.accepted).toBe(false);
    if (!res.accepted) {
      expect(res.status).toBe("unqualified");
      expect(res.reason).toBe("verificador_indisponivel");
      expect(res.rubricVersion).toBe(SIGNAL_FACT_VERIFIER_RUBRIC_VERSION);
    }
  });

  it("rejects unrelated generic tech articles and reports judge cost separately", async () => {
    const judge = vi.fn(async () => ({
      text: JSON.stringify({
        isAboutTargetCompany: false,
        isConcreteCompanyEvent: false,
        eventDate: "2024-09-27",
        confidence: 0.03,
        summary: "Artigo técnico sobre a arquitetura da Uber.",
        rejectReason: "Fala da Uber, sem relação com a Althius.",
      }),
      costMicros: 45,
    }));

    const res = await verifyProseSignalFact({
      target: althius,
      signalTypeId: "noticias",
      item: {
        url: "https://theserverside.com/uber",
        title: "How microservices patterns made Uber's architecture perform better",
        snippet: "Sep 27, 2024 · Uber's ride sharing...",
        publishedAt: "2024-09-27",
      },
      judge,
    });
    expect(res.accepted).toBe(false);
    expect(res.judgeCostMicros).toBe(45);
    if (!res.accepted) {
      expect(res.status).toBe("rejected");
      expect(res.reason).toBe("outra_empresa");
    }
  });

  it("accepts a real concrete company event with confidence >= 0.75", async () => {
    const judge = vi.fn(async () => ({
      text: JSON.stringify({
        isAboutTargetCompany: true,
        isConcreteCompanyEvent: true,
        eventDate: "2026-11-25",
        confidence: 0.91,
        summary: "Nexo Tech anunciou expansão em São Paulo e abertura de 35 vagas.",
        rejectReason: null,
      }),
      costMicros: 60,
    }));

    const res = await verifyProseSignalFact({
      target: { name: "Nexo Tech Consultoria", domain: "nexotech.example" },
      signalTypeId: "noticias",
      item: {
        url: "https://news.example/nexo-expansao",
        title: "Nexo Tech expande operação em SP",
        snippet: "A consultoria Nexo Tech anunciou 35 novas vagas de engenharia.",
        publishedAt: "2026-11-25",
      },
      judge,
    });
    expect(res.accepted).toBe(true);
    expect(res.judgeCostMicros).toBe(60);
    if (res.accepted) {
      expect(res.verdict.confidence).toBe(0.91);
      expect(res.verdict.eventDate).toBe("2026-11-25");
    }
  });

  it("treats judge runtime errors or malformed JSON as unqualified instead of passing", async () => {
    const throwingJudge = vi.fn(async () => {
      throw new Error("provider timeout");
    });
    const res1 = await verifyProseSignalFact({
      target: althius,
      signalTypeId: "noticias",
      item: { url: null, title: "X", snippet: "Y", publishedAt: null },
      judge: throwingJudge,
    });
    expect(res1.accepted).toBe(false);
    if (!res1.accepted) expect(res1.status).toBe("unqualified");

    const badJsonJudge = vi.fn(async () => ({ text: "not json at all" }));
    const res2 = await verifyProseSignalFact({
      target: althius,
      signalTypeId: "noticias",
      item: { url: null, title: "X", snippet: "Y", publishedAt: null },
      judge: badJsonJudge,
    });
    expect(res2.accepted).toBe(false);
    if (!res2.accepted) expect(res2.status).toBe("unqualified");
  });
});
