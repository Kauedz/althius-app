import type { ProfilePhotoProvider } from "@althius/adapters";
import { claimContactPhotoLookup, type PrismaClient, setContactPhoto } from "@althius/db";

type PhotoDeps = {
  prisma: Pick<PrismaClient, "targetContact">;
  profilePhotos?: ProfilePhotoProvider | undefined;
  accountEvents: { notify(spaceId: string): unknown };
};

/** One lookup is a few seconds of network, so a screen full of contacts is not looked up all at once. */
const MAX_LOOKUPS = 10;

/**
 * Finds the pictures of the contacts that have a LinkedIn profile and no photo yet. Each lookup is claimed in
 * Postgres first, so several instances never ask for the same person. A failure is left for the next day's
 * retry: the person just keeps their initials.
 */
export async function ensureContactPhotos(
  deps: PhotoDeps,
  spaceId: string,
  contacts: readonly { id: string; linkedinUrl: string | null; photo?: string | null }[],
  now = new Date(),
): Promise<void> {
  const provider = deps.profilePhotos;
  if (!provider) return;
  const wanted = contacts.filter((contact) => contact.linkedinUrl && !contact.photo);
  await Promise.all(
    wanted.slice(0, MAX_LOOKUPS).map(async (contact) => {
      try {
        const profile = await claimContactPhotoLookup(deps.prisma, spaceId, contact.id, now);
        if (!profile) return;
        const photo = await provider.lookup(profile);
        if (!photo) return;
        await setContactPhoto(deps.prisma, spaceId, contact.id, photo);
        await deps.accountEvents.notify(spaceId);
      } catch {
        // The claim already holds this contact back for a day.
      }
    }),
  );
}
