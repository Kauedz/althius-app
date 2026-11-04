import type { Account, Contact, UpdateContactInput } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { useState } from "react";
import { SectionEmpty } from "./account-section";
import { ContactsTable } from "./contacts-table";
import { EditContactDialog } from "./edit-contact-dialog";
import { NewContactDialog, type NewContactValues } from "./new-contact-dialog";

/** The contacts of one account, and a New contact that already belongs to it. */
export function AccountContacts({
  account,
  contacts,
  onCreate,
  onUpdate,
}: {
  account: Account;
  contacts: Contact[];
  onCreate: (values: NewContactValues) => Promise<void>;
  onUpdate: (input: UpdateContactInput) => Promise<void>;
}) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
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
        <div className="overflow-x-auto">
          <ContactsTable contacts={contacts} showCompany={false} onEdit={setEditing} />
        </div>
      )}
      <NewContactDialog
        open={creating}
        onOpenChange={setCreating}
        accounts={[account]}
        onCreate={onCreate}
      />
      <EditContactDialog contact={editing} onSave={onUpdate} onClose={() => setEditing(null)} />
    </>
  );
}
