import type { PrismaClient } from "@althius/db";

/**
 * A provider key the client connects once and every space of its organization uses: the person's private spaces and
 * the shared ones alike. Each key is still stored under the space where it was saved (its record id keeps the space,
 * so older rows keep working); reading looks at that space first, then at the other spaces of the same organization.
 */
export type OrganizationKeyDb = Pick<PrismaClient, "integrationProviderConfig"> &
  Partial<Pick<PrismaClient, "space">>;

export interface OrganizationKeyRow {
  id: string;
  ciphertext: string;
}

/** This space first, then the other spaces of its organization. */
export async function organizationSpaceIds(
  db: OrganizationKeyDb,
  spaceId: string,
): Promise<string[]> {
  const clean = spaceId.trim();
  if (!clean) throw new Error("spaceId is required");
  if (!db.space) return [clean];
  const rows = await db.space.findMany({
    where: { organization: { spaces: { some: { id: clean } } } },
    select: { id: true },
  });
  return [clean, ...rows.map((row) => row.id).filter((id) => id !== clean)];
}

/** The key for this space, or the one most recently saved in another space of the organization. */
export async function findOrganizationKey(
  db: OrganizationKeyDb,
  recordIdFor: (spaceId: string) => string,
  spaceId: string,
): Promise<OrganizationKeyRow | null> {
  const ids = (await organizationSpaceIds(db, spaceId)).map(recordIdFor);
  if (ids.length === 1) {
    const row = await db.integrationProviderConfig.findUnique({ where: { id: ids[0] as string } });
    return row ? { id: row.id, ciphertext: row.ciphertext } : null;
  }
  const rows = await db.integrationProviderConfig.findMany({
    where: { id: { in: ids } },
    select: { id: true, ciphertext: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
  });
  const own = rows.find((row) => row.id === ids[0]);
  const chosen = own ?? rows[0];
  return chosen ? { id: chosen.id, ciphertext: chosen.ciphertext } : null;
}

/** Saving a key replaces the one other spaces of the organization had, so there is one key per provider. */
export async function replaceOrganizationKey(
  db: OrganizationKeyDb,
  recordIdFor: (spaceId: string) => string,
  spaceId: string,
  ciphertext: string,
): Promise<void> {
  const ids = (await organizationSpaceIds(db, spaceId)).map(recordIdFor);
  const [id, ...others] = ids as [string, ...string[]];
  await db.integrationProviderConfig.upsert({
    where: { id },
    create: { id, ciphertext },
    update: { ciphertext },
  });
  if (others.length) {
    await db.integrationProviderConfig.deleteMany({ where: { id: { in: others } } });
  }
}

/** Disconnecting removes the key from every space of the organization. */
export async function removeOrganizationKey(
  db: OrganizationKeyDb,
  recordIdFor: (spaceId: string) => string,
  spaceId: string,
): Promise<void> {
  const ids = (await organizationSpaceIds(db, spaceId)).map(recordIdFor);
  await db.integrationProviderConfig.deleteMany({
    where: ids.length === 1 ? { id: ids[0] as string } : { id: { in: ids } },
  });
}
