import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contactInclude, listAccountRows, toAccountDto, toContactDto } from "./accounts.js";
import { createInteraction, listInteractionRows } from "./accounts-interactions.js";
import type { PrismaClient } from "./client.js";
import { createDb } from "./client.js";
import { addContactHandle, removeContactHandle } from "./contact-handles.js";
import { asSystem, runAsTenant } from "./row-security.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && databaseUrl ? describe.sequential : describe.skip;

describePostgres("account interactions (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const organizationId = `int-organization-${suffix}`;
  const spaceA = `int-space-a-${suffix}`;
  const spaceB = `int-space-b-${suffix}`;
  const userId = `int-user-${suffix}`;
  const tenantA = { spaceId: spaceA, userId };
  const tenantB = { spaceId: spaceB, userId };
  let prisma: PrismaClient;
  let fixtures: PrismaClient;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    fixtures = asSystem(prisma);
    close = async () => {
      await prisma.$disconnect();
      await db.pool.end();
    };
    await fixtures.user.create({
      data: { id: userId, name: "Interactions tester", email: `${userId}@example.test` },
    });
    await fixtures.organization.create({
      data: { id: organizationId, name: "Int Org", slug: organizationId, createdAt: new Date() },
    });
    for (const id of [spaceA, spaceB]) {
      await fixtures.space.create({ data: { id, organizationId, name: id } });
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    await fixtures.organization.deleteMany({ where: { id: organizationId } });
    await fixtures.user.delete({ where: { id: userId } });
    await close();
  });

  it("hides interactions from another space", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Hidden", domain: "hidden-int.example" },
    });
    await fixtures.targetInteraction.create({
      data: { spaceId: spaceA, accountId: account.id, kind: "call" },
    });
    const asB = await runAsTenant(tenantB, () => prisma.targetInteraction.count());
    expect(asB).toBe(0);
    const listedByB = await runAsTenant(tenantB, () =>
      listInteractionRows(prisma, spaceB, account.id, userId),
    );
    expect(listedByB).toEqual([]);
  });

  it("derives the last contact from the newest interaction", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Derived", domain: "derived-int.example" },
    });
    const result = await runAsTenant(tenantA, async () => {
      await createInteraction(
        prisma,
        spaceA,
        { accountId: account.id, kind: "email_sent", occurredAt: "2026-10-01T00:00:00.000Z" },
        { createdByUserId: userId },
      );
      await createInteraction(
        prisma,
        spaceA,
        { accountId: account.id, kind: "call", occurredAt: "2026-10-20T00:00:00.000Z" },
        { createdByUserId: userId },
      );
      const [row] = await listAccountRows(prisma, spaceA, { q: "derived-int" }, 10);
      const listed = await listInteractionRows(prisma, spaceA, account.id, userId);
      return { dto: toAccountDto(row!, new Date("2026-10-31T00:00:00.000Z")), listed };
    });
    expect(result.dto.lastContactAt).toBe("2026-10-20T00:00:00.000Z");
    expect(result.listed.map((row) => row.kind)).toEqual(["call", "email_sent"]);
  });

  it("shows a conversation through someone's own account only to them and the assignee", async () => {
    const owner = `${userId}-owner`;
    const assignee = `${userId}-assignee`;
    const other = `${userId}-other`;
    for (const id of [owner, assignee, other]) {
      await fixtures.user.create({ data: { id, name: id, email: `${id}@example.test` } });
    }
    try {
      const account = await fixtures.targetAccount.create({
        data: {
          spaceId: spaceA,
          name: "Private",
          domain: "private-int.example",
          assignedUserId: assignee,
        },
      });
      await fixtures.targetInteraction.createMany({
        data: [
          {
            spaceId: spaceA,
            accountId: account.id,
            kind: "message_received",
            origin: "bridge",
            viaUserId: owner,
          },
          { spaceId: spaceA, accountId: account.id, kind: "call", origin: "manual" },
        ],
      });
      const kindsFor = async (viewer: string) =>
        (
          await runAsTenant({ spaceId: spaceA, userId: viewer }, () =>
            listInteractionRows(prisma, spaceA, account.id, viewer),
          )
        )
          .map((row) => row.kind)
          .sort();
      expect(await kindsFor(owner)).toEqual(["call", "message_received"]);
      expect(await kindsFor(assignee)).toEqual(["call", "message_received"]);
      expect(await kindsFor(other)).toEqual(["call"]);
    } finally {
      await fixtures.targetAccount.deleteMany({ where: { domain: "private-int.example" } });
      await fixtures.user.deleteMany({ where: { id: { in: [owner, assignee, other] } } });
    }
  });

  it("keeps a contact's other numbers to themselves and records the one a touch used", async () => {
    const account = await fixtures.targetAccount.create({
      data: { spaceId: spaceA, name: "Handles", domain: "handles-int.example" },
    });
    const contact = await fixtures.targetContact.create({
      data: { spaceId: spaceA, accountId: account.id, name: "Ana", phone: "(11) 98765-4321" },
    });
    const result = await runAsTenant(tenantA, async () => {
      const added = await addContactHandle(prisma, spaceA, {
        contactId: contact.id,
        kind: "phone",
        value: "(11) 3333-4444",
        label: "Comercial",
      });
      const touch = await createInteraction(
        prisma,
        spaceA,
        {
          accountId: account.id,
          contactId: contact.id,
          kind: "message_received",
          channel: "whatsapp",
          address: "1133334444",
        },
        { createdByUserId: userId, origin: "manual" },
      );
      const remembered = await createInteraction(
        prisma,
        spaceA,
        {
          accountId: account.id,
          contactId: contact.id,
          kind: "call",
          address: "(21) 99999-0000",
          rememberAddress: true,
        },
        { createdByUserId: userId, origin: "manual" },
      );
      const reloaded = await prisma.targetContact.findFirstOrThrow({
        where: { id: contact.id },
        include: contactInclude,
      });
      return { added, touch, remembered, dto: toContactDto(reloaded) };
    });
    expect(result.added.ok).toBe(true);
    expect(result.touch.ok && result.touch.value.address).toBe("(11) 3333-4444");
    expect(result.touch.ok && result.touch.value.origin).toBe("manual");
    expect(result.remembered.ok && result.remembered.value.address).toBe("(21) 99999-0000");
    expect(result.dto.handles?.map((handle) => [handle.value, handle.label])).toEqual([
      ["(11) 3333-4444", "Comercial"],
      ["(21) 99999-0000", null],
    ]);

    const seenByB = await runAsTenant(tenantB, () => prisma.targetContactHandle.count());
    expect(seenByB).toBe(0);
    const handleId = result.dto.handles?.[0]?.id ?? "";
    const removedByB = await runAsTenant(tenantB, () =>
      removeContactHandle(prisma, spaceB, { id: handleId }),
    );
    expect(removedByB.ok).toBe(false);
    const removed = await runAsTenant(tenantA, () =>
      removeContactHandle(prisma, spaceA, { id: handleId }),
    );
    expect(removed.ok && removed.value.handles?.map((handle) => handle.value)).toEqual([
      "(21) 99999-0000",
    ]);
  });
});
