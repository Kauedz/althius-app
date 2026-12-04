import type { SpaceInvitationSummary, SpaceMemberRole, SpaceMembersView } from "@althius/contracts";
import { Button, Input, OptionSelect, Skeleton, Spinner } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useId, useState } from "react";
import { z } from "zod";
import { SettingsSectionHeading } from "../components/SettingsSectionHeading";
import { useCopyText } from "../lib/copy-text";
import { useSpaceQueries } from "../lib/query";
import { useSpaceRpc } from "../lib/space-rpc";
import { errorText } from "../lib/user-error";

/** Validates that an email address is syntactically valid and contains a domain dot (rejects names without TLD). */
export function isValidMemberEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!z.string().email().safeParse(trimmed).success) return false;
  const parts = trimmed.split("@");
  if (parts.length !== 2) return false;
  const domain = parts[1];
  if (!domain) return false;
  return domain.includes(".") && !domain.startsWith(".") && !domain.endsWith(".");
}

/** Translates a member role into user-facing terminology via Lingui. */
// Lingui's `t` only translates when it comes from useLingui() in the same scope; passed in as an
// argument it returned empty labels (the role picker showed blank), so this is a hook.
export function useRoleLabel(): (role: SpaceMemberRole) => string {
  const { t } = useLingui();
  return (role) => {
    switch (role) {
      case "owner":
        return t`Dono`;
      case "admin":
        return t`Administrador`;
      case "member":
        return t`Editor`;
      case "viewer":
        return t`Leitor`;
    }
  };
}

type InviteRole = Extract<SpaceMemberRole, "member" | "viewer">;

/** The role a member is shown with: a stored list of roles reads as the first one it names. */
function roleOf(role: string): SpaceMemberRole {
  const first = role.split(",")[0]?.trim();
  return first === "owner" || first === "admin" || first === "viewer" ? first : "member";
}

/** The roles a person can be given; an Administrador from before is listed only for the one who is. */
function roleOptions(
  roleLabel: (role: SpaceMemberRole) => string,
  current?: string,
): { value: SpaceMemberRole; label: string }[] {
  const roles: SpaceMemberRole[] =
    current === undefined
      ? ["member", "viewer"]
      : ["owner", ...(roleOf(current) === "admin" ? (["admin"] as const) : []), "member", "viewer"];
  return roles.map((value) => ({ value, label: roleLabel(value) }));
}

/** Whether the person can take this member out: only an owner can remove an owner, so an admin is not offered it. */
export function canRemove(yourRole: SpaceMemberRole, memberRole: SpaceMemberRole): boolean {
  return memberRole !== "owner" || yourRole === "owner";
}

const EMPTY: SpaceMembersView = {
  members: [],
  invitations: [],
  seats: { used: 0, limit: null },
  canManage: false,
  yourRole: "member",
};

