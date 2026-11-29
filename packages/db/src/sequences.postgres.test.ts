import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "./client.js";
import { createDb } from "./client.js";
import { asSystem, runAsTenant } from "./row-security.js";
import {
  approveSequence,
  createSequence,
  endSequence,
  getSequenceRow,
  listSequenceRows,
  pauseSequence,
  updateSequence,
} from "./sequences.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && databaseUrl ? describe.sequential : describe.skip;

describePostgres("sequences (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const organizationId = `seq-organization-${suffix}`;
  const spaceA = `seq-space-a-${suffix}`;
  const spaceB = `seq-space-b-${suffix}`;
  const userId = `seq-user-${suffix}`;
  const tenantA = { spaceId: spaceA, userId };
  const tenantB = { spaceId: spaceB, userId };
  const steps = [
    { channel: "email" as const, title: "Intro", subject: "Hello", body: "Hi there", delayDays: 0 },
    { channel: "linkedin" as const, title: "Nudge", body: "Saw your post", delayDays: 3 },
  ];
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
      data: { id: userId, name: "Sequences tester", email: `${userId}@example.test` },
    });
    await fixtures.organization.create({
      data: { id: organizationId, name: "Seq Org", slug: organizationId, createdAt: new Date() },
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

  it("hides a sequence and its steps from another space", async () => {
    const account = await fixtures.targetAccount.create({
      data: {
        spaceId: spaceA,
        name: "Hidden",
        domain: "hidden-seq.example",
        contacts: {
          create: { spaceId: spaceA, name: "Ana", email: "ana@" + "hidden-seq.example" },
        },
      },
    });
    const created = await runAsTenant(tenantA, () =>
      createSequence(
        prisma,
        spaceA,
        { accountId: account.id, name: "Hidden", steps },
        {
          createdByUserId: userId,
        },
      ),
    );
    expect(created.ok).toBe(true);
    const seen = await runAsTenant(tenantB, async () => ({
      sequences: await prisma.targetSequence.count(),
      steps: await prisma.targetSequenceStep.count(),
      listed: await listSequenceRows(prisma, spaceB, {}),
    }));
    expect(seen).toEqual({ sequences: 0, steps: 0, listed: [] });
  });

  it("refuses an account nobody can be reached on, until a number is known to be on WhatsApp", async () => {
    const account = await fixtures.targetAccount.create({
      data: {
        spaceId: spaceA,
        name: "Silent",
        domain: "silent-seq.example",
        contacts: { create: { spaceId: spaceA, name: "Rui", phone: "+55 11 98765-4321" } },
      },
      include: { contacts: true },
    });
    const input = { accountId: account.id, name: "Silent", steps };
    const attempt = () =>
      runAsTenant(tenantA, () =>
        createSequence(prisma, spaceA, input, { createdByUserId: userId }),
      );
    const refused = await attempt();
    expect(refused).toEqual({
      ok: false,
      error:
        "No contact of this account has an e-mail, a LinkedIn profile or a WhatsApp number known to be valid.",
    });
    await fixtures.targetContact.update({
      where: { id: account.contacts[0]!.id },
      data: { whatsappStatus: "valid" },
    });
    expect((await attempt()).ok).toBe(true);
  });

  it("asks for a validated number before a WhatsApp step goes to a contact", async () => {
    const account = await fixtures.targetAccount.create({
      data: {
        spaceId: spaceA,
        name: "Zap",
        domain: "zap-seq.example",
        contacts: {
          create: {
            spaceId: spaceA,
            name: "Lia",
            email: "lia@zap-seq.example",
            phone: "+55 11 91234-5678",
          },
        },
      },
      include: { contacts: true },
    });
    const contactId = account.contacts[0]!.id;
    const input = {
      accountId: account.id,
      name: "Zap",
      steps: [{ channel: "whatsapp" as const, contactId, title: "Oi", body: "Oi!", delayDays: 0 }],
    };
    const attempt = () =>
      runAsTenant(tenantA, () =>
        createSequence(prisma, spaceA, input, { createdByUserId: userId }),
      );
    expect(await attempt()).toEqual({
      ok: false,
      error: "That contact's WhatsApp number has not been validated yet.",
    });
    await fixtures.targetContact.update({
      where: { id: contactId },
      data: { whatsappStatus: "valid" },
    });
    expect((await attempt()).ok).toBe(true);
  });

  it("lets an account have several sequences and numbers the steps in order", async () => {
    const account = await fixtures.targetAccount.create({
      data: {
        spaceId: spaceA,
        name: "One",
        domain: "one-seq.example",
        contacts: { create: { spaceId: spaceA, name: "Ana", email: "ana@" + "one-seq.example" } },
      },
    });
    const [first, second] = await runAsTenant(tenantA, async () => [
      await createSequence(
        prisma,
        spaceA,
        { accountId: account.id, name: "A", steps },
        {
          createdByUserId: userId,
        },
      ),
      await createSequence(
        prisma,
        spaceA,
        { accountId: account.id, name: "B", steps },
        {
          createdByUserId: userId,
        },
      ),
    ]);
    expect(first?.ok).toBe(true);
    expect(second?.ok).toBe(true);
    if (!first?.ok) throw new Error("first sequence missing");
    expect(first.value.steps.map((step) => [step.order, step.delayDays])).toEqual([
      [1, 0],
      [2, 3],
    ]);
  });

  it("approves once, pauses, and does not approve again", async () => {
    const account = await fixtures.targetAccount.create({
      data: {
        spaceId: spaceA,
        name: "Flow",
        domain: "flow-seq.example",
        contacts: { create: { spaceId: spaceA, name: "Ana", email: "ana@" + "flow-seq.example" } },
      },
    });
    const result = await runAsTenant(tenantA, async () => {
      const created = await createSequence(
        prisma,
        spaceA,
        { accountId: account.id, name: "F", steps },
        {
          createdByUserId: userId,
        },
      );
      if (!created.ok) throw new Error(created.error);
      const approved = await approveSequence(prisma, spaceA, created.value.id, userId);
      const again = await approveSequence(prisma, spaceA, created.value.id, userId);
      const paused = await pauseSequence(prisma, spaceA, created.value.id);
      return {
        approved,
        again,
        paused,
        row: await getSequenceRow(prisma, spaceA, created.value.id),
      };
    });
    expect(result.approved).toMatchObject({ ok: true, value: { status: "active" } });
    expect(result.approved.ok && result.approved.value.approvedByUserId).toBe(userId);
    expect(result.again).toEqual({ ok: false, error: "Only a proposed sequence can be approved." });
    expect(result.paused).toMatchObject({
      ok: true,
      value: { status: "paused", pauseReason: "manual" },
    });
  });

  it("goes with its account", async () => {
    const account = await fixtures.targetAccount.create({
      data: {
        spaceId: spaceA,
        name: "Gone",
        domain: "gone-seq.example",
        contacts: { create: { spaceId: spaceA, name: "Ana", email: "ana@" + "gone-seq.example" } },
      },
    });
    await runAsTenant(tenantA, () =>
      createSequence(
        prisma,
        spaceA,
        { accountId: account.id, name: "G", steps },
        { createdByUserId: userId },
      ),
    );
    const ofAccount = { sequence: { accountId: account.id } };
    expect(await fixtures.targetSequenceStep.count({ where: ofAccount })).toBe(2);
    await fixtures.targetAccount.delete({ where: { id: account.id } });
    expect(await fixtures.targetSequence.count({ where: { accountId: account.id } })).toBe(0);
    expect(await fixtures.targetSequenceStep.count({ where: ofAccount })).toBe(0);
  });

  it("replaces the steps in order, allows editing pending steps while active, and refuses once ended", async () => {
    const account = await fixtures.targetAccount.create({
      data: {
        spaceId: spaceA,
        name: "Edit",
        domain: "edit-seq.example",
        contacts: { create: { spaceId: spaceA, name: "Ana", email: "ana@" + "edit-seq.example" } },
      },
    });
    const result = await runAsTenant(tenantA, async () => {
      const created = await createSequence(
        prisma,
        spaceA,
        { accountId: account.id, name: "E", steps },
        { createdByUserId: userId },
      );
      if (!created.ok) throw new Error(created.error);
      const edited = await updateSequence(prisma, spaceA, {
        id: created.value.id,
        name: "Edited",
        steps: [
          { channel: "email", title: "One", subject: "S", body: "B1", delayDays: 0 },
          { channel: "whatsapp", title: "Two", body: "B2", delayDays: 1 },
          { channel: "linkedin", title: "Three", body: "B3", delayDays: 2 },
        ],
      });
      await approveSequence(prisma, spaceA, created.value.id, userId);
      const afterApproval = await updateSequence(prisma, spaceA, {
        id: created.value.id,
        name: "Updated while active",
        steps: [
          {
            channel: "email",
            title: "One (revised)",
            subject: "S",
            body: "B1 revised",
            delayDays: 0,
          },
          { channel: "whatsapp", title: "Two", body: "B2", delayDays: 1 },
        ],
      });
      await endSequence(prisma, spaceA, created.value.id);
      const afterEnd = await updateSequence(prisma, spaceA, {
        id: created.value.id,
        name: "Too late",
      });
      return { edited, afterApproval, afterEnd };
    });
    expect(result.edited.ok && result.edited.value.name).toBe("Edited");
    expect(
      result.edited.ok && result.edited.value.steps.map((step) => [step.order, step.title]),
    ).toEqual([
      [1, "One"],
      [2, "Two"],
      [3, "Three"],
    ]);
    expect(result.afterApproval.ok && result.afterApproval.value.name).toBe("Updated while active");
    expect(result.afterApproval.ok && result.afterApproval.value.steps[0]?.title).toBe(
      "One (revised)",
    );
    expect(result.afterEnd).toEqual({
      ok: false,
      error: "This sequence already ended.",
    });
  });
});
