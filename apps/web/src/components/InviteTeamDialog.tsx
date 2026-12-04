// Copiado do OpenBot: src/renderer/src/features/servers/ServerMembersSection.tsx (inviteComposer, modo
// "email") + server-settings-modal.css (.server-settings-invite-*). Tradução mecânica Solid -> React:
// mesma árvore (seção -> card -> composer [e-mail | papel | enviar] -> alerta de resultado), mesmos
// textos (packages/i18n/src/messages/{en,pt}/server.ts "server.invite.*"); só os tokens viraram Althius.
// Os modos "link" e "perma" ficam de fora: espaços do Althius só convidam por e-mail (com link de reserva).
import type { SpaceInvitationSummary, SpaceMemberRole } from "@althius/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  OptionSelect,
  Spinner,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useId, useState } from "react";
import { useCopyText } from "../lib/copy-text";
import { useSpaceQueries } from "../lib/query";
import { useSpaceRpc } from "../lib/space-rpc";
import { errorText } from "../lib/user-error";
import { isValidMemberEmail, useRoleLabel } from "../pages/SpaceMembersSection";

type InviteRole = Extract<SpaceMemberRole, "member" | "viewer">;

// OpenBot: ROLE_OPTIONS = ["member", "admin"]; no Althius o convite oferece Editor e Leitor.
const ROLE_OPTIONS: InviteRole[] = ["member", "viewer"];
const EMAIL_PLACEHOLDER = "name@company.com";

interface InvitePanel {
  email: string;
  emailError: string | null;
  role: InviteRole;
  result: SpaceInvitationSummary | null;
}

const EMPTY_PANEL: InvitePanel = { email: "", emailError: null, role: "member", result: null };

export function InviteTeamDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useLingui();
  const roleLabel = useRoleLabel();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const list = queries.spaces.members.list.queryOptions();
  const members = useQuery({ ...list, enabled: open });
  const [panel, setPanel] = useState<InvitePanel>(EMPTY_PANEL);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [copied, copy] = useCopyText();
  const emailId = useId();
  const canManage = members.data?.canManage ?? true;
  const canInvite = canManage && !busy && isValidMemberEmail(panel.email);

  async function createInvite() {
    if (!canInvite) return;
    setBusy(true);
    setFailure(null);
    try {
      const result = await rpc.spaces.members.invite({
        email: panel.email.trim(),
        role: panel.role,
      });
      setPanel((state) => ({ ...state, email: "", emailError: null, result }));
      await queryClient.invalidateQueries({ queryKey: list.queryKey });
    } catch (err) {
      setFailure(errorText(err, t`Could not send invitation`));
    } finally {
      setBusy(false);
    }
  }

  const result = panel.result;
  const linkOnly = result?.emailSent === false && result.inviteUrl ? result.inviteUrl : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setPanel(EMPTY_PANEL);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-xl" data-testid="invite-team-dialog">
        {/* SettingsSection class="server-settings-invite-section" title/description */}
        <DialogHeader>
          <DialogTitle>
            <Trans>Invite people</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans>
              They join this workspace and work with the same bots, accounts and memory.
            </Trans>
          </DialogDescription>
        </DialogHeader>

        {!canManage ? (
          <p className="text-sm text-muted-foreground">
            <Trans>Ask an owner or admin if you need to invite someone.</Trans>
          </p>
        ) : (
          // Card class="server-settings-invite-card"
          <div className="rounded-xl border border-border bg-transparent p-4">
            {/* .server-settings-invite-composer: grid minmax(0,1fr) 112px auto */}
            <div className="grid grid-cols-[minmax(0,1fr)_112px_auto] items-start gap-2 max-sm:grid-cols-1">
              {/* Field class="server-settings-invite-email-field" (rótulo só para leitores de tela) */}
              <div className="relative min-w-0 w-full">
                <label htmlFor={emailId} className="sr-only">
                  <Trans>Email address</Trans>
                </label>
                <Input
                  id={emailId}
                  data-testid="invite-email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  maxLength={320}
                  placeholder={EMAIL_PLACEHOLDER}
                  value={panel.email}
                  aria-invalid={panel.emailError ? true : undefined}
                  onChange={(event) => {
                    const email = event.target.value;
                    setPanel((state) => ({ ...state, email, emailError: null }));
                  }}
                  onBlur={() => {
                    if (panel.email && !isValidMemberEmail(panel.email))
                      setPanel((state) => ({
                        ...state,
                        emailError: t`Enter a valid email address.`,
                      }));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void createInvite();
                  }}
                />
                {panel.emailError ? (
                  <p role="alert" className="mt-1 text-[12.5px] text-destructive">
                    {panel.emailError}
                  </p>
                ) : null}
              </div>
              {/* Select class="server-settings-role-select" aria-label="Invitation role" */}
              <OptionSelect
                aria-label={t`Invitation role`}
                className="w-full"
                value={panel.role}
                options={ROLE_OPTIONS.map((value) => ({ value, label: roleLabel(value) }))}
                onValueChange={(next) =>
                  setPanel((state) => ({ ...state, role: next === "viewer" ? "viewer" : "member" }))
                }
              />
              <Button
                data-testid="invite-send"
                disabled={!canInvite}
                onClick={() => void createInvite()}
              >
                {busy ? <Spinner className="size-4" /> : null}
                <Trans>Send invite</Trans>
              </Button>
            </div>
            {/* Text class="server-settings-invite-hint": o que o papel permite (Althius) */}
            <p
              className="mt-2 block text-[12.5px] text-muted-foreground"
              data-testid="invite-role-about"
            >
              {panel.role === "viewer" ? (
                <Trans>Views and chats with the bots, without editing.</Trans>
              ) : (
                <Trans>
                  Edits ICP, memory and accounts, and runs searches within their credit limit.
                </Trans>
              )}
            </p>
            {failure ? (
              <p role="alert" className="mt-3 text-[13px] text-destructive">
                {failure}
              </p>
            ) : null}
            {/* Alert class="server-settings-invite-result" tone="success" role="status" */}
            {result ? (
              <div
                role="status"
                data-testid="invite-result"
                className="mt-3 flex items-start gap-3 rounded-lg bg-foreground/[0.04] px-3 py-2.5"
              >
                <Check className="mt-0.5 size-4 shrink-0 text-emerald-500" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">
                    {linkOnly ? (
                      <Trans>Invitation link ready</Trans>
                    ) : (
                      <Trans>Invitation sent</Trans>
                    )}
                  </p>
                  <p className="truncate text-[12.5px] text-muted-foreground">
                    {linkOnly ? (
                      <Trans>The e-mail did not go out. Send {result.email} this link.</Trans>
                    ) : (
                      result.email
                    )}
                  </p>
                </div>
                {linkOnly ? (
                  // CopyButton class="server-settings-invite-copy"
                  <Button size="sm" onClick={() => copy(linkOnly)}>
                    {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                    <span className="min-w-[9ch] text-center">
                      {copied ? <Trans>Copied</Trans> : <Trans>Copy link</Trans>}
                    </span>
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
