import type { AddCandidateInput, AddCandidateResult } from "@althius/contracts";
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

/** Proposes a company by hand. Company data only; the answer says when it was already known or excluded. */
export function NewCandidateDialog({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (input: AddCandidateInput) => Promise<AddCandidateResult>;
}) {
  const { t } = useLingui();
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [segment, setSegment] = useState("");
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<
    "exists" | "in_accounts" | "excluded" | "dismissed_recent" | "failed" | null
  >(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setNote(null);
    try {
      const { result } = await onAdd({
        name: name.trim(),
        ...(domain.trim() ? { domain: domain.trim() } : {}),
        ...(cnpj.trim() ? { cnpj: cnpj.trim() } : {}),
        ...(segment.trim() ? { segment: segment.trim() } : {}),
      });
      if (result !== "added") {
        setNote(result);
        return;
      }
      setName("");
      setDomain("");
      setCnpj("");
      setSegment("");
      onOpenChange(false);
    } catch {
      setNote("failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Add a company</Trans>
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
            aria-label={t`Site`}
            placeholder={t`Site`}
            value={domain}
            onChange={(event) => setDomain(event.target.value)}
          />
          <Input
            aria-label={t`CNPJ`}
            placeholder={t`CNPJ`}
            value={cnpj}
            onChange={(event) => setCnpj(event.target.value)}
          />
          <Input
            aria-label={t`Segment`}
            placeholder={t`Segment`}
            value={segment}
            onChange={(event) => setSegment(event.target.value)}
          />
          {note === "exists" ? (
            <p role="alert" className="text-[13px] text-muted-foreground">
              <Trans>This company is already in the list.</Trans>
            </p>
          ) : null}
          {note === "in_accounts" ? (
            <p role="alert" className="text-[13px] text-muted-foreground">
              <Trans>This company is already an account.</Trans>
            </p>
          ) : null}
          {note === "excluded" ? (
            <p role="alert" className="text-[13px] text-muted-foreground">
              <Trans>This company was excluded. Allow it again first.</Trans>
            </p>
          ) : null}
          {note === "dismissed_recent" ? (
            <p role="alert" className="text-[13px] text-muted-foreground">
              <Trans>This company was dismissed in the last 90 days.</Trans>
            </p>
          ) : null}
          {note === "failed" ? (
            <p role="alert" className="text-[13px] text-destructive">
              <Trans>Couldn't do that. Try again.</Trans>
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={saving || !name.trim()}>
              <Trans>Add</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
