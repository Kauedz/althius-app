import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Check, Copy } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useCopyText } from "../lib/copy-text";
import { rpc } from "../lib/rpc";
import { errorText } from "../lib/user-error";

export function AdminCompanies() {
  const { t } = useLingui();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [seats, setSeats] = useState("5");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastInviteUrl, setLastInviteUrl] = useState<string | null>(null);
  const [copied, copy] = useCopyText();

  async function create(event: FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (busy || !trimmedName || !trimmedEmail) return;

    setBusy(true);
    setError(null);
    try {
      const parsedSeats = seats.trim() ? Number.parseInt(seats.trim(), 10) : null;
      const result = await rpc.companiesAdmin.create({
        name: trimmedName,
        email: trimmedEmail,
        seats: parsedSeats && parsedSeats > 0 ? parsedSeats : null,
      });
      setName("");
      setEmail("");
      setSeats("5");
      setLastInviteUrl(result.inviteUrl ?? null);
    } catch (err) {
      setError(errorText(err, t`Could not create company`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="mx-auto flex max-w-2xl flex-col gap-3 px-4 pb-8"
      data-testid="admin-companies"
    >
      <h2 className="font-medium">
        <Trans>Companies</Trans>
      </h2>
      <form onSubmit={create} className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="text"
            className="w-48"
            aria-label={t`Company name`}
            placeholder={t`Company name`}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Input
            type="email"
            className="w-56"
            autoCapitalize="none"
            aria-label={t`Admin email`}
            placeholder={t`Admin email`}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Input
            type="number"
            min={1}
            className="w-24"
            aria-label={t`Seats`}
            placeholder={t`Seats`}
            value={seats}
            onChange={(event) => setSeats(event.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={busy || !name.trim() || !email.trim()}
          >
            <Trans>Create company</Trans>
          </Button>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {lastInviteUrl ? (
          <div className="mt-1 flex items-center gap-2" data-testid="company-invite-link">
            <Input
              readOnly
              aria-label={t`Invite link`}
              value={lastInviteUrl}
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button type="button" variant="outline" size="sm" onClick={() => copy(lastInviteUrl)}>
              {copied ? (
                <Check className="size-4" aria-hidden="true" />
              ) : (
                <Copy className="size-4" aria-hidden="true" />
              )}
              {copied ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
            </Button>
          </div>
        ) : null}
      </form>
    </section>
  );
}
