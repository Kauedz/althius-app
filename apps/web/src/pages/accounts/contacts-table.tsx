import type { Contact } from "@althius/contracts";
import { Button, Checkbox, cn } from "@althius/ui-web";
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
import { Link2, Mail, Pencil, Phone, Trash2 } from "lucide-react";
import { ColumnFilterHeader } from "../../components/ColumnFilterHeader";
import { webAddress } from "../../lib/accounts/contact-links";
import type { ColumnFilters, ColumnValues } from "../../lib/column-filters";
import { distinctValues } from "../../lib/column-filters";
import { ContactLink } from "./account-parts";
import { ContactPhoto } from "./contact-photo";

function ChannelIcon({ Icon, label }: { Icon: LucideIcon; label: string }) {
  return (
    <span role="img" aria-label={label}>
      <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}

function Channels({ contact }: { contact: Contact }) {
  const { t } = useLingui();
  const linkedin = contact.linkedinUrl ? webAddress(contact.linkedinUrl) : null;
  const channels = [
    {
      value: contact.email,
      href: contact.email ? `mailto:${contact.email}` : null,
      Icon: Mail,
      label: t`Email`,
      external: false,
    },
    {
      value: contact.phone,
      href: contact.phone ? `tel:${contact.phone.replace(/[^\d+]/g, "")}` : null,
      Icon: Phone,
      label: t`Phone`,
      external: false,
    },
    {
      value: contact.linkedinUrl,
      href: linkedin,
      Icon: Link2,
      label: t`LinkedIn`,
      external: true,
    },
  ].filter((channel) => channel.value);
  if (channels.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex items-center gap-2 text-muted-foreground">
      {channels.map(({ Icon, label, value, href, external }) => {
        return href ? (
          <a
            key={label}
            href={href}
            title={value ?? undefined}
            {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            className="rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ChannelIcon Icon={Icon} label={label} />
          </a>
        ) : (
          <span key={label} title={value ?? undefined}>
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

// The header stays put on vertical scroll and the name column on horizontal scroll, as in the accounts table.
const HEAD = "sticky top-0 z-2 bg-background text-xs font-normal text-muted-foreground";
const FIRST_HEAD = cn(HEAD, "left-0 z-3");
const FIRST_CELL = "sticky left-0 z-1 bg-background";

export function ContactsTable({
  contacts,
  showCompany = true,
  onEdit,
  onDelete,
  selection,
  filters,
}: {
  contacts: Contact[];
  showCompany?: boolean;
  /** With it, each row offers Edit. */
  onEdit?: (contact: Contact) => void;
  /** With it, each row offers Delete. */
  onDelete?: (contact: Contact) => void;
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
  const actions = Boolean(onEdit ?? onDelete);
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
    <Table className="min-w-[36rem]">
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
        {contacts.map((contact) => (
          <TableRow
            key={contact.id}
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
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
