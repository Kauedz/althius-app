import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Check, Copy } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useCopyText } from "../lib/copy-text";
import { rpc } from "../lib/rpc";
import { errorText } from "../lib/user-error";

type Company = Awaited<ReturnType<typeof rpc.companiesAdmin.list>>[number];
type PendingInvitation = Awaited<ReturnType<typeof rpc.companiesAdmin.pendingInvitations>>[number];

/** The company's open invitations, each with a way to send it again; when the e-mail still cannot go out, the link is shown instead. */
function PendingInvitations({ organizationId }: { organizationId: string }) {
  const { t } = useLingui();
  const [invitations, setInvitations] = useState<PendingInvitation[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, copy] = useCopyText();

  useEffect(() => {
    void rpc.companiesAdmin
      .pendingInvitations({ organizationId })
      .then(setInvitations)
      .catch((err) => setError(errorText(err, t`Could not load invitations`)));
  }, [organizationId, t]);

  async function resend(invitationId: string) {
    if (busyId) return;
    setBusyId(invitationId);
    setError(null);
    setSentId(null);
    setLink(null);
    try {
      const result = await rpc.companiesAdmin.resendInvitation({ invitationId });
      if (result.emailSent) setSentId(invitationId);
      else setLink(result.inviteUrl);
    } catch (err) {
      setError(errorText(err, t`Could not send the invitation`));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      className="flex flex-col gap-2 rounded-lg border border-border p-3"
      data-testid="pending-invitations"
    >
      {invitations?.map((invitation) => (
        <div key={invitation.id} className="flex items-center justify-between gap-3">
          <span className="truncate text-sm">{invitation.email}</span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busyId !== null}
            onClick={() => void resend(invitation.id)}
          >
            {sentId === invitation.id ? <Trans>Sent</Trans> : <Trans>Resend</Trans>}
          </Button>
        </div>
      ))}
      {link ? (
        <div className="flex items-center gap-2" data-testid="resend-invite-link">
          <Input
            readOnly
            aria-label={t`Invite link`}
            value={link}
            onFocus={(event) => event.currentTarget.select()}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => copy(link)}>
            {copied ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** A company or a personal account: who owns it, how many people it has, and a way to rename it or set its seats. */
function CompanyRow({ company, onChanged }: { company: Company; onChanged: () => void }) {
  const { t } = useLingui();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(company.name);
  const [seats, setSeats] = useState(company.seats?.toString() ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showInvitations, setShowInvitations] = useState(false);
  const [typed, setTyped] = useState("");
  const confirmed = typed.trim().toLowerCase() === company.name.trim().toLowerCase();

  async function remove() {
    if (busy || !confirmed) return;
    setBusy(true);
    setError(null);
    try {
      await rpc.companiesAdmin.remove({
        organizationId: company.organizationId,
        name: typed.trim(),
      });
      onChanged();
    } catch (err) {
      setError(errorText(err, t`Could not delete`));
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const parsed = seats.trim() ? Number.parseInt(seats.trim(), 10) : null;
      await rpc.companiesAdmin.update({
        organizationId: company.organizationId,
        name: name.trim(),
        seats: parsed && parsed > 0 ? parsed : null,
      });
      setEditing(false);
      onChanged();
    } catch (err) {
      setError(errorText(err, t`Could not save`));
    } finally {
      setBusy(false);
    }
  }

  const people = company.members === 1 ? t`1 member` : t`${company.members} members`;
  const limit = company.seats === null ? t`No seat limit` : t`${company.seats} seats`;
  return (
    <li className="flex flex-col gap-2 py-3" data-testid="company-row">
      {editing ? (
        <form onSubmit={save} className="flex flex-wrap items-center gap-2">
          <Input
            className="w-48"
            aria-label={t`Company name`}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Input
            type="number"
            min={1}
            className="w-24"
            aria-label={t`Seats`}
            value={seats}
            onChange={(event) => setSeats(event.target.value)}
          />
          <Button type="submit" size="sm" variant="secondary" disabled={busy || !name.trim()}>
            <Trans>Save</Trans>
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
            <Trans>Cancel</Trans>
          </Button>
        </form>
      ) : (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[14px] font-medium">
              <span className="truncate">{company.name}</span>
              {company.kind === "personal" ? (
                <span className="rounded-full border border-border px-2 py-0.5 text-caption font-normal text-muted-foreground">
                  <Trans>Personal account</Trans>
                </span>
              ) : null}
            </p>
            <p className="truncate text-[12.5px] text-muted-foreground">
              {[company.ownerEmails.join(", "), people, limit].filter(Boolean).join(" · ")}
              {company.pendingInvitations > 0
                ? ` · ${t`${company.pendingInvitations} invitations pending`}`
                : ""}
            </p>
          </div>
          <div className="flex shrink-0 gap-1">
            {company.pendingInvitations > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-expanded={showInvitations}
                onClick={() => setShowInvitations((open) => !open)}
              >
                <Trans>Invitations</Trans>
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>
              <Trans>Edit</Trans>
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setDeleting(true)}>
              <Trans>Delete</Trans>
            </Button>
          </div>
        </div>
      )}
      {showInvitations && company.pendingInvitations > 0 ? (
        <PendingInvitations organizationId={company.organizationId} />
      ) : null}
      {deleting ? (
        <div className="flex flex-col gap-2 rounded-lg border border-destructive/40 p-3">
          <p className="text-sm">
            <Trans>
              This deletes the workspace, its bots and files, and the accounts that are only in it.
              It cannot be undone.
            </Trans>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="w-64"
              aria-label={t`Type the company name to confirm`}
              placeholder={company.name}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={busy || !confirmed}
              onClick={() => void remove()}
            >
              <Trans>Delete</Trans>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setDeleting(false);
                setTyped("");
                setError(null);
              }}
            >
              <Trans>Cancel</Trans>
            </Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </li>
  );
}

/** Whether invitations leave by e-mail, with a way to send the operator one to see it arrive. */
function EmailStatus() {
  const { t } = useLingui();
  const [status, setStatus] = useState<Awaited<ReturnType<typeof rpc.emailAdmin.status>> | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    void rpc.emailAdmin
      .status()
      .then(setStatus)
      .catch(() => undefined);
  }, []);

  async function sendTest() {
    if (busy) return;
    setBusy(true);
    setResult(null);
    try {
      const sent = await rpc.emailAdmin.sendTest();
      setResult(sent.emailSent ? t`Test sent to ${sent.to}` : t`The test e-mail could not be sent`);
    } catch (err) {
      setResult(errorText(err, t`The test e-mail could not be sent`));
    } finally {
      setBusy(false);
    }
  }

  if (!status) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="email-status">
      <span className={status.delivers ? "text-muted-foreground" : "text-warning"}>
        {status.delivers ? (
          [status.provider === "resend" ? "Resend" : "SMTP", status.from]
            .filter(Boolean)
            .join(" · ")
        ) : (
          <Trans>Invitations are not sent by e-mail</Trans>
        )}
      </span>
      {status.delivers ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void sendTest()}
        >
          <Trans>Send test e-mail</Trans>
        </Button>
      ) : null}
      {result ? <span className="text-muted-foreground">{result}</span> : null}
    </div>
  );
}

