import type { CommitteeRole, Contact } from "@althius/contracts";
import { COMMITTEE_ROLES } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { isGenericContact } from "../../lib/accounts/generic-contact";
import { SectionEmpty } from "./account-section";
import { ContactPhoto } from "./contact-photo";

function useRoleLabel() {
  const { t } = useLingui();
  const labels: Record<CommitteeRole, string> = {
    decision_maker: t`Decision maker`,
    champion: t`Champion`,
    influencer: t`Influencer`,
    other: t`Other`,
  };
  return (role: CommitteeRole) => labels[role];
}

/** Suggested people to accept or discard, then the accepted ones under their role. */
export function AccountCommittee({
  contacts,
  onDecide,
}: {
  contacts: Contact[];
  onDecide: (id: string, status: "accepted" | "discarded") => Promise<void>;
}) {
  const roleLabel = useRoleLabel();
  const sortContacts = (list: Contact[]) =>
    [...list].sort((a, b) => {
      const aGen = isGenericContact(a);
      const bGen = isGenericContact(b);
      if (aGen === bGen) return 0;
      return aGen ? 1 : -1;
    });

  const rawSuggested = contacts.filter((contact) => contact.committeeStatus === "suggested");
  const suggested = sortContacts(rawSuggested);
  const members = contacts.filter((contact) => contact.committeeStatus !== "suggested");
  const groups = [...COMMITTEE_ROLES, null]
    .map((role) => ({
      role,
      people: sortContacts(members.filter((contact) => contact.committeeRole === role)),
    }))
    .filter((group) => group.people.length > 0);

  if (suggested.length === 0 && groups.length === 0) {
    return (
      <SectionEmpty>
        <Trans>No one in the committee</Trans>
      </SectionEmpty>
    );
  }
  return (
    <>
      {suggested.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {suggested.map((contact) => (
            <li
              key={contact.id}
              data-contact-id={contact.id}
              className="ui-card flex items-center justify-between gap-3 px-3 py-2 text-sm transition-colors data-[found=true]:bg-primary/[0.08]"
            >
              <span className="flex min-w-0 items-center gap-2">
                <ContactPhoto person={contact} />
                <span className="min-w-0 truncate">
                  {contact.name}
                  {contact.committeeRole ? (
                    <span className="text-muted-foreground">
                      {" · "}
                      {roleLabel(contact.committeeRole)}
                    </span>
                  ) : null}
                  {isGenericContact(contact) ? (
                    <span className="ml-2 inline-flex items-center rounded-full bg-foreground/[0.06] px-2 py-0.5 text-xs font-normal text-muted-foreground">
                      <Trans>Generic contact</Trans>
                    </span>
                  ) : null}
                </span>
              </span>
              <span className="flex shrink-0 gap-2">
                <Button size="sm" onClick={() => void onDecide(contact.id, "accepted")}>
                  <Trans>Accept</Trans>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void onDecide(contact.id, "discarded")}
                >
                  <Trans>Discard</Trans>
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {groups.map(({ role, people }) => (
        <section key={role ?? "unclassified"} className="flex flex-col gap-1">
          <h2 className="font-sans text-[12px] font-medium text-muted-foreground">
            {role ? roleLabel(role) : <Trans>Other</Trans>}
          </h2>
          <ul className="flex flex-col gap-0.5 text-sm">
            {people.map((contact) => (
              <li
                key={contact.id}
                data-contact-id={contact.id}
                className="flex items-center gap-2 rounded-md transition-colors data-[found=true]:bg-accent"
              >
                <ContactPhoto person={contact} />
                <span>{contact.name}</span>
                {isGenericContact(contact) ? (
                  <span className="inline-flex items-center rounded-full bg-foreground/[0.06] px-2 py-0.5 text-xs font-normal text-muted-foreground">
                    <Trans>Generic contact</Trans>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
