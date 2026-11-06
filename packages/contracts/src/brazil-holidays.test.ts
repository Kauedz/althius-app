import { describe, expect, it } from "vitest";
import { brazilHolidayOn, brazilHolidays } from "./brazil-holidays.js";

describe("Brazilian holidays", () => {
  it("has the fixed national holidays of the year", () => {
    const days = brazilHolidays(2026);
    expect(days.get("2026-01-01")?.name).toBe("Confraternização Universal");
    expect(days.get("2026-04-21")?.name).toBe("Tiradentes");
    expect(days.get("2026-05-01")?.name).toBe("Dia do Trabalho");
    expect(days.get("2026-09-07")?.name).toBe("Independência do Brasil");
    expect(days.get("2026-10-12")?.name).toBe("Nossa Senhora Aparecida");
    expect(days.get("2026-11-02")?.name).toBe("Finados");
    expect(days.get("2026-11-15")?.name).toBe("Proclamação da República");
    expect(days.get("2026-11-20")?.name).toBe("Dia da Consciência Negra");
    expect(days.get("2026-12-25")?.name).toBe("Natal");
  });

  it("moves Good Friday, Carnival and Corpus Christi with Easter", () => {
    // Easter was on April 5, 2026 and on March 28, 2027.
    expect(brazilHolidays(2026).get("2026-04-03")).toEqual({
      name: "Sexta-feira Santa",
      kind: "holiday",
    });
    expect(brazilHolidays(2027).get("2027-03-26")?.name).toBe("Sexta-feira Santa");
    expect(brazilHolidays(2026).get("2026-02-16")?.name).toBe("Carnaval");
    expect(brazilHolidays(2026).get("2026-02-17")?.name).toBe("Carnaval");
    expect(brazilHolidays(2026).get("2026-06-04")?.name).toBe("Corpus Christi");
    expect(brazilHolidays(2027).get("2027-02-09")?.name).toBe("Carnaval");
  });

  it("tells a holiday from a day off that is only optional", () => {
    const days = brazilHolidays(2026);
    expect(days.get("2026-12-25")?.kind).toBe("holiday");
    expect(days.get("2026-02-16")?.kind).toBe("optional");
    expect(days.get("2026-06-04")?.kind).toBe("optional");
  });

  it("looks a day up by its date", () => {
    expect(brazilHolidayOn("2026-09-07")?.name).toBe("Independência do Brasil");
    expect(brazilHolidayOn("2026-09-08")).toBeNull();
  });
});
