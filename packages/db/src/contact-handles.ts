import type {
  AddContactHandleInput,
  ContactHandleKind,
  RemoveContactHandleInput,
} from "@althius/contracts";
import { addressKey, isUsableAddress } from "@althius/contracts";
import { type AccountOpResult, type ContactWithAccount, contactInclude } from "./accounts.js";
import type { PrismaClient } from "./client.js";

const CONTACT_NOT_FOUND = "Contact not found.";

const NOT_USABLE: Record<ContactHandleKind, string> = {
  phone: "That is not a phone number.",
  email: "That is not an e-mail address.",
  linkedin: "That is not a LinkedIn profile.",
  instagram: "That is not an Instagram handle.",
};

/** The addresses of a contact: its primary e-mail, phone and LinkedIn, then its other handles. */
export type ContactAddresses = {
  email: string | null;
  phone: string | null;
  linkedinUrl: string | null;
  handles?: { kind: string; value: string }[];
};

export const contactAddressesSelect = {
  email: true,
  phone: true,
  linkedinUrl: true,
  handles: { select: { kind: true, value: true } },
} as const;

/**
 * The contact's own way of writing an address of that kind, when the address is one of theirs. A number typed as
 * 11987654321 finds the +55 (11) 98765-4321 the contact has, and the stored form is what comes back.
 */
export function findContactAddress(
  contact: ContactAddresses,
  kind: ContactHandleKind,
  value: string,
): string | null {
  const primary =
    kind === "email" ? contact.email : kind === "phone" ? contact.phone : contact.linkedinUrl;
  const key = addressKey(kind, value);
  const known = [
    ...(primary ? [primary] : []),
    ...(contact.handles ?? [])
      .filter((handle) => handle.kind === kind)
      .map((handle) => handle.value),
  ];
  return known.find((candidate) => addressKey(kind, candidate) === key) ?? null;
}

type HandlePrisma = Pick<PrismaClient, "targetContact" | "targetContactHandle">;

/**
 * Adds one more phone, e-mail or profile to a contact of the space. An address the contact already has, as its primary
 * or as another handle, is left as it is, so adding it twice changes nothing.
 */
export async function addContactHandle(
  prisma: HandlePrisma,
  spaceId: string,
  input: AddContactHandleInput,
): Promise<AccountOpResult<ContactWithAccount>> {
  const value = input.kind === "email" ? input.value.trim().toLowerCase() : input.value.trim();
  if (!isUsableAddress(input.kind, value)) return { ok: false, error: NOT_USABLE[input.kind] };
  const contact = await prisma.targetContact.findFirst({
    where: { id: input.contactId, spaceId },
    select: { id: true, ...contactAddressesSelect },
  });
  if (!contact) return { ok: false, error: CONTACT_NOT_FOUND };
  if (!findContactAddress(contact, input.kind, value)) {
    await saveHandle(
      prisma,
      spaceId,
      contact.id,
      input.kind,
      value,
      input.label || null,
      contact.handles.length,
    );
    if (input.kind === "linkedin" && !contact.linkedinUrl) {
      await prisma.targetContact.updateMany({
        where: { id: contact.id, spaceId },
        data: { linkedinUrl: value, photoCheckedAt: null },
      });
    }
  }
  return reloadContact(prisma, spaceId, contact.id);
}

/** Writes the handle row; a twin that a concurrent request just wrote is the same address, so it is not an error. */
export async function saveHandle(
  prisma: Pick<PrismaClient, "targetContactHandle">,
  spaceId: string,
  contactId: string,
  kind: ContactHandleKind,
  value: string,
  label: string | null,
  position: number,
): Promise<void> {
  try {
    await prisma.targetContactHandle.create({
      data: { spaceId, contactId, kind, value, label, position },
    });
  } catch (error) {
    if ((error as { code?: string } | null)?.code !== "P2002") throw error;
  }
}

/** Removes one of a contact's other handles. The primary e-mail, phone and LinkedIn are edited on the contact itself. */
export async function removeContactHandle(
  prisma: HandlePrisma,
  spaceId: string,
  input: RemoveContactHandleInput,
): Promise<AccountOpResult<ContactWithAccount>> {
  const handle = await prisma.targetContactHandle.findFirst({
    where: { id: input.id, spaceId },
    select: { id: true, contactId: true },
  });
  if (!handle) return { ok: false, error: "Address not found." };
  await prisma.targetContactHandle.deleteMany({ where: { id: handle.id, spaceId } });
  return reloadContact(prisma, spaceId, handle.contactId);
}

async function reloadContact(
  prisma: Pick<PrismaClient, "targetContact">,
  spaceId: string,
  contactId: string,
): Promise<AccountOpResult<ContactWithAccount>> {
  const row = await prisma.targetContact.findFirst({
    where: { id: contactId, spaceId },
    include: contactInclude,
  });
  return row ? { ok: true, value: row } : { ok: false, error: CONTACT_NOT_FOUND };
}
