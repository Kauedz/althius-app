import type {
  AddContactHandleInput,
  Contact,
  ContactHandle,
  ContactHandleKind,
  UpdateContactInput,
} from "@althius/contracts";
import { isUsableAddress } from "@althius/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  OptionSelect,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { X } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { addressText } from "../../lib/accounts/contact-links";

export interface HandleActions {
  onAddHandle: (input: AddContactHandleInput) => Promise<void>;
  onRemoveHandle: (id: string) => Promise<void>;
}

const channelOfHandle = (kind: ContactHandleKind) =>
  kind === "email" ? "email" : kind === "linkedin" ? "linkedin" : "phone";

/**
 * The contact's other phones, e-mails and LinkedIn profiles, each saved or removed at once, apart from the fields
 * above that wait for Save. A phone here serves calls and WhatsApp alike.
 */
export function ContactHandles({
  contact,
  onAddHandle,
  onRemoveHandle,
}: { contact: Contact } & HandleActions) {
  const { t } = useLingui();
  const id = useId();
  const [kind, setKind] = useState<ContactHandleKind>("phone");
  const [value, setValue] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const handles = contact.handles ?? [];
  const typed = value.trim();
  const usable = typed !== "" && isUsableAddress(kind, typed);
  const kindLabel: Record<ContactHandleKind, string> = {
    phone: t`Phone`,
    email: t`Email`,
    linkedin: t`LinkedIn`,
    instagram: "Instagram",
  };

  async function add() {
    if (!usable || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onAddHandle({
        contactId: contact.id,
        kind,
        value: typed,
        ...(label.trim() ? { label: label.trim() } : {}),
      });
      setValue("");
      setLabel("");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function remove(handle: ContactHandle) {
    setBusy(true);
    setFailed(false);
    try {
      await onRemoveHandle(handle.id);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-2 border-t border-border pt-3"
    >
      <div>
        <h3 id={`${id}-title`} className="text-sm font-medium">
          <Trans>Other numbers, e-mails and profiles</Trans>
        </h3>
        <p className="text-xs text-muted-foreground">
          <Trans>Every number opens calls and WhatsApp.</Trans>
        </p>
      </div>
      {handles.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {handles.map((handle) => {
            const shown = addressText(channelOfHandle(handle.kind), handle.value);
            return (
              <li
                key={handle.id}
                className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-sm"
              >
                <span className="w-16 shrink-0 text-xs text-muted-foreground">
                  {kindLabel[handle.kind]}
                </span>
                <span className="min-w-0 flex-1 truncate tabular-nums">{shown}</span>
                {handle.label ? (
                  <span className="shrink-0 text-xs text-muted-foreground">{handle.label}</span>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={busy}
                  aria-label={t`Remove ${shown}`}
                  onClick={() => void remove(handle)}
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="grid grid-cols-[7rem_1fr] gap-2">
        <OptionSelect
          aria-label={t`Kind of address`}
          value={kind}
          onValueChange={(next) => setKind(next as ContactHandleKind)}
          options={[
            { value: "phone", label: kindLabel.phone },
            { value: "email", label: kindLabel.email },
            { value: "linkedin", label: kindLabel.linkedin },
          ]}
        />
        <Input
          aria-label={
            kind === "email"
              ? t`New e-mail`
              : kind === "linkedin"
                ? t`New LinkedIn profile`
                : t`New number`
          }
          placeholder={
            kind === "email"
              ? "nome@empresa.com.br"
              : kind === "linkedin"
                ? "linkedin.com/in/…"
                : "(11) 98765-4321"
          }
          type={kind === "email" ? "email" : kind === "linkedin" ? "url" : "tel"}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void add();
            }
          }}
        />
        <Input
          className="col-start-2"
          aria-label={t`What it is`}
          placeholder={t`Mobile, Work, Personal…`}
          value={label}
          maxLength={60}
          onChange={(event) => setLabel(event.target.value)}
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        {failed ? (
          <p role="alert" className="text-[13px] text-destructive">
            <Trans>Couldn't save. Try again.</Trans>
          </p>
        ) : (
          <span />
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!usable || busy}
          onClick={() => void add()}
        >
          <Trans>Add</Trans>
        </Button>
      </div>
    </section>
  );
}

function Form({
  contact,
  onSave,
  onClose,
  handles,
}: {
  contact: Contact;
  onSave: (input: UpdateContactInput) => Promise<void>;
  onClose: () => void;
  handles?: HandleActions | undefined;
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
      {handles ? <ContactHandles contact={contact} {...handles} /> : null}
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

/**
 * Edits a contact already registered: its name, role, e-mail, phone and LinkedIn, and, given the actions, the other
 * numbers, e-mails and profiles it can be reached at.
 */
export function EditContactDialog({
  contact,
  onSave,
  onClose,
  onAddHandle,
  onRemoveHandle,
}: {
  contact: Contact | null;
  onSave: (input: UpdateContactInput) => Promise<void>;
  onClose: () => void;
} & Partial<HandleActions>) {
  const handles = onAddHandle && onRemoveHandle ? { onAddHandle, onRemoveHandle } : undefined;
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
          <Form
            key={contact.id}
            contact={contact}
            onSave={onSave}
            onClose={onClose}
            handles={handles}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
