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

export interface NewAccountValues {
  name: string;
  domain?: string;
  segment?: string;
}

export function NewAccountDialog({
  open,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (values: NewAccountValues) => Promise<void>;
}) {
  const { t } = useLingui();
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [segment, setSegment] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await onCreate({
        name: name.trim(),
        ...(domain.trim() ? { domain: domain.trim() } : {}),
        ...(segment.trim() ? { segment: segment.trim() } : {}),
      });
      setName("");
      setDomain("");
      setSegment("");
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
            <Trans>New account</Trans>
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Input
            aria-label={t`Name`}
            placeholder={t`Name`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
          />
          <Input
            aria-label={t`Website`}
            placeholder={t`Website`}
            value={domain}
            onChange={(event) => setDomain(event.target.value)}
          />
          <Input
            aria-label={t`Segment`}
            placeholder={t`Segment`}
            value={segment}
            onChange={(event) => setSegment(event.target.value)}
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
            <Button type="submit" disabled={!name.trim() || saving}>
              <Trans>Create</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
