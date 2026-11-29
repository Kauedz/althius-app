import type { PrismaClient } from "@althius/db";

/** The committee providers a workspace connects with its own key. */
export type CommitteeKeyApp = "treg" | "kipflow" | "speedio" | "lusha" | "tomba";
export const COMMITTEE_KEY_APPS: readonly CommitteeKeyApp[] = [
  "treg",
  "kipflow",
  "speedio",
  "lusha",
  "tomba",
];

type Db = Pick<PrismaClient, "integrationProviderConfig">;

/** Where each provider's key is kept: the marker for a rejected key sits beside it under this id. */
function keyRecordId(app: CommitteeKeyApp, spaceId: string): string {
  if (app === "treg") return `workspace-treg:${spaceId}`;
  if (app === "kipflow" || app === "speedio") return `workspace-${app}:${spaceId}`;
  return `workspace-direct-${app}:${spaceId}`;
}

const markerId = (app: CommitteeKeyApp, spaceId: string) => `rejected:${keyRecordId(app, spaceId)}`;

/** The providers whose saved key the service has turned away since it was saved. */
export async function rejectedCommitteeKeys(
  db: Db,
  spaceId: string,
): Promise<Set<CommitteeKeyApp>> {
  const rows = await db.integrationProviderConfig.findMany({
    where: { id: { in: COMMITTEE_KEY_APPS.map((app) => markerId(app, spaceId)) } },
    select: { id: true },
  });
  const found = new Set(rows.map((row) => row.id));
  return new Set(COMMITTEE_KEY_APPS.filter((app) => found.has(markerId(app, spaceId))));
}

/** Notes that the service turned a key away, or clears the note once the key is saved again or removed. */
export async function setCommitteeKeyRejected(
  db: Db,
  app: CommitteeKeyApp,
  spaceId: string,
  rejected: boolean,
): Promise<void> {
  const id = markerId(app, spaceId);
  if (rejected) {
    await db.integrationProviderConfig.upsert({
      where: { id },
      create: { id, ciphertext: "rejected" },
      update: {},
    });
  } else {
    await db.integrationProviderConfig.deleteMany({ where: { id } });
  }
}

/** A fetch that tells `onRejected` when the service answers 401 or 403, the way a turned-away key does. */
export function watchKeyRejections(
  base: typeof fetch | undefined,
  onRejected: () => void,
): typeof fetch {
  const inner = base ?? fetch;
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const response = await inner(input, init);
    if (response.status === 401 || response.status === 403) onRejected();
    return response;
  }) as typeof fetch;
}