export function SpaceMembersSection() {
  const { t } = useLingui();
  const roleLabel = useRoleLabel();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const list = queries.spaces.members.list.queryOptions();
  const listQuery = useQuery({ ...list, refetchOnMount: "always" });
  const data = listQuery.data ?? EMPTY;
  const loading = listQuery.isPending;
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<InviteRole>("member");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const emailId = useId();
  const roleId = useId();
  const emailValid = isValidMemberEmail(email);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: list.queryKey });
  }

  async function invite() {
    if (busy || !emailValid) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const invited = await rpc.spaces.members.invite({ email: email.trim(), role: inviteRole });
      setEmail("");
      await refresh();
      if (invited.emailSent === false) {
        setNotice(t`The e-mail could not be sent. Copy the invite link below instead.`);
      }
    } catch (err) {
      setError(errorText(err, t`Could not send invitation`));
    } finally {
      setBusy(false);
    }
  }

  async function cancelInvitation(invitation: SpaceInvitationSummary) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await rpc.spaces.members.cancelInvitation({ invitationId: invitation.id });
      await refresh();
    } catch (err) {
      setError(errorText(err, t`Could not cancel invitation`));
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(userId: string, role: SpaceMemberRole) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await rpc.spaces.members.setRole({ userId, role });
      await refresh();
    } catch (err) {
      setError(errorText(err, t`Could not change the role`));
    } finally {
      setBusy(false);
    }
  }

  async function saveCreditLimit(userId: string, raw: string) {
    if (busy) return;
    const trimmed = raw.trim();
    const creditLimit = trimmed === "" ? null : Number.parseInt(trimmed, 10);
    if (creditLimit != null && (!Number.isFinite(creditLimit) || creditLimit < 0)) return;
    setBusy(true);
    setError(null);
    try {
      await rpc.spaces.members.setCreditLimit({ userId, creditLimit });
      await refresh();
    } catch (err) {
      setError(errorText(err, t`Could not save the limit`));
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(userId: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await rpc.spaces.members.remove({ userId });
      await refresh();
    } catch (err) {
      setError(errorText(err, t`Could not remove member`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4" data-testid="space-members">
      <div>
        <SettingsSectionHeading className="mb-0">
          <Trans>Members</Trans>
        </SettingsSectionHeading>
        <p className="mt-1 text-[12.5px] text-muted-foreground" data-testid="space-members-seats">
          {data.seats.limit == null ? (
            <Trans>{data.seats.used} members</Trans>
          ) : (
            <Trans>
              {data.seats.used} of {data.seats.limit} seats used
            </Trans>
          )}
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? <p className="text-[13px] text-muted-foreground">{notice}</p> : null}

      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : null}

      {!loading && data.members.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-[13px] text-muted-foreground">
          <Trans>No members yet.</Trans>
        </p>
      ) : null}

      {!loading ? (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {data.members.map((member) => (
            <li
              key={member.userId}
              className="flex flex-wrap items-center justify-between gap-3 px-3 py-3"
              data-testid={`space-member-${member.userId}`}
            >
              <div className="min-w-0">
                <p className="truncate text-[14px] font-medium text-foreground">
                  {member.name}
                  {member.isYou ? (
                    <span className="ms-2 text-[12px] font-normal text-muted-foreground">
                      <Trans>You</Trans>
                    </span>
                  ) : null}
                </p>
                <p className="truncate text-[12.5px] text-muted-foreground">{member.email}</p>
                {data.yourRole === "owner" && member.role !== "owner" ? (
                  <MemberCreditLimit
                    key={`${member.userId}-${member.creditLimit ?? "d"}`}
                    role={member.role}
                    creditLimit={member.creditLimit ?? null}
                    used={member.creditsUsedThisMonth ?? 0}
                    busy={busy}
                    onSave={(value) => void saveCreditLimit(member.userId, value)}
                  />
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                {data.canManage && !member.isYou && canRemove(data.yourRole, member.role) ? (
                  <>
                    {data.yourRole === "owner" ? (
                      <OptionSelect
                        aria-label={t`Papel`}
                        size="sm"
                        className="w-32"
                        value={roleOf(member.role)}
                        disabled={busy}
                        options={roleOptions(roleLabel, member.role)}
                        onValueChange={(next) => void changeRole(member.userId, next)}
                      />
                    ) : (
                      <span className="text-[13px] capitalize text-muted-foreground">
                        {roleLabel(member.role)}
                      </span>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      className="text-destructive"
                      onClick={() => void removeMember(member.userId)}
                    >
                      <Trans>Remove</Trans>
                    </Button>
                  </>
                ) : (
                  <span className="text-[13px] capitalize text-muted-foreground">
                    {roleLabel(member.role)}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {!loading && data.invitations.length > 0 ? (
        <div className="space-y-2" data-testid="space-invitations">
          <p className="text-[13px] font-medium text-foreground">
            <Trans>Pending invitations</Trans>
          </p>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {data.invitations.map((invitation) => (
              <PendingInvitationRow
                key={invitation.id}
                invitation={invitation}
                canManage={data.canManage}
                busy={busy}
                onCancel={() => void cancelInvitation(invitation)}
              />
            ))}
          </ul>
        </div>
      ) : null}

      {data.canManage ? (
        <div
          className="rounded-lg border border-border px-3 py-3"
          data-testid="space-members-invite"
        >
          <p className="text-[13px] font-medium text-foreground">
            <Trans>Invite someone</Trans>
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="min-w-[12rem] flex-1">
              <label htmlFor={emailId} className="text-[12.5px] text-muted-foreground">
                <Trans>Email</Trans>
              </label>
              <Input
                id={emailId}
                type="email"
                value={email}
                disabled={busy}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@company.com"
                className="mt-1"
              />
            </div>
            <div className="w-32">
              <label htmlFor={roleId} className="text-[12.5px] text-muted-foreground">
                <Trans>Papel</Trans>
              </label>
              <OptionSelect
                id={roleId}
                className="mt-1"
                value={inviteRole}
                disabled={busy}
                options={roleOptions(roleLabel)}
                onValueChange={(next) => setInviteRole(next === "viewer" ? "viewer" : "member")}
              />
            </div>
            <Button
              variant="secondary"
              disabled={busy || !emailValid}
              onClick={() => void invite()}
            >
              {busy ? <Spinner className="size-4" /> : <Trans>Send invite</Trans>}
            </Button>
          </div>
          <p className="mt-2 text-[12.5px] text-muted-foreground" data-testid="invite-role-about">
            {inviteRole === "viewer" ? (
              <Trans>Views and chats with the bots, without editing.</Trans>
            ) : (
              <Trans>
                Edits ICP, memory and accounts, and runs searches within their credit limit.
              </Trans>
            )}
          </p>
        </div>
      ) : (
        <p className="text-[12.5px] text-muted-foreground">
          <Trans>Ask an owner or admin if you need to invite someone.</Trans>
        </p>
      )}
    </section>
  );
}

function PendingInvitationRow({
  invitation,
  canManage,
  busy,
  onCancel,
}: {
  invitation: SpaceInvitationSummary;
  canManage: boolean;
  busy: boolean;
  onCancel: () => void;
}) {
  const { t } = useLingui();
  const roleLabel = useRoleLabel();
  const [copied, copy] = useCopyText();

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-3 py-3">
      <div className="min-w-0">
        <p className="truncate text-[14px] text-foreground">{invitation.email}</p>
        <p className="text-[12.5px] text-muted-foreground">
          <Trans>
            {roleLabel(invitation.role)} · invited by {invitation.inviterName}
          </Trans>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {canManage && invitation.inviteUrl ? (
          <div
            className="flex items-center gap-2"
            data-testid={`space-invite-link-${invitation.id}`}
          >
            <Input
              readOnly
              aria-label={t`Invite link`}
              value={invitation.inviteUrl}
              onFocus={(event) => event.currentTarget.select()}
              className="w-56"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => copy(invitation.inviteUrl!)}
            >
              {copied ? (
                <Check className="size-4" aria-hidden="true" />
              ) : (
                <Copy className="size-4" aria-hidden="true" />
              )}
              {copied ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
            </Button>
          </div>
        ) : null}
        {canManage ? (
          <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
            <Trans>Cancel</Trans>
          </Button>
        ) : null}
      </div>
    </li>
  );
}

function MemberCreditLimit({
  role,
  creditLimit,
  used,
  busy,
  onSave,
}: {
  role: SpaceMemberRole;
  creditLimit: number | null;
  used: number;
  busy: boolean;
  onSave: (value: string) => void;
}) {
  const { t } = useLingui();
  const [value, setValue] = useState(creditLimit == null ? "" : String(creditLimit));
  const fallback = role === "admin" ? t`sem limite` : "100";
  const dirty = value !== (creditLimit == null ? "" : String(creditLimit));
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
      <span>
        <Trans>Monthly credit limit</Trans>
      </span>
      <Input
        type="number"
        min={0}
        inputMode="numeric"
        aria-label={t`Monthly credit limit`}
        value={value}
        placeholder={fallback}
        disabled={busy}
        onChange={(event) => setValue(event.target.value)}
        className="h-7 w-20"
      />
      {dirty ? (
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => onSave(value)}>
          <Trans>Salvar</Trans>
        </Button>
      ) : null}
      <span>
        <Trans>Used {used} this month</Trans>
      </span>
    </div>
  );
}
