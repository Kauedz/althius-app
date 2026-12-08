import type {
  Account,
  AddContactHandleInput,
  Contact,
  UpdateContactInput,
} from "@althius/contracts";
import { isReachableContact } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { useState } from "react";
import { SectionEmpty } from "./account-section";
import { ContactsTable } from "./contacts-table";
import { DeleteContactsDialog } from "./delete-contacts-dialog";
import { EditContactDialog } from "./edit-contact-dialog";
import { NewContactDialog, type NewContactValues } from "./new-contact-dialog";

/** The contacts of one account, and a New contact that already belongs to it. */
export function AccountContacts({
  account,
  contacts,
  onCreate,
  onUpdate,
  onDelete,
  onAddHandle,
  onRemoveHandle,
  watch,
}: {
  account: Account;
  contacts: Contact[];
  onCreate: (values: NewContactValues) => Promise<void>;
  onUpdate: (input: UpdateContactInput) => Promise<void>;
  onDelete: (ids: string[]) => Promise<void>;
  /** One more number, e-mail or profile, saved at once from the contact's card. */
  onAddHandle?: (input: AddContactHandleInput) => Promise<void>;
  onRemoveHandle?: (id: string) => Promise<void>;
  /** Whether the person hears when each contact replies, and the way to change it. */
  watch?: {
    watching: ReadonlyMap<string, boolean>;
    onChange: (contactId: string, next: boolean) => void;
  };
}) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [deleting, setDeleting] = useState<Contact[]>([]);
  return (
    <>
      <div>
        <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
          <Trans>New contact</Trans>
        </Button>
      </div>
      {contacts.length === 0 ? (
        <SectionEmpty>
          <Trans>No contacts yet</Trans>
        </SectionEmpty>
      ) : (
        <>
          {contacts.some((contact) => isReachableContact(contact)) ? null : (
            <p role="status" className="text-[12.5px] text-warning">
              <Trans>
                No contact has an e-mail, a LinkedIn profile or a validated WhatsApp, so a sequence
                cannot start.
              </Trans>
            </p>
          )}
          {/* Dense table: Source Sans 3 here by the approved hybrid concession — the manual wants
              Oswald everywhere, but Kauê kept the neutral sans for dense account tables
              (2026-12-07), where the condensed face tires in long rows. */}
          <div className="overflow-x-auto rounded-2xl border border-border font-dense">
            <ContactsTable
              contacts={contacts}
              showCompany={false}
              onEdit={setEditing}
              onDelete={(contact) => setDeleting([contact])}
              {...(watch ? { watch } : {})}
            />
          </div>
        </>
      )}
      <NewContactDialog
        open={creating}
        onOpenChange={setCreating}
        accounts={[account]}
        onCreate={onCreate}
      />
      <EditContactDialog
        // The open card follows the list, so an address added or removed shows at once.
        contact={editing ? (contacts.find((entry) => entry.id === editing.id) ?? editing) : null}
        onSave={onUpdate}
        onClose={() => setEditing(null)}
        {...(onAddHandle ? { onAddHandle } : {})}
        {...(onRemoveHandle ? { onRemoveHandle } : {})}
      />
      <DeleteContactsDialog
        contacts={deleting}
        onConfirm={onDelete}
        onClose={() => setDeleting([])}
      />
    </>
  );
}
