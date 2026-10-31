import { Trans } from "@lingui/react/macro";
import type { Account, Contact } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { useState } from "react";
import { SectionEmpty } from "./account-section";
import { ContactsTable } from "./contacts-table";
import { NewContactDialog, type NewContactValues } from "./new-contact-dialog";

/** The contacts of one account, and a New contact that already belongs to it. */
export function AccountContacts({
  account,
  contacts,
  onCreate,
}: {
  account: Account;
  contacts: Contact[];
  onCreate: (values: NewContactValues) => Promise<void>;
}) {
  const [creating, setCreating] = useState(false);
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
          <ContactsTable contacts={contacts} showCompany={false} />
        </div>
      )}
      <NewContactDialog
        open={creating}
        onOpenChange={setCreating}
        accounts={[account]}
        onCreate={onCreate}
      />
    </>
  );
}
