import { DESCOBERTA_TAG_MAX_LENGTH } from "@althius/contracts";
import type { PrismaClient } from "./client.js";

type TagDb = Pick<PrismaClient, "descobertaCompanyTag">;
type TaggedDb = Pick<PrismaClient, "descobertaCompanyTag" | "$queryRaw">;

const MAX_TAGGED_COMPANIES = 200;

const MAX_LISTED_TAG_ROWS = 5_000;

function normalizeCnpj14(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  return digits.length === 14 ? digits : null;
}

/**
 * Lists server-persisted Descoberta company tags for a workspace. When `cnpjs` is provided,
 * `tagsByCnpj` is scoped to those CNPJs while `availableTags` still spans the whole workspace.
 */
export async function listDescobertaTags(
  db: TagDb,
  spaceId: string,
  cnpjs?: readonly string[],
): Promise<{ tagsByCnpj: Record<string, string[]>; availableTags: string[] }> {
  const normalizedCnpjs = cnpjs
    ? [...new Set(cnpjs.map(normalizeCnpj14).filter((value): value is string => value !== null))]
    : undefined;

  const [rows, distinctTags] = await Promise.all([
    normalizedCnpjs && normalizedCnpjs.length === 0
      ? Promise.resolve([])
      : db.descobertaCompanyTag.findMany({
          where: {
            spaceId,
            ...(normalizedCnpjs ? { cnpj: { in: normalizedCnpjs } } : {}),
          },
          select: { cnpj: true, tag: true },
          orderBy: [{ cnpj: "asc" }, { tag: "asc" }],
          take: MAX_LISTED_TAG_ROWS,
        }),
    db.descobertaCompanyTag.findMany({
      where: { spaceId },
      select: { tag: true },
      distinct: ["tag"],
      orderBy: { tag: "asc" },
      take: 500,
    }),
  ]);

  const tagsByCnpj: Record<string, string[]> = {};
  for (const row of rows) {
    const list = tagsByCnpj[row.cnpj] ?? [];
    list.push(row.tag);
    tagsByCnpj[row.cnpj] = list;
  }

  return {
    tagsByCnpj,
    availableTags: distinctTags.map((row) => row.tag),
  };
}

/** Applies one tag to up to 200 companies in the workspace, skipping duplicates idempotently. */
export async function addDescobertaTag(
  db: TagDb,
  spaceId: string,
  input: { cnpjs: readonly string[]; tag: string; userId?: string | null },
): Promise<{ added: number }> {
  const tag = input.tag.trim().slice(0, DESCOBERTA_TAG_MAX_LENGTH);
  if (!tag) return { added: 0 };
  const cnpjs = [
    ...new Set(input.cnpjs.map(normalizeCnpj14).filter((value): value is string => value !== null)),
  ];
  if (cnpjs.length === 0) return { added: 0 };
  const result = await db.descobertaCompanyTag.createMany({
    data: cnpjs.map((cnpj) => ({
      spaceId,
      cnpj,
      tag,
      createdByUserId: input.userId ?? null,
    })),
    skipDuplicates: true,
  });
  return { added: result.count };
}

/** Removes one tag from a single company in the workspace. */
export async function removeDescobertaTag(
  db: TagDb,
  spaceId: string,
  input: { cnpj: string; tag: string },
): Promise<{ removed: number }> {
  const cnpj = normalizeCnpj14(input.cnpj);
  const tag = input.tag.trim().slice(0, DESCOBERTA_TAG_MAX_LENGTH);
  if (!cnpj || !tag) return { removed: 0 };
  const result = await db.descobertaCompanyTag.deleteMany({
    where: { spaceId, cnpj, tag },
  });
  return { removed: result.count };
}

/**
 * The workspace's tags with how many companies each holds, and the most recently tagged companies of one tag (the
 * first when none is asked for), with a name and place read by primary key.
 */
export async function listTaggedDescobertaCompanies(
  db: TaggedDb,
  spaceId: string,
  tag?: string,
): Promise<{
  tags: { tag: string; count: number }[];
  companies: { cnpj: string; name: string; city: string; state: string }[];
}> {
  const groups = await db.descobertaCompanyTag.groupBy({
    by: ["tag"],
    where: { spaceId },
    _count: { _all: true },
    orderBy: { tag: "asc" },
    take: 500,
  });
  const tags = groups.map((group) => ({ tag: group.tag, count: group._count._all }));
  // With no tag asked for, the first one's companies come with the list, so a sheet opens on something.
  const wanted = tag?.trim().slice(0, DESCOBERTA_TAG_MAX_LENGTH) || tags[0]?.tag;
  const tagged = wanted
    ? await db.descobertaCompanyTag.findMany({
        where: { spaceId, tag: wanted },
        select: { cnpj: true },
        orderBy: { createdAt: "desc" },
        take: MAX_TAGGED_COMPANIES,
      })
    : [];
  const cnpjs = tagged.map((row) => row.cnpj);
  if (cnpjs.length === 0) return { tags, companies: [] };

  const rows = await db.$queryRaw<
    {
      cnpj: string;
      tradeName: string | null;
      legalName: string | null;
      state: string;
      cityName: string | null;
    }[]
  >`
    SELECT e."cnpj", e."tradeName", c."legalName", e."state", ci."name" AS "cityName"
    FROM "cnpj_establishments" e
    LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
    LEFT JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
    WHERE e."cnpj" = ANY(${cnpjs}::text[])`;
  const byCnpj = new Map(rows.map((row) => [row.cnpj, row]));
  // Keeps the order they were tagged in; a company the base no longer lists still shows by its CNPJ.
  const companies = cnpjs.map((cnpj) => {
    const row = byCnpj.get(cnpj);
    return {
      cnpj,
      name: row?.tradeName?.trim() || row?.legalName?.trim() || cnpj,
      city: row?.cityName ?? "",
      state: row?.state ?? "",
    };
  });
  return { tags, companies };
}
