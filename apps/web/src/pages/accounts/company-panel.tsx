import type { Candidate } from "@althius/contracts";
import { Button, Checkbox, cn, Disclosure, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeft, Building2, ExternalLink, MapPin, MapPinOff, Minus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import { EmptyState } from "../../components/list-toolbar";
import { CompanyMark } from "./account-parts";
import { CandidateWhy } from "./candidate-evidence";
import { addressOf, Rating, useCandidateFacts } from "./candidate-facts";

/** What one can do with a company still to be decided. */
export type CandidateActions = {
  busy: boolean;
  failed: boolean;
  onSend: () => void;
  onDismiss: () => void;
  onExclude: () => void;
};

/** The site as a link that opens in a new tab; the address a person sees is the bare domain. */
export function SiteLink({ domain, className }: { domain: string; className?: string }) {
  return (
    <a
      href={`https://${domain}`}
      target="_blank"
      rel="noopener noreferrer"
      className={cn("inline-flex min-w-0 items-center gap-1 hover:underline", className)}
    >
      <span className="truncate">{domain}</span>
      <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
    </a>
  );
}

export function DecisionButtons({
  busy,
  failed,
  onSend,
  onDismiss,
  onExclude,
  size = "sm",
}: CandidateActions & { size?: "sm" | "default" }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button size={size} disabled={busy} onClick={onSend}>
        <Trans>Send to Accounts</Trans>
      </Button>
      <Button size={size} variant="outline" disabled={busy} onClick={onDismiss}>
        <Trans>Dismiss</Trans>
      </Button>
      <Button size={size} variant="ghost" disabled={busy} onClick={onExclude}>
        <Trans>Exclude</Trans>
      </Button>
      {failed ? (
        <span role="alert" className="text-[13px] text-destructive">
          <Trans>Couldn't do that. Try again.</Trans>
        </span>
      ) : null}
    </div>
  );
}

/** A CEP that puts a company with no address on the map. */
function PlaceByCep({
  candidate,
  onLocate,
}: {
  candidate: Candidate;
  onLocate: (id: string, postalCode: string) => Promise<void>;
}) {
  const { t } = useLingui();
  const [cep, setCep] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !cep.trim()) return;
    setBusy(true);
    setFailed(false);
    try {
      await onLocate(candidate.id, cep.trim());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <form onSubmit={(event) => void submit(event)} className="flex items-center gap-2">
        <Input
          aria-label={t`CEP of ${candidate.name}`}
          placeholder={t`CEP`}
          inputMode="numeric"
          value={cep}
          onChange={(event) => {
            setCep(event.target.value);
            setFailed(false);
          }}
          className="max-w-32"
        />
        <Button type="submit" size="sm" variant="outline" disabled={busy || !cep.trim()}>
          <Trans>Add CEP</Trans>
        </Button>
      </form>
      {failed ? (
        <span role="alert" className="text-[13px] text-destructive">
          <Trans>No address found for this CEP.</Trans>
        </span>
      ) : null}
    </div>
  );
}

/** One company of the list: tick, logo, name, rating and place; the pointer over it marks its pin. */
function CompanyItem({
  candidate,
  pinned,
  checked,
  active,
  onCheck,
  onOpen,
  onHover,
}: {
  candidate: Candidate;
  pinned: boolean;
  checked: boolean;
  active: boolean;
  onCheck: (on: boolean) => void;
  onOpen: () => void;
  onHover: (on: boolean) => void;
}) {
  const { t } = useLingui();
  const place = [candidate.location?.city, candidate.location?.state].filter(Boolean).join(" - ");
  return (
    <li
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      className={cn(
        "flex min-h-12 items-center gap-2.5 rounded-[8px] px-2 py-1.5 transition-colors duration-[120ms] motion-reduce:transition-none",
        active || checked ? "bg-foreground/[0.07]" : "hover:bg-foreground/[0.04]",
      )}
    >
      <Checkbox
        aria-label={t`Select ${candidate.name}`}
        checked={checked}
        onCheckedChange={onCheck}
      />
      <CompanyMark name={candidate.name} domain={candidate.domain} className="size-8" />
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 flex-col text-left">
        <span className="truncate text-[14px] leading-5 font-medium">{candidate.name}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted-foreground">
          <Rating candidate={candidate} />
          {place ? <span className="truncate">{place}</span> : <Trans>No address</Trans>}
        </span>
      </button>
      {pinned ? null : (
        <MapPinOff
          role="img"
          aria-label={t`Not on the map`}
          className="size-3.5 shrink-0 text-muted-foreground"
        />
      )}
    </li>
  );
}

