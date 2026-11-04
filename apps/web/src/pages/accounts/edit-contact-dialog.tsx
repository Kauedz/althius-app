import type { Contact, UpdateContactInput } from "@althius/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, useState } from "react";

function Form({
  contact,
  onSave,
  onClose,
}: {
  contact: Contact;
  onSave: (input: UpdateContactInput) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [name, setName] = useState(contact.name);
  const [role, setRole] = useState(contact.role ?? "");
  const [email, setEmail] = useState(contact.email ?? "");
  const [phone, setPhone] = useState(contact.phone ?? "");
  const [linkedin, setLinkedin] = useState(contact.linkedinUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const changed =
    name !== contact.name ||
    role !== (contact.role ?? "") ||
    email !== (contact.email ?? "") ||
    phone !== (contact.phone ?? "") ||
    linkedin !== (contact.linkedinUrl ?? "");
  const ready = changed && name.trim() !== "";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await onSave({
        id: contact.id,
        name: name.trim(),
        role: role.trim(),
        email: email.trim(),
        phone: phone.trim(),
        linkedinUrl: linkedin.trim(),
      });
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Input
        aria-label={t`Name`}
        placeholder={t`Name`}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Input
        aria-label={t`Role`}
        placeholder={t`Role`}
        value={role}
        onChange={(event) => setRole(event.target.value)}
      />
      <Input
        aria-label={t`Email`}
        placeholder={t`Email`}
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <Input
        aria-label={t`Phone`}
        placeholder={t`Phone`}
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
      />
      <Input
        aria-label={t`LinkedIn`}
        placeholder={t`LinkedIn`}
        value={linkedin}
        onChange={(event) => setLinkedin(event.target.value)}
      />
      {failed ? (
        <p role="alert" className="text-[13px] text-destructive">
          <Trans>Couldn't save. Try again.</Trans>
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          <Trans>Cancel</Trans>
        </Button>
        <Button type="submit" disabled={!ready || saving}>
          <Trans>Save</Trans>
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Edits a contact already registered: its name, role, e-mail, phone and LinkedIn. */
export function EditContactDialog({
  contact,
  onSave,
  onClose,
}: {
  contact: Contact | null;
  onSave: (input: UpdateContactInput) => Promise<void>;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={contact !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {contact ? (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <Trans>Edit contact</Trans>
            </DialogTitle>
          </DialogHeader>
          <Form key={contact.id} contact={contact} onSave={onSave} onClose={onClose} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
