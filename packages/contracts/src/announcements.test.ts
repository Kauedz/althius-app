import { describe, expect, it } from "vitest";
import { AnnouncementUpsertInputSchema } from "./announcements.js";

describe("F10 announcement contract validation", () => {
  const valid = {
    id: "launch-v2",
    label: "New",
    title: "Tabular data tools are live",
    body: "Analyze CSV and XLSX tables with SQL directly inside chat.",
    ctaLabel: "Read more",
    ctaUrl: "https://docs.example.com/data",
    published: true,
    startsAt: "2026-11-01T00:00:00.000Z",
    endsAt: "2026-12-01T00:00:00.000Z",
  };

  it("accepts valid announcement fields within limits", () => {
    expect(AnnouncementUpsertInputSchema.parse(valid)).toEqual(valid);
  });

  it("rejects oversized id, label, title, body, ctaLabel", () => {
    expect(() => AnnouncementUpsertInputSchema.parse({ ...valid, id: "x".repeat(41) })).toThrow();
    expect(() =>
      AnnouncementUpsertInputSchema.parse({ ...valid, label: "x".repeat(17) }),
    ).toThrow();
    expect(() =>
      AnnouncementUpsertInputSchema.parse({ ...valid, title: "x".repeat(61) }),
    ).toThrow();
    expect(() =>
      AnnouncementUpsertInputSchema.parse({ ...valid, body: "x".repeat(241) }),
    ).toThrow();
    expect(() =>
      AnnouncementUpsertInputSchema.parse({ ...valid, ctaLabel: "x".repeat(25) }),
    ).toThrow();
  });

  it("requires https URLs and rejects control or bidi override characters", () => {
    expect(() =>
      AnnouncementUpsertInputSchema.parse({ ...valid, ctaUrl: "http://insecure.example.com" }),
    ).toThrow();
    expect(() =>
      AnnouncementUpsertInputSchema.parse({ ...valid, ctaUrl: "javascript:alert(1)" }),
    ).toThrow();
    expect(() =>
      AnnouncementUpsertInputSchema.parse({ ...valid, title: "Hello\u202Eworld" }),
    ).toThrow();
    expect(() =>
      AnnouncementUpsertInputSchema.parse({ ...valid, body: "Line\u0007bell" }),
    ).toThrow();
  });

  it("rejects inverted schedule windows", () => {
    expect(() =>
      AnnouncementUpsertInputSchema.parse({
        ...valid,
        startsAt: "2026-12-10T00:00:00.000Z",
        endsAt: "2026-11-01T00:00:00.000Z",
      }),
    ).toThrow();
  });
});