export function AdminCompanies() {
  const { t } = useLingui();
  const [companies, setCompanies] = useState<Company[]>([]);
  const load = useCallback(() => {
    void rpc.companiesAdmin
      .list()
      .then(setCompanies)
      .catch(() => undefined);
  }, []);
  useEffect(load, [load]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [seats, setSeats] = useState("5");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastInviteUrl, setLastInviteUrl] = useState<string | null>(null);
  const [invitedEmail, setInvitedEmail] = useState<string | null>(null);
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
      setInvitedEmail(result.emailSent ? trimmedEmail : null);
      load();
    } catch (err) {
      setError(errorText(err, t`Could not create company`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3" data-testid="admin-companies">
      <h2 className="font-medium">
        <Trans>Companies</Trans>
      </h2>
      <EmailStatus />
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
        {invitedEmail ? (
          <p className="text-sm text-muted-foreground" data-testid="company-invite-sent">
            <Trans>Invitation sent to {invitedEmail}</Trans>
          </p>
        ) : null}
        {lastInviteUrl ? (
          <p className="text-sm text-muted-foreground">
            <Trans>The e-mail could not be sent. Share this link instead.</Trans>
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
      {companies.length > 0 ? (
        <ul className="divide-y divide-border" data-testid="company-list">
          {companies.map((company) => (
            <CompanyRow key={company.organizationId} company={company} onChanged={load} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
