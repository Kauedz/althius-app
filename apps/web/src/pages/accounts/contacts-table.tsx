import type { Contact } from "@althius/contracts";
import { Button, Checkbox, cn, RevealTableRow } from "@althius/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@althius/ui-web/components/ui/table";
import { Trans, useLingui } from "@lingui/react/macro";
import type { LucideIcon } from "lucide-react";
import { Check, Link2, Mail, Pencil, Phone, Trash2 } from "lucide-react";
import { ColumnFilterHeader } from "../../components/ColumnFilterHeader";
import { webAddress } from "../../lib/accounts/contact-links";
import { useContactOriginLabel } from "../../lib/accounts/contact-origin";
import type { ColumnFilters, ColumnValues } from "../../lib/column-filters";
import { distinctValues } from "../../lib/column-filters";
import { useCopyText } from "../../lib/copy-text";
import { ContactLink } from "./account-parts";
import { ContactPhoto } from "./contact-photo";
import { FIRST_CELL, FIRST_HEAD, HEAD } from "./table-style";
import { WatchButton } from "./watch-button";

function ChannelIcon({ Icon, label }: { Icon: LucideIcon; label: string }) {
  return (
    <span role="img" aria-label={label}>
      <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}

/** An e-mail or a phone: the icon copies the value, and shows a check for a moment so the person knows it did. */
function CopyChannel({
  Icon,
  label,
  value,
  title,
}: {
  Icon: LucideIcon;
  label: string;
  value: string;
  title: string;
}) {
  const { t } = useLingui();
  const [copied, copy] = useCopyText();
  return (
    <button
      type="button"
      title={copied ? t`Copied` : title}
      aria-label={copied ? t`Copied` : label}
      onClick={() => copy(value)}
      className="rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {copied ? (
        <Check size={16} strokeWidth={1.8} aria-hidden="true" />
      ) : (
        <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
      )}
    </button>
  );
}

