import { Trans, useLingui } from "@lingui/react/macro";
import type { Contact } from "@rakazo/contracts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@rakazo/ui-web/components/ui/table";
import { Link2, Mail, Phone } from "lucide-react";

function Channels({ contact }: { contact: Contact }) {
  const { t } = useLingui();
  const channels = [
    { present: contact.email, Icon: Mail, label: t`Email` },
    { present: contact.phone, Icon: Phone, label: t`Phone` },
    { present: contact.linkedinUrl, Icon: Link2, label: t`LinkedIn` },
  ].filter((channel) => channel.present);
  if (channels.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex items-center gap-2 text-muted-foreground">
      {channels.map(({ Icon, label }) => (
        <span key={label} role="img" aria-label={label} title={label}>
          <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
        </span>
      ))}
    </span>
  );
}

export function ContactsTable({
  contacts,
  showCompany = true,
}: {
  contacts: Contact[];
  showCompany?: boolean;
}) {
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
        </TableRow>
      </TableHeader>
      <TableBody>
        {contacts.map((contact) => (
          <TableRow key={contact.id}>
            <TableCell className="font-medium">{contact.name}</TableCell>
            <TableCell className="text-muted-foreground">{contact.role ?? "—"}</TableCell>
            {showCompany ? <TableCell>{contact.accountName}</TableCell> : null}
            <TableCell>
              <Channels contact={contact} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
