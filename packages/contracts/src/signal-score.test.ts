import { describe, expect, it } from "vitest";
import { signalScore, signalWeight } from "./account-heat.js";

const NOW = new Date("2026-11-29T12:00:00.000Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

describe("signalWeight", () => {
  it("counts a signal in full for 15 days, less each day after, and not at all at 60", () => {
    expect(signalWeight(daysAgo(0), NOW)).toBe(1);
    expect(signalWeight(daysAgo(15), NOW)).toBe(1);
    expect(signalWeight(daysAgo(37.5), NOW)).toBeCloseTo(0.5, 5);
    expect(signalWeight(daysAgo(60), NOW)).toBe(0);
    expect(signalWeight(daysAgo(90), NOW)).toBe(0);
  });

  it("ignores a signal from the future or with no date", () => {
    expect(signalWeight(new Date(NOW.getTime() + 86_400_000).toISOString(), NOW)).toBe(0);
    expect(signalWeight("not a date", NOW)).toBe(0);
  });
});

describe("signalScore", () => {
  it("is 0 with no signals", () => {
    expect(signalScore([], NOW)).toEqual({ score: 0, fresh: 0, older: 0 });
  });

  it("grows with distinct fresh strong signals, each adding less than the last", () => {
    const one = signalScore(
      [{ firedAt: daysAgo(2), typeId: "licitacoes", confidence: 1 }],
      NOW,
    ).score;
    const two = signalScore(
      [
        { firedAt: daysAgo(2), typeId: "licitacoes", confidence: 1 },
        { firedAt: daysAgo(3), typeId: "vagas", confidence: 1 },
      ],
      NOW,
    ).score;
    const five = signalScore(
      [
        { firedAt: daysAgo(1), typeId: "licitacoes", confidence: 1 },
        { firedAt: daysAgo(2), typeId: "vagas", confidence: 1 },
        { firedAt: daysAgo(3), typeId: "financiamento-bndes-finep", confidence: 1 },
        { firedAt: daysAgo(4), typeId: "reengajamento", confidence: 1 },
        { firedAt: daysAgo(5), typeId: "expansao", confidence: 1 },
      ],
      NOW,
    ).score;
    expect(one).toBe(30);
    expect(two).toBe(51);
    expect(five).toBeGreaterThan(two);
    expect(five).toBeLessThan(100);
  });

  it("drops as a signal ages past 15 days and is gone at 60", () => {
    const fresh = signalScore([{ firedAt: daysAgo(10) }], NOW);
    const old = signalScore([{ firedAt: daysAgo(40) }], NOW);
    const gone = signalScore([{ firedAt: daysAgo(70) }], NOW);
    expect(fresh).toMatchObject({ fresh: 1, older: 0 });
    expect(old).toMatchObject({ fresh: 0, older: 1 });
    expect(old.score).toBeLessThan(fresh.score);
    expect(old.score).toBeGreaterThan(0);
    expect(gone.score).toBe(0);
  });

  it("uses publishedAt instead of firedAt so old articles collected today score 0", () => {
    const oldArticlesCollectedToday = Array.from({ length: 8 }, (_, index) => ({
      firedAt: daysAgo(0),
      publishedAt: "2024-09-27T00:00:00.000Z",
      typeId: "noticias",
      source: "news",
      confidence: 0.6,
      evidenceUrl: `https://theserverside.com/article-${index}`,
    }));
    expect(signalScore(oldArticlesCollectedToday, NOW)).toEqual({
      score: 0,
      fresh: 0,
      older: 0,
    });
  });

  it("prevents score inflation from low-confidence repeated news from the same domain", () => {
    const burst = Array.from({ length: 8 }, (_, index) => ({
      firedAt: daysAgo(0),
      publishedAt: daysAgo(1),
      typeId: "noticias",
      source: "news",
      confidence: 0.6,
      evidenceUrl: `https://theserverside.com/post-${index}`,
    }));
    const result = signalScore(burst, NOW);
    expect(result.score).toBeLessThan(20);
    expect(result.fresh).toBe(2);
  });

  it("ignores very low confidence (< 0.5) signals completely", () => {
    expect(
      signalScore(
        [{ firedAt: daysAgo(1), typeId: "noticias", confidence: 0.4, source: "news" }],
        NOW,
      ).score,
    ).toBe(0);
  });

  it("does not count a cadastral lookup as a signal", () => {
    expect(signalScore([{ firedAt: daysAgo(1), typeId: "registry" }], NOW).score).toBe(0);
    expect(signalScore([{ firedAt: daysAgo(1), phrase: "CNPJ: 12.345" }], NOW).score).toBe(0);
  });
});
