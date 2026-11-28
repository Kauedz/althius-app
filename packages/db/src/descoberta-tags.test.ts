import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  addDescobertaTag,
  listDescobertaTags,
  listTaggedDescobertaCompanies,
  removeDescobertaTag,
} from "./descoberta-tags.js";
import { ROW_SECURITY_MODELS } from "./row-security.js";

type StoredTag = {
  spaceId: string;
  cnpj: string;
  tag: string;
  createdByUserId: string | null;
};

function fakeTagDb(initial: StoredTag[] = []) {
  const rows: StoredTag[] = [...initial];
  const db = {
    descobertaCompanyTag: {
      findMany: async (args: {
        where: { spaceId: string; cnpj?: { in: string[] } };
        select?: { cnpj?: boolean; tag?: boolean };
        distinct?: "tag"[];
        orderBy?: unknown;
        take?: number;
      }) => {
        let filtered = rows.filter((row) => row.spaceId === args.where.spaceId);
        if (args.where.cnpj?.in) {
          const wanted = new Set(args.where.cnpj.in);
          filtered = filtered.filter((row) => wanted.has(row.cnpj));
        }
        if (args.distinct?.includes("tag")) {
          const unique = [...new Set(filtered.map((row) => row.tag))].sort();
          return unique.map((tag) => ({ tag }));
        }
        filtered.sort((a, b) => a.cnpj.localeCompare(b.cnpj) || a.tag.localeCompare(b.tag));
        const limited = args.take ? filtered.slice(0, args.take) : filtered;
        return limited.map((row) => ({ cnpj: row.cnpj, tag: row.tag }));
      },
      createMany: async (args: { data: StoredTag[]; skipDuplicates?: boolean }) => {
        let count = 0;
        for (const item of args.data) {
          const exists = rows.some(
            (r) => r.spaceId === item.spaceId && r.cnpj === item.cnpj && r.tag === item.tag,
          );
          if (exists && args.skipDuplicates) continue;
          rows.push({ ...item });
          count += 1;
        }
        return { count };
      },
      deleteMany: async (args: { where: { spaceId: string; cnpj: string; tag: string } }) => {
        let count = 0;
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          const row = rows[i]!;
          if (
            row.spaceId === args.where.spaceId &&
            row.cnpj === args.where.cnpj &&
            row.tag === args.where.tag
          ) {
            rows.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
    },
  };
  return { db: db as never, rows };
}

describe("descoberta server-side company tags", () => {
  it("adds tags idempotently across multiple companies and isolates by spaceId", async () => {
    const { db } = fakeTagDb();
    const first = await addDescobertaTag(db, "space-1", {
      cnpjs: ["12.345.678/0001-95", "98765432000100", "12345678000195"],
      tag: "  Prioridade Q4 ",
      userId: "user-1",
    });
    expect(first).toEqual({ added: 2 });

    const duplicate = await addDescobertaTag(db, "space-1", {
      cnpjs: ["12345678000195"],
      tag: "Prioridade Q4",
      userId: "user-1",
    });
    expect(duplicate).toEqual({ added: 0 });

    await addDescobertaTag(db, "space-2", {
      cnpjs: ["12345678000195"],
      tag: "Outro workspace",
      userId: "user-2",
    });

    const listedAll = await listDescobertaTags(db, "space-1");
    expect(listedAll).toEqual({
      tagsByCnpj: {
        "12345678000195": ["Prioridade Q4"],
        "98765432000100": ["Prioridade Q4"],
      },
      availableTags: ["Prioridade Q4"],
    });

    const listedOne = await listDescobertaTags(db, "space-1", ["12.345.678/0001-95"]);
    expect(listedOne).toEqual({
      tagsByCnpj: { "12345678000195": ["Prioridade Q4"] },
      availableTags: ["Prioridade Q4"],
    });
  });

  it("removes a tag only from the target space and company", async () => {
    const { db } = fakeTagDb([
      { spaceId: "space-1", cnpj: "12345678000195", tag: "VIP", createdByUserId: "u1" },
      { spaceId: "space-1", cnpj: "12345678000195", tag: "SP", createdByUserId: "u1" },
      { spaceId: "space-2", cnpj: "12345678000195", tag: "VIP", createdByUserId: "u2" },
    ]);

    const removed = await removeDescobertaTag(db, "space-1", {
      cnpj: "12.345.678/0001-95",
      tag: "VIP",
    });
    expect(removed).toEqual({ removed: 1 });

    expect(await listDescobertaTags(db, "space-1")).toEqual({
      tagsByCnpj: { "12345678000195": ["SP"] },
      availableTags: ["SP"],
    });
    expect(await listDescobertaTags(db, "space-2")).toEqual({
      tagsByCnpj: { "12345678000195": ["VIP"] },
      availableTags: ["VIP"],
    });
  });

  it("lists the workspace's tags with their counts and the companies of one tag, by name", async () => {
    const rows = [
      { spaceId: "space-1", cnpj: "11111111000111", tag: "VIP", createdAt: 3 },
      { spaceId: "space-1", cnpj: "22222222000122", tag: "VIP", createdAt: 2 },
      { spaceId: "space-1", cnpj: "33333333000133", tag: "SP", createdAt: 1 },
      { spaceId: "space-2", cnpj: "44444444000144", tag: "Outro", createdAt: 9 },
    ];
    const db = {
      descobertaCompanyTag: {
        groupBy: async (args: { where: { spaceId: string } }) => {
          const counts = new Map<string, number>();
          for (const row of rows.filter((r) => r.spaceId === args.where.spaceId)) {
            counts.set(row.tag, (counts.get(row.tag) ?? 0) + 1);
          }
          return [...counts]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([tag, count]) => ({ tag, _count: { _all: count } }));
        },
        findMany: async (args: { where: { spaceId: string; tag: string } }) =>
          rows
            .filter((r) => r.spaceId === args.where.spaceId && r.tag === args.where.tag)
            .sort((a, b) => b.createdAt - a.createdAt)
            .map((r) => ({ cnpj: r.cnpj })),
      },
      $queryRaw: async () => [
        {
          cnpj: "11111111000111",
          tradeName: "Alfa",
          legalName: "ALFA LTDA",
          state: "SP",
          cityName: "SAO PAULO",
        },
        {
          cnpj: "22222222000122",
          tradeName: null,
          legalName: "BETA SA",
          state: "RJ",
          cityName: "NITEROI",
        },
      ],
    } as never;

    const first = await listTaggedDescobertaCompanies(db, "space-1");
    expect(first.tags).toEqual([
      { tag: "SP", count: 1 },
      { tag: "VIP", count: 2 },
    ]);
    // With no tag asked for, the first one's companies come along.
    expect(first.companies.map((c) => c.cnpj)).toEqual(["33333333000133"]);
    expect(first.companies[0]?.name).toBe("33333333000133");

    const vip = await listTaggedDescobertaCompanies(db, "space-1", "VIP");
    expect(vip.companies).toEqual([
      { cnpj: "11111111000111", name: "Alfa", city: "SAO PAULO", state: "SP" },
      { cnpj: "22222222000122", name: "BETA SA", city: "NITEROI", state: "RJ" },
    ]);
    // Another workspace's tags never show.
    expect(vip.tags.map((t) => t.tag)).not.toContain("Outro");
  });

  it("enables row-level security in the migration and registers DescobertaCompanyTag", () => {
    expect(ROW_SECURITY_MODELS.has("DescobertaCompanyTag")).toBe(true);
    const sql = readFileSync(
      resolve(
        import.meta.dirname,
        "../prisma/migrations/20270116001900_descoberta_company_tags/migration.sql",
      ),
      "utf8",
    );
    expect(sql).toContain('ALTER TABLE "descoberta_company_tags" ENABLE ROW LEVEL SECURITY;');
    expect(sql).toContain("descoberta_company_tags_tenant");
    expect(sql).toContain("descoberta_company_tags_system");
  });
});