function Channels({ contact }: { contact: Contact }) {
  const { t } = useLingui();
  const originLabel = useContactOriginLabel();
  // The value, and under what name it was found: shown when the person points at the icon.
  const titled = (value: string | null, origin: Parameters<typeof originLabel>[0]) => {
    const from = originLabel(origin);
    return value ? (from ? `${value} · ${from}` : value) : undefined;
  };
  const linkedin = contact.linkedinUrl ? webAddress(contact.linkedinUrl) : null;
  const channels = [
    {
      value: contact.email,
      href: null,
      copy: true,
      Icon: Mail,
      label: t`Copy email`,
      external: false,
      title: titled(contact.email, contact.provenance?.email),
    },
    {
      value: contact.phone,
      href: null,
      copy: true,
      Icon: Phone,
      label: t`Copy phone`,
      external: false,
      title: titled(contact.phone, contact.provenance?.phone),
    },
    {
      value: contact.linkedinUrl,
      href: linkedin,
      copy: false,
      Icon: Link2,
      label: t`LinkedIn`,
      external: true,
      title: titled(contact.linkedinUrl, contact.provenance?.linkedinUrl),
    },
  ].filter((channel) => channel.value);
  if (channels.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex items-center gap-2 text-muted-foreground">
      {channels.map(({ Icon, label, value, href, external, title, copy }) => {
        if (copy && value) {
          return (
            <CopyChannel
              key={label}
              Icon={Icon}
              label={label}
              value={value}
              title={title ?? value}
            />
          );
        }
        return href ? (
          <a
            key={label}
            href={href}
            title={title ?? value ?? undefined}
            {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            className="rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ChannelIcon Icon={Icon} label={label} />
          </a>
        ) : (
          <span key={label} title={title ?? value ?? undefined}>
            <ChannelIcon Icon={Icon} label={label} />
          </span>
        );
      })}
    </span>
  );
}

export type ContactColumn = "name" | "role" | "company" | "channels";

/** What each column holds for a contact, in the reader's words, so a filter can list it and apply it. */
export function useContactColumns(): Record<ContactColumn, ColumnValues<Contact>> {
  const { t } = useLingui();
  return {
    name: (contact) => contact.name,
    role: (contact) => contact.role ?? "",
    company: (contact) => contact.accountName,
    channels: (contact) => [
      ...(contact.email ? [t`Email`] : []),
      ...(contact.phone ? [t`Phone`] : []),
      ...(contact.linkedinUrl ? [t`LinkedIn`] : []),
    ],
  };
}

export function ContactsTable({
  contacts,
  showCompany = true,
  onEdit,
  onDelete,
  watch,
  selection,
  filters,
}: {
  contacts: Contact[];
  showCompany?: boolean;
  /** With it, each row offers Edit. */
  onEdit?: (contact: Contact) => void;
  /** With it, each row offers Delete. */
  onDelete?: (contact: Contact) => void;
  /** With it each row offers to hear, or not, when the contact replies. */
  watch?: {
    watching: ReadonlyMap<string, boolean>;
    onChange: (contactId: string, next: boolean) => void;
  };
  /** With it each row can be ticked, to act on several contacts at once. */
  selection?: { ids: ReadonlySet<string>; onChange: (ids: Set<string>) => void };
  /** With it each column title opens a filter over the values the column holds in `contacts`. */
  filters?: {
    /** Every contact the table could show, so a filter keeps listing the values it has hidden. */
    all: readonly Contact[];
    ticked: ColumnFilters;
    onChange: (column: ContactColumn, ticked: Set<string> | null) => void;
  };
}) {
  const { t } = useLingui();
  const columns = useContactColumns();
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selection?.ids);
    if (on) next.add(id);
    else next.delete(id);
    selection?.onChange(next);
  };
  const everyone =
    contacts.length > 0 && contacts.every((contact) => selection?.ids.has(contact.id));
  const actions = Boolean(onEdit ?? onDelete ?? watch);
  const title = (column: ContactColumn, label: string) =>
    filters ? (
      <ColumnFilterHeader
        label={label}
        values={distinctValues(filters.all, columns[column])}
        ticked={filters.ticked[column]}
        onChange={(ticked) => filters.onChange(column, ticked)}
      />
    ) : (
      label
    );
  return (
    <Table className="min-w-0 [&_td:not(:first-child)]:break-words [&_td:not(:first-child)]:whitespace-normal">
      <TableHeader>
        <TableRow>
          <TableHead className={FIRST_HEAD}>
            <span className="flex items-center gap-2.5">
              {selection ? (
                <Checkbox
                  aria-label={t`Select all`}
                  checked={everyone}
                  onCheckedChange={(on) =>
                    selection.onChange(
                      on ? new Set(contacts.map((contact) => contact.id)) : new Set(),
                    )
                  }
                />
              ) : null}
              {title("name", t`Name`)}
            </span>
          </TableHead>
          <TableHead className={HEAD}>{title("role", t`Role`)}</TableHead>
          {showCompany ? (
            <TableHead className={HEAD}>{title("company", t`Company`)}</TableHead>
          ) : null}
          <TableHead className={HEAD}>{title("channels", t`Channels`)}</TableHead>
          {actions ? (
            <TableHead className={HEAD}>
              <span className="sr-only">
                <Trans>Actions</Trans>
              </span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {contacts.map((contact, index) => (
          <RevealTableRow
            key={contact.id}
            index={index}
            data-contact-id={contact.id}
            className="h-11 transition-colors data-[found=true]:bg-accent"
          >
            <TableCell className={cn(FIRST_CELL, "font-medium")}>
              <span className="flex min-w-0 items-center gap-2.5">
                {selection ? (
                  <Checkbox
                    aria-label={t`Select ${contact.name}`}
                    checked={selection.ids.has(contact.id)}
                    onCheckedChange={(on) => toggle(contact.id, on)}
                  />
                ) : null}
                <ContactPhoto person={contact} />
                {showCompany ? (
                  <ContactLink
                    accountId={contact.accountId}
                    contactId={contact.id}
                    name={contact.name}
                  />
                ) : (
                  <span className="truncate">{contact.name}</span>
                )}
                {contact.committeeStatus === "suggested" ? (
                  <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">
                    <Trans>Suggested</Trans>
                  </span>
                ) : null}
              </span>
            </TableCell>
            <TableCell className="text-muted-foreground">{contact.role ?? "—"}</TableCell>
            {showCompany ? <TableCell>{contact.accountName}</TableCell> : null}
            <TableCell>
              <Channels contact={contact} />
            </TableCell>
            {actions ? (
              <TableCell>
                <span className="flex items-center gap-1">
                  {watch ? (
                    <WatchButton
                      watching={watch.watching.get(contact.id) ?? false}
                      onChange={(next) => watch.onChange(contact.id, next)}
                    />
                  ) : null}
                  {onEdit ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t`Edit ${contact.name}`}
                      onClick={() => onEdit(contact)}
                    >
                      <Pencil aria-hidden="true" />
                    </Button>
                  ) : null}
                  {onDelete ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t`Delete ${contact.name}`}
                      onClick={() => onDelete(contact)}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  ) : null}
                </span>
              </TableCell>
            ) : null}
          </RevealTableRow>
        ))}
      </TableBody>
    </Table>
  );
}
