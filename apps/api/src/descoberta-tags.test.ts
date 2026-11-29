import type { Actor } from "@althius/contracts";
import { createRouterClient } from "@orpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "owner@example.test",
  isDeploymentOwner: false,
};

function setup() {
  const tagRows: Array<{
    spaceId: string;
    cnpj: string;
    tag: string;
    createdByUserId: string | null;
  }> = [];

  const prisma = {
    descobertaCompanyTag: {
      findMany: vi.fn(
        async (args: {
          where: { spaceId: string; cnpj?: { in: string[] } };
          distinct?: string[];
        }) => {
          let filtered = tagRows.filter((row) => row.spaceId === args.where.spaceId);
          if (args.where.cnpj?.in) {
            const wanted = new Set(args.where.cnpj.in);
            filtered = filtered.filter((row) => wanted.has(row.cnpj));
          }
          if (args.distinct?.includes("tag")) {
            return [...new Set(filtered.map((r) => r.tag))].sort().map((tag) => ({ tag }));
          }
          return filtered.map((r) => ({ cnpj: r.cnpj, tag: r.tag }));
        },
      ),
      createMany: vi.fn(
        async (args: {
          data: Array<{
            spaceId: string;
            cnpj: string;
            tag: string;
            createdByUserId: string | null;
          }>;
        }) => {
          let count = 0;
          for (const item of args.data) {
            if (
              tagRows.some(
                (r) => r.spaceId === item.spaceId && r.cnpj === item.cnpj && r.tag === item.tag,
              )
            ) {
              continue;
            }
            tagRows.push(item);
            count += 1;
          }
          return { count };
        },
      ),
      deleteMany: vi.fn(async (args: { where: { spaceId: string; cnpj: string; tag: string } }) => {
        let count = 0;
        for (let i = tagRows.length - 1; i >= 0; i -= 1) {
          const row = tagRows[i]!;
          if (
            row.spaceId === args.where.spaceId &&
            row.cnpj === args.where.cnpj &&
            row.tag === args.where.tag
          ) {
            tagRows.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      }),
    },
  };

  const accountEvents = { notify: vi.fn(async () => {}), follow: vi.fn() };
  const client = createRouterClient(
    createRouter({
      prisma,
      env: { webOrigin: "https://app.test", adminEmails: ["owner@example.test"] },
      accountEvents,
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  return { client, prisma, accountEvents };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("descoberta server-side tags endpoints", () => {
  it("adds, lists, and removes workspace-scoped company tags on the server", async () => {
    const { client } = setup();
    const added = await client.descoberta.addTag({
      cnpjs: ["12.345.678/0001-95", "98.765.432/0001-00"],
      tag: "Quente",
    });
    expect(added).toEqual({ added: 2 });

    const listed = await client.descoberta.listTags({ cnpjs: ["12345678000195"] });
    expect(listed).toEqual({
      tagsByCnpj: { "12345678000195": ["Quente"] },
      availableTags: ["Quente"],
    });

    const removed = await client.descoberta.removeTag({
      cnpj: "12.345.678/0001-95",
      tag: "Quente",
    });
    expect(removed).toEqual({ removed: 1 });

    const after = await client.descoberta.listTags({ cnpjs: ["12345678000195"] });
    expect(after).toEqual({
      tagsByCnpj: {},
      availableTags: ["Quente"],
    });
  });
});