/** The niche a company belongs to: its map category, or the segment it was proposed under. */
const nicheOf = (candidate: Candidate) => candidate.profile?.category ?? candidate.segment ?? "";

/** All that is known of one company, and what to do with it. */
function CompanyDetail({
  candidate,
  pinned,
  actions,
  onBack,
  onLocate,
  className,
}: {
  candidate: Candidate;
  pinned: boolean;
  actions: CandidateActions;
  onBack: () => void;
  onLocate: (id: string, postalCode: string) => Promise<void>;
  className?: string | undefined;
}) {
  const { t } = useLingui();
  const facts = useCandidateFacts(candidate);
  const address = addressOf(candidate);
  return (
    <section
      aria-label={candidate.name}
      className={cn("flex min-h-0 flex-col gap-4 overflow-auto p-4", className)}
    >
      <Button variant="ghost" size="sm" className="self-start" onClick={() => onBack()}>
        <ArrowLeft aria-hidden="true" />
        <Trans>Back</Trans>
      </Button>
      <div className="flex min-w-0 items-center gap-3">
        <CompanyMark
          name={candidate.name}
          domain={candidate.domain}
          className="size-12 text-base"
        />
        <div className="flex min-w-0 flex-col">
          <h2 className="truncate text-base font-medium">{candidate.name}</h2>
          {candidate.domain ? (
            <SiteLink domain={candidate.domain} className="text-sm text-muted-foreground" />
          ) : null}
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <Rating candidate={candidate} />
            {nicheOf(candidate) ? <span className="truncate">{nicheOf(candidate)}</span> : null}
          </span>
        </div>
      </div>
      <DecisionButtons {...actions} />
      <div className="flex flex-col gap-1.5 text-sm">
        <span className="flex items-start gap-2">
          <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {address || (
            <span className="text-muted-foreground">
              <Trans>No address</Trans>
            </span>
          )}
        </span>
        {candidate.profile?.mapsUrl ? (
          <a
            href={candidate.profile.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 self-start text-xs text-muted-foreground hover:underline"
          >
            <Trans>Open in Google Maps</Trans>
            <ExternalLink aria-hidden="true" className="size-3" />
          </a>
        ) : null}
        {pinned ? null : <PlaceByCep candidate={candidate} onLocate={onLocate} />}
      </div>
      {candidate.description ? (
        <p className="text-sm text-muted-foreground">{candidate.description}</p>
      ) : null}
      <dl className="ui-card grid grid-cols-2 gap-x-4 gap-y-3 p-3.5">
        {facts.map((fact) => (
          <div
            key={fact.label}
            className={cn("flex min-w-0 flex-col gap-0.5", fact.wide && "col-span-2")}
          >
            <dt className="text-[12px] text-muted-foreground">{fact.label}</dt>
            <dd className="text-sm break-words">{fact.value}</dd>
          </div>
        ))}
        <div className="col-span-2 flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">{t`Why`}</dt>
          <dd className="text-sm">
            <CandidateWhy candidate={candidate} />
          </dd>
        </div>
      </dl>
    </section>
  );
}

export type CompanyPanelEmptyState = {
  title: string;
  description?: string | undefined;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  problem?: boolean | undefined;
};

/**
 * The companies found, floating over the map: grouped by niche, each with its logo, rating and place. Several can be
 * ticked to send or dismiss together; one opened shows all that is known of it and what to do with it.
 */
export function CompanyPanel({
  candidates,
  pinned,
  picked,
  active,
  opened,
  busy,
  actionsOf,
  onPick,
  onPickAll,
  onSendPicked,
  onDismissPicked,
  onOpen,
  onHover,
  onLocate,
  onMinimize,
  emptyState,
  notice,
  className,
}: {
  candidates: Candidate[];
  /** The ids that have a pin. */
  pinned: ReadonlySet<string>;
  picked: ReadonlySet<string>;
  active: string | undefined;
  opened: Candidate | undefined;
  busy: boolean;
  actionsOf: (candidate: Candidate) => CandidateActions;
  onPick: (id: string, on: boolean) => void;
  onPickAll: (on: boolean) => void;
  onSendPicked: () => void;
  onDismissPicked: () => void;
  onOpen: (id: string | null) => void;
  onHover: (id: string | undefined) => void;
  onLocate: (id: string, postalCode: string) => Promise<void>;
  /** Folds the list into a corner of the map, to see the map whole. */
  onMinimize?: (() => void) | undefined;
  /** Context-aware empty state when a search returned nothing or filters hid existing candidates. */
  emptyState?: CompanyPanelEmptyState | undefined;
  /** Compact inline notice shown above the list when an active round hit an error. */
  notice?: { text: string; problem?: boolean } | undefined;
  className?: string;
}) {
  const { t } = useLingui();

  if (opened) {
    return (
      <CompanyDetail
        candidate={opened}
        pinned={pinned.has(opened.id)}
        actions={actionsOf(opened)}
        onBack={() => onOpen(null)}
        onLocate={onLocate}
        className={className}
      />
    );
  }

  const groups = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const niche = nicheOf(candidate);
    groups.set(niche, [...(groups.get(niche) ?? []), candidate]);
  }
  // The largest niches first; companies of no known niche last.
  const ordered = [...groups].sort(
    ([a, left], [b, right]) => Number(a === "") - Number(b === "") || right.length - left.length,
  );
  const everyone = candidates.length > 0 && candidates.every((item) => picked.has(item.id));
  const count = candidates.length;

  return (
    <section aria-label={t`Companies found`} className={cn("flex min-h-0 flex-col", className)}>
      <div className="flex min-h-12 shrink-0 items-center gap-2.5 px-4 py-2 shadow-[inset_0_-0.5px_0_var(--border)]">
        <Checkbox
          aria-label={t`Select all`}
          checked={everyone}
          disabled={count === 0}
          onCheckedChange={onPickAll}
        />
        {picked.size > 0 ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[12px] font-medium text-primary tabular-nums">
              {t`${picked.size} selected`}
            </span>
            <Button size="xs" disabled={busy} onClick={onSendPicked}>
              <Trans>Send to Accounts</Trans>
            </Button>
            <Button size="xs" variant="outline" disabled={busy} onClick={onDismissPicked}>
              <Trans>Dismiss</Trans>
            </Button>
          </div>
        ) : (
          <span className="text-[13px] font-medium">
            {count === 1 ? t`${count} company` : t`${count} companies`}
          </span>
        )}
        {onMinimize ? (
          <IconTooltip label={t`Minimize`}>
            <Button
              size="icon-xs"
              variant="ghost"
              className="ml-auto shrink-0"
              aria-label={t`Minimize`}
              onClick={onMinimize}
            >
              <Minus aria-hidden="true" />
            </Button>
          </IconTooltip>
        ) : null}
      </div>
      {notice && count > 0 ? (
        <div
          role={notice.problem ? "alert" : "status"}
          data-testid="discovery-panel-notice"
          className={cn(
            "border-b border-border/60 px-3 py-2 text-xs leading-snug",
            notice.problem
              ? "bg-destructive/10 text-destructive"
              : "bg-muted/40 text-muted-foreground",
          )}
        >
          {notice.text}
        </div>
      ) : null}
      {count === 0 ? (
        emptyState ? (
          <div
            role={emptyState.problem ? "alert" : "status"}
            className="flex flex-1 flex-col justify-center"
          >
            <EmptyState
              testId="discovery-empty-notice"
              className="py-10"
              icon={
                <Building2
                  aria-hidden="true"
                  className={emptyState.problem ? "text-destructive" : undefined}
                />
              }
              title={
                <span className={emptyState.problem ? "text-destructive" : undefined}>
                  {emptyState.title}
                </span>
              }
              description={emptyState.description}
              action={
                emptyState.actionLabel && emptyState.onAction ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    onClick={emptyState.onAction}
                  >
                    {emptyState.actionLabel}
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <EmptyState
            className="py-10"
            icon={<Building2 aria-hidden="true" />}
            title={<Trans>No companies to review</Trans>}
          />
        )
      ) : (
        <div className="rk-scroll min-h-0 flex-1 overflow-auto px-1.5 py-1.5">
          {ordered.map(([niche, members]) => (
            <Disclosure
              key={niche || "-"}
              defaultOpen
              className="py-1"
              summaryClassName="h-[30px] w-full justify-between rounded-[6px] px-2 text-[13px] leading-[18px] font-medium text-muted-foreground hover:bg-foreground/[0.04]"
              summary={
                <span className="flex items-center gap-1.5">
                  {niche || t`Other`}
                  <span className="tabular-nums">{members.length}</span>
                </span>
              }
            >
              <ul className="flex flex-col">
                {members.map((candidate) => (
                  <CompanyItem
                    key={candidate.id}
                    candidate={candidate}
                    pinned={pinned.has(candidate.id)}
                    checked={picked.has(candidate.id)}
                    active={active === candidate.id}
                    onCheck={(on) => onPick(candidate.id, on)}
                    onOpen={() => onOpen(candidate.id)}
                    onHover={(on) => onHover(on ? candidate.id : undefined)}
                  />
                ))}
              </ul>
            </Disclosure>
          ))}
        </div>
      )}
    </section>
  );
}
