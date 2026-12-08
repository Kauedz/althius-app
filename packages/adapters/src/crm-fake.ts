// An in-memory CRM and an in-memory slice of the database, for tests that exercise how the product reads a CRM without
// any real one: nothing here touches the network or a database.
import type { CrmCompany, CrmNote, CrmPage, CrmProvider } from "@althius/adapter-kit";
import { normalizeDomain } from "@althius/contracts";
import { CrmUnavailable } from "./composio-crm-provider.js";

export const crmCompany = (
  overrides: Partial<CrmCompany> & { externalId: string },
): CrmCompany => ({
  name: "Empresa Exemplo",
  website: null,
  cnpj: null,
  sector: null,
  stage: null,
  url: null,
  ownerEmail: null,
  ...overrides,
});

/** A CRM holding the companies and notes given. `down` makes every call fail as a CRM that does not answer. */
export function fakeCrm(
  companies: CrmCompany[],
  options: { notes?: Record<string, CrmNote[]>; pageSize?: number } = {},
) {
  const state = { companies: [...companies], down: false, calls: [] as string[] };
  const guard = (call: string) => {
    state.calls.push(call);
    if (state.down) throw new CrmUnavailable("down");
  };
  const page = <T>(items: T[], cursor: string | null | undefined, limit: number): CrmPage<T> => {
    const size = Math.min(limit, options.pageSize ?? limit);
    const start = cursor ? Number(cursor) : 0;
    const slice = items.slice(start, start + size);
    return { items: slice, next: start + size < items.length ? String(start + size) : null };
  };
  const provider: CrmProvider = {
    provider: "hubspot",
    label: "HubSpot",
    async find({ domain, name }) {
      guard("find");
      return state.companies.filter((company) =>
        domain
          ? company.website && normalizeDomain(company.website) === domain
          : name
            ? company.name.toLowerCase().includes(name.toLowerCase())
            : false,
      );
    },
    async get(externalId) {
      guard("get");
      return state.companies.find((company) => company.externalId === externalId) ?? null;
    },
    async list({ cursor, limit }) {
      guard("list");
      return page(state.companies, cursor, limit);
    },
    async notes(externalId, { cursor, limit }) {
      guard("notes");
      return page(options.notes?.[externalId] ?? [], cursor, limit);
    },
  };
  return { provider, state };
}

type Row = Record<string, unknown>;

/** Whether a row fits a Prisma-style filter: the few shapes the CRM code uses, and no more. */
function fits(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, want]) => {
    if (key === "OR") return (want as Row[]).some((branch) => fits(row, branch));
    if (key === "NOT") return !fits(row, want as Row);
    const have = row[key];
    if (want !== null && typeof want === "object" && !(want instanceof Date)) {
      const filter = want as Row;
      if ("in" in filter) return (filter.in as unknown[]).includes(have);
      if ("notIn" in filter) return !(filter.notIn as unknown[]).includes(have);
      if ("not" in filter) return have !== filter.not;
      if ("lt" in filter) return have instanceof Date && have < (filter.lt as Date);
      if ("equals" in filter) {
        return String(have).toLowerCase() === String(filter.equals).toLowerCase();
      }
      return false;
    }
    return have === want;
  });
}

const compare = (a: unknown, b: unknown) => {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  return a < b ? -1 : 1;
};

function table(rows: Row[], nextId: () => string) {
  const find = (args: { where?: Row; orderBy?: unknown; take?: number } = {}) => {
    let found = rows.filter((row) => fits(row, args.where));
    const order = (Array.isArray(args.orderBy) ? args.orderBy[0] : args.orderBy) as
      | Record<string, unknown>
      | undefined;
    if (order) {
      const [field, direction] = Object.entries(order)[0] ?? [];
      const dir =
        (typeof direction === "object" ? (direction as Row).sort : direction) === "desc" ? -1 : 1;
      if (field) found = [...found].sort((a, b) => dir * compare(a[field], b[field]));
    }
    return args.take ? found.slice(0, args.take) : found;
  };
  return {
    rows,
    findMany: async (args?: { where?: Row; orderBy?: unknown; take?: number }) =>
      find(args).map((row) => ({ ...row })),
    findFirst: async (args?: { where?: Row; orderBy?: unknown }) => {
      const row = find(args)[0];
      return row ? { ...row } : null;
    },
    create: async ({ data }: { data: Row }) => {
      const row = { id: nextId(), createdAt: new Date(0), updatedAt: new Date(0), ...data };
      rows.push(row);
      return { ...row };
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const hit = rows.filter((row) => fits(row, where));
      for (const row of hit) Object.assign(row, data);
      return { count: hit.length };
    },
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const row = rows.find((entry) => fits(entry, where));
      if (!row) throw new Error("not found");
      Object.assign(row, data);
      return { ...row };
    },
    deleteMany: async ({ where }: { where: Row }) => {
      const keep = rows.filter((row) => !fits(row, where));
      const count = rows.length - keep.length;
      rows.splice(0, rows.length, ...keep);
      return { count };
    },
  };
}

/** The tables the CRM code reads and writes, empty and in memory. */
export function fakeCrmDb(seed: { accounts?: Row[]; connections?: Row[] } = {}) {
  let counter = 0;
  const nextId = () => `id-${++counter}`;
  const targetAccount = table(
    (seed.accounts ?? []).map((row) => ({
      stage: "discovery",
      archivedAt: null,
      crmCheckedAt: null,
      receitaCheckedAt: null,
      crmName: null,
      crmUrl: null,
      sentToCrmAt: null,
      domain: null,
      legalIdentifier: null,
      segment: null,
      ...row,
    })),
    nextId,
  );
  const accountCrmLink = table([], nextId);
  const accountNote = table([], nextId);
  const connection = table(seed.connections ?? [], nextId);
  return {
    targetAccount,
    accountNote: {
      ...accountNote,
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: {
          accountId_provider_externalId: {
            accountId: string;
            provider: string;
            externalId: string;
          };
        };
        create: Row;
        update: Row;
      }) => {
        const key = where.accountId_provider_externalId;
        const row = accountNote.rows.find(
          (entry) =>
            entry.accountId === key.accountId &&
            entry.provider === key.provider &&
            entry.externalId === key.externalId,
        );
        if (row) return Object.assign(row, update);
        return accountNote.create({ data: create });
      },
    },
    connection,
    accountCrmLink: {
      ...accountCrmLink,
      findUnique: async ({
        where,
      }: {
        where: { accountId_provider: { accountId: string; provider: string } };
      }) => {
        const key = where.accountId_provider;
        const row = accountCrmLink.rows.find(
          (entry) => entry.accountId === key.accountId && entry.provider === key.provider,
        );
        return row ? { ...row } : null;
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { accountId_provider: { accountId: string; provider: string } };
        create: Row;
        update: Row;
      }) => {
        const key = where.accountId_provider;
        const row = accountCrmLink.rows.find(
          (entry) => entry.accountId === key.accountId && entry.provider === key.provider,
        );
        if (row) return Object.assign(row, update);
        return accountCrmLink.create({ data: { notesSyncedAt: null, ...create } });
      },
    },
    all: { accounts: targetAccount.rows, links: accountCrmLink.rows, notes: accountNote.rows },
  };
}
