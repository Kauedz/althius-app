import type { Account } from "@althius/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  NativeSelect,
  NativeSelectOption,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, useState } from "react";

export interface NewContactValues {
  accountId: string;
  name: string;
  role?: string;
  email?: string;
  phone?: string;
  linkedinUrl?: string;
}

export function NewContactDialog({
  open,
  onOpenChange,
  accounts,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: Account[];
  onCreate: (values: NewContactValues) => Promise<void>;
}) {
  const { t } = useLingui();
  const [accountId, setAccountId] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [linkedin, setLinkedin] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = accountId || accounts[0]?.id || "";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || !chosen || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await onCreate({
        accountId: chosen,
        name: name.trim(),
        ...(role.trim() ? { role: role.trim() } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(linkedin.trim() ? { linkedinUrl: linkedin.trim() } : {}),
      });
      setName("");
      setRole("");
      setEmail("");
      setPhone("");
      setLinkedin("");
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>New contact</Trans>
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <NativeSelect
            aria-label={t`Account`}
            value={chosen}
            onChange={(event) => setAccountId(event.target.value)}
            className="w-full"
          >
            {accounts.map((account) => (
              <NativeSelectOption key={account.id} value={account.id}>
                {account.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Input
            aria-label={t`Name`}
            placeholder={t`Name`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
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
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={!name.trim() || !chosen || saving}>
              <Trans>Create</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
