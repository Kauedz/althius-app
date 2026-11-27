import { describe, expect, it } from "vitest";
import { legalNatureOfRow, partnerOfRow } from "./cnpj-base.js";
import { importCnpjExtras } from "./cnpj-extras-import.js";

describe("natureza jurídica and sócios", () => {
  it("reads the nature from the Empresas file", () => {
    expect(
      legalNatureOfRow(["12345678", "EMPRESA EXEMPLO LTDA", "2062", "49", "10000,00", "01"]),
    ).toEqual({ root: "12345678", code: "2062" });
    expect(legalNatureOfRow(["12345678", "X", "", "49", "0", "01"])).toBeNull();
  });

  it("marks a foreign partner by kind 3 or a country code", () => {
    const local = partnerOfRow([
      "12345678",
      "1",
      "MARIA SILVA",
      "00011122233",
      "49",
      "20200115",
      "",
      "",
      "",
      "",
    ]);
    expect(local).toMatchObject({
      root: "12345678",
      kind: "1",
      name: "MARIA SILVA",
      foreign: false,
      qualification: "49",
      enteredAt: "2020-01-15",
    });
    const foreign = partnerOfRow([
      "12345678",
      "3",
      "JOHN DOE",
      "",
      "22",
      "20180501",
      "249",
      "",
      "",
      "",
    ]);
    expect(foreign).toMatchObject({ name: "JOHN DOE", foreign: true, country: "249", kind: "3" });
  });

  it("keeps the masked CPF as Receita gives it and the age band", () => {
    const row = partnerOfRow([
      "12345678",
      "2",
      "MARIA SILVA",
      "***123456**",
      "49",
      "20200115",
      "",
      "",
      "",
      "",
      "5",
    ]);
    expect(row).toMatchObject({ document: "***123456**", ageBand: "5" });
    const noBand = partnerOfRow(["12345678", "2", "JOSE", "", "22", "20200115", "", "", "", ""]);
    expect(noBand).toMatchObject({ document: null, ageBand: "0" });
  });
});

describe("resuming sócios", () => {
  it("skips Empresas files when stage is partners", async () => {
    const fetched: string[] = [];
    let truncated = false;
    await expect(
      importCnpjExtras({
        month: "2026-11",
        stage: "partners",
        fetcher: async (url) => {
          fetched.push(String(url));
          return new Response(null, { status: 500 });
        },
        writes: {
          truncatePartners: async () => {
            truncated = true;
          },
          natures: async () => {
            throw new Error("natures should not run");
          },
          qualifications: async () => {
            throw new Error("qualifications should not run");
          },
          legalNatures: async () => {
            throw new Error("legal natures should not run");
          },
          partners: async () => {
            throw new Error("partners should not run before a successful fetch");
          },
        },
      }),
    ).rejects.toThrow(/Socios0\.zip/);
    expect(truncated).toBe(true);
    expect(fetched.some((url) => url.includes("Empresas"))).toBe(false);
    expect(fetched.some((url) => url.includes("Socios0.zip"))).toBe(true);
  });

  it("resumes a stopped Socios file after the rows it stored, never reloads a finished file, and keeps going past a failing one", async () => {
    const { zipSync, strToU8 } = await import("fflate");
    const partnerLine = (root: string) =>
      `"${root}";"2";"FULANO ${root}";"***123456**";"49";"20200101";"";"";"";"";""`;
    const zipOf = (roots: string[]) =>
      zipSync({ "data.csv": strToU8(roots.map(partnerLine).join("\n")) });
    const stored: string[] = [];
    let progress: Record<string, { rows: number; done: boolean }> = {
      "Socios0.zip": { rows: 2, done: true },
      "Socios1.zip": { rows: 1, done: false },
    };
    let truncated = false;
    const fetched: string[] = [];
    await expect(
      importCnpjExtras({
        month: "2026-11",
        stage: "partners",
        retryAfterMs: 0,
        fetcher: async (url) => {
          const file = String(url).split("/").pop() ?? "";
          fetched.push(file);
          if (file === "Socios1.zip")
            return new Response(zipOf(["11111111", "22222222", "33333333"]));
          if (file === "Socios2.zip") return new Response(null, { status: 404 });
          return new Response(zipOf([`9${file.replace(/\D/g, "").padStart(7, "0")}`]));
        },
        writes: {
          truncatePartners: async () => {
            truncated = true;
          },
          partnerProgress: {
            read: async () => progress,
            insert: async (rows, next) => {
              stored.push(...rows.map((row) => row.root));
              progress = next;
            },
          },
          natures: async () => undefined,
          qualifications: async () => undefined,
          legalNatures: async () => undefined,
          partners: async () => {
            throw new Error("untracked inserts should not run");
          },
        },
      }),
    ).rejects.toThrow(/Socios2\.zip/);
    expect(truncated).toBe(false);
    expect(fetched).not.toContain("Socios0.zip");
    expect(stored.slice(0, 2)).toEqual(["22222222", "33333333"]);
    expect(progress["Socios1.zip"]).toEqual({ rows: 3, done: true });
    expect(progress["Socios2.zip"]).toBeUndefined();
    expect(progress["Socios9.zip"]).toEqual({ rows: 1, done: true });
  });
});
