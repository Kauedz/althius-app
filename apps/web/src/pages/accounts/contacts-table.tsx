import type { Contact } from "@althius/contracts";
import { Button } from "@althius/ui-web";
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
import { Link2, Mail, Pencil, Phone } from "lucide-react";
import { ContactAvatar } from "./contact-avatar";

/** A LinkedIn address that is a web address, with https added when it was typed without; anything else is not a link. */
function webAddress(value: string): string | null {
  try {
    const url = new URL(value.includes("://") ? value : `https://${value}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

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

export function ContactsTable({
  contacts,
  showCompany = true,
  onEdit,
}: {
  contacts: Contact[];
  showCompany?: boolean;
  /** With it, each row offers Edit. */
  onEdit?: (contact: Contact) => void;
}) {
  const { t } = useLingui();
  return (
    <Table className="min-w-[36rem]">
      <TableHeader>
        <TableRow>
          <TableHead>
            <Trans>Name</Trans>
          </TableHead>
          <TableHead>
            <Trans>Role</Trans>
          </TableHead>
          {showCompany ? (
            <TableHead>
              <Trans>Company</Trans>
            </TableHead>
          ) : null}
          <TableHead>
            <Trans>Channels</Trans>
          </TableHead>
          {onEdit ? (
            <TableHead>
              <span className="sr-only">
                <Trans>Actions</Trans>
              </span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {contacts.map((contact) => (
          <TableRow key={contact.id}>
            <TableCell className="font-medium">
              <span className="flex items-center gap-2">
                <ContactAvatar name={contact.name} photo={contact.photo} />
                {contact.name}
              </span>
            </TableCell>
            <TableCell className="text-muted-foreground">{contact.role ?? "—"}</TableCell>
            {showCompany ? <TableCell>{contact.accountName}</TableCell> : null}
            <TableCell>
              <Channels contact={contact} />
            </TableCell>
            {onEdit ? (
              <TableCell>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t`Edit ${contact.name}`}
                  onClick={() => onEdit(contact)}
                >
                  <Pencil aria-hidden="true" />
                </Button>
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
