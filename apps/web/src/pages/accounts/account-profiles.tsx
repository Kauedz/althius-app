import type { AccountLinkNetwork, AccountLinks } from "@althius/contracts";
import { ACCOUNT_LINK_NETWORKS } from "@althius/contracts";
import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { type FormEvent, useState } from "react";

const ICON = { size: 14, strokeWidth: 1.8, "aria-hidden": true } as const;

/** The networks' own names: they are brands, so they are not translated. */
const NETWORK_NAMES: Record<AccountLinkNetwork, string> = {
  instagram: "Instagram",
  x: "X",
  linkedin: "LinkedIn",
  facebook: "Facebook",
};

/** What the row shows: the profile itself ("@acme", or "acme-ltda" on LinkedIn); the whole address is in the link. */
function shownProfile(network: AccountLinkNetwork, address: string): string {
  const name = decodeURIComponent(new URL(address).pathname.split("/").filter(Boolean).pop() ?? "");
  return network === "instagram" || network === "x" ? `@${name}` : name;
}

/**
 * One social profile of an account: a link when it has one, with the way to change or take it off. What is typed can be
 * an address or just the handle; the server decides whether it belongs to that network.
 */
function AccountProfile({
  network,
  address,
  startEditing,
  onSave,
  onDone,
}: {
  network: AccountLinkNetwork;
  address: string | null;
  startEditing: boolean;
  onSave: (value: string | null) => Promise<void>;
  onDone: () => void;
}) {
  const { t } = useLingui();
  const name = NETWORK_NAMES[network];
  const [editing, setEditing] = useState(startEditing);
  const [draft, setDraft] = useState(address ?? "");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(next: string | null) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSave(next);
      setEditing(false);
      onDone();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = draft.trim();
    if (value === (address ?? "")) {
      setEditing(false);
      onDone();
      return;
    }
    void run(value || null);
  }

  if (editing) {
    return (
      <form onSubmit={submit} className="flex min-w-0 flex-wrap items-center gap-1.5">
        <Input
          autoFocus
          aria-label={name}
          placeholder="@acme"
          value={draft}
          disabled={busy}
          aria-invalid={failed}
          onChange={(event) => {
            setDraft(event.target.value);
            setFailed(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setEditing(false);
              onDone();
            }
          }}
          className="h-7 w-44 min-w-0 max-w-full flex-1"
        />
        <Button
          type="submit"
          variant="ghost"
          size="icon-sm"
          disabled={busy}
          aria-label={t`Save ${name}`}
        >
          <Check {...ICON} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t`Cancel`}
          onClick={() => {
            setEditing(false);
            onDone();
          }}
        >
          <X {...ICON} />
        </Button>
        {failed ? (
          <span role="alert" className="w-full text-xs text-destructive">
            {t`That is not an address of ${name}.`}
          </span>
        ) : null}
      </form>
    );
  }

  return (
    <span className="flex min-w-0 max-w-full items-center gap-0.5">
      <a
        href={address ?? undefined}
        title={address ?? undefined}
        target="_blank"
        rel="noopener noreferrer"
        className="min-w-0 truncate underline underline-offset-3 hover:text-foreground"
      >
        {address ? shownProfile(network, address) : ""}
      </a>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t`Edit ${name}`}
        onClick={() => {
          setDraft(address ?? "");
          setFailed(false);
          setEditing(true);
        }}
        className="shrink-0"
      >
        <Pencil {...ICON} />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t`Remove ${name}`}
        disabled={busy}
        className="shrink-0"
        onClick={() => void run(null)}
      >
        <Trash2 {...ICON} />
      </Button>
    </span>
  );
}

/**
 * The social profiles of an account as rows of its details: one for each it has, found by the company base or written
 * by hand, and a way to add the others. An archived account only shows them.
 */
export function AccountProfileRows({
  links,
  archived,
  onSave,
}: {
  links: AccountLinks | undefined;
  archived: boolean;
  onSave: (network: AccountLinkNetwork, value: string | null) => Promise<void>;
}) {
  const { t } = useLingui();
  const [choosing, setChoosing] = useState(false);
  const [adding, setAdding] = useState<AccountLinkNetwork | null>(null);
  const shown = ACCOUNT_LINK_NETWORKS.filter((network) => links?.[network] || adding === network);
  const missing = ACCOUNT_LINK_NETWORKS.filter(
    (network) => !links?.[network] && adding !== network,
  );

  return (
    <>
      {shown.map((network) => (
        <ProfileRow key={network} label={NETWORK_NAMES[network]}>
          {archived ? (
            <a
              href={links?.[network] ?? undefined}
              title={links?.[network] ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="block truncate underline underline-offset-3"
            >
              {shownProfile(network, links?.[network] ?? "")}
            </a>
          ) : (
            <AccountProfile
              network={network}
              address={links?.[network] ?? null}
              startEditing={adding === network}
              onSave={(value) => onSave(network, value)}
              onDone={() => setAdding(null)}
            />
          )}
        </ProfileRow>
      ))}
      {!archived && missing.length > 0 ? (
        <dd className="col-span-2 -mt-1">
          {choosing ? (
            <span className="flex flex-wrap items-center gap-1">
              {missing.map((network) => (
                <Button
                  key={network}
                  variant="outline"
                  size="sm"
                  className="h-7"
                  onClick={() => {
                    setChoosing(false);
                    setAdding(network);
                  }}
                >
                  {NETWORK_NAMES[network]}
                </Button>
              ))}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t`Cancel`}
                onClick={() => setChoosing(false)}
              >
                <X {...ICON} />
              </Button>
            </span>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setChoosing(true)}
              className="-ml-2 h-7 text-muted-foreground"
            >
              <Plus {...ICON} />
              <Trans>Add profile</Trans>
            </Button>
          )}
        </dd>
      ) : null}
    </>
  );
}

function ProfileRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </>
  );
}
