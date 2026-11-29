import type {
  AccountDetail,
  AccountLinkNetwork,
  AccountLocation,
  AssignableAccountStage,
  Contact,
  SetLocationInput,
} from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { AccountLocationSection } from "./account-location";
import { FitLabel, SignalScoreGauge } from "./account-parts";
import { OwnerPicker, StagePicker } from "./account-pickers";
import { AccountProfileRows } from "./account-profiles";
import { AccountRegistry } from "./account-registry";
import { AccountSection, SectionEmpty } from "./account-section";
import { AccountSite } from "./account-site";
import { ContactAvatar } from "./contact-avatar";

const PEOPLE_PREVIEW_LIMIT = 6;

function DetailRow({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <>
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </>
  );
}

/** Right-hand sidebar of an account page: Details, People summary, Location and Federal Revenue. */
export function AccountSidebar({
  account,
  contacts,
  activeContacts,
  members,
  canTransfer,
  archived,
  onMove,
  onWin,
  onTransfer,
  onSite,
  onLink,
  onLocationSave,
  onLocationLookup,
  onRegistryRefresh,
  onRegistryClear,
  onOpenContacts,
  onFocusContact,
}: {
  account: AccountDetail;
  contacts: Contact[];
  activeContacts: Contact[];
  members: ReadonlyArray<{ userId: string; name: string }>;
  canTransfer: boolean;
  archived: boolean;
  onMove: (stage: AssignableAccountStage) => Promise<void>;
  onWin: (won: boolean) => Promise<void>;
  onTransfer: (userId: string) => Promise<void>;
  onSite: (domain: string | null) => Promise<void>;
  onLink: (network: AccountLinkNetwork, value: string | null) => Promise<void>;
  onLocationSave: (input: Omit<SetLocationInput, "id">) => Promise<void>;
  onLocationLookup: (postalCode: string) => Promise<AccountLocation | null>;
  onRegistryRefresh: (cnpj: string | undefined) => Promise<void>;
  onRegistryClear: () => Promise<void>;
  onOpenContacts: () => void;
  onFocusContact: (contactId: string) => void;
}) {
  const { t, i18n } = useLingui();
  const previewPeople = activeContacts.slice(0, PEOPLE_PREVIEW_LIMIT);
  const suggestedCount = contacts.length - activeContacts.length;
  const createdLabel = account.createdAt
    ? new Date(account.createdAt).toLocaleDateString(i18n?.locale)
    : null;

  return (
    <aside
      aria-label={t`Account details`}
      className="ui-card flex flex-col px-4 pt-4 lg:sticky lg:top-2"
    >
      <AccountSection id="details" title={<Trans>Details</Trans>} className="pt-0 pb-5">
        <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5">
          <DetailRow label={<Trans>Stage</Trans>}>
            <StagePicker
              account={account}
              onMove={archived ? undefined : onMove}
              onWin={archived ? undefined : onWin}
            />
          </DetailRow>
          <DetailRow label={<Trans>Owner</Trans>}>
            <OwnerPicker
              account={account}
              members={members}
              canTransfer={canTransfer}
              onTransfer={onTransfer}
            />
          </DetailRow>
          <DetailRow label={<Trans>Fit</Trans>}>
            <FitLabel fit={account.fit} />
          </DetailRow>
          <DetailRow label={<Trans>Heat</Trans>}>
            <SignalScoreGauge score={account.signalScore ?? 0} />
          </DetailRow>
          <DetailRow label={<Trans>Segment</Trans>}>
            <span className="block truncate">{account.segment ?? "—"}</span>
          </DetailRow>
          <DetailRow label={<Trans>Website</Trans>}>
            <AccountSite domain={account.domain} archived={archived} onSave={onSite} />
          </DetailRow>
          <AccountProfileRows links={account.links} archived={archived} onSave={onLink} />
          <DetailRow label={<Trans>Last contact</Trans>}>
            {account.lastContactAt ? (
              new Date(account.lastContactAt).toLocaleDateString(i18n?.locale)
            ) : (
              <span className="text-muted-foreground">
                <Trans>Never</Trans>
              </span>
            )}
          </DetailRow>
          {account.createdByName ? (
            <DetailRow label={<Trans>Created by</Trans>}>
              <span className="block truncate">{account.createdByName}</span>
            </DetailRow>
          ) : null}
          {createdLabel ? (
            <DetailRow label={<Trans>Created</Trans>}>
              <span>{createdLabel}</span>
            </DetailRow>
          ) : null}
        </dl>
      </AccountSection>

      <AccountSection
        id="people"
        title={<Trans>People</Trans>}
        count={activeContacts.length || undefined}
        action={
          activeContacts.length > 0 ? (
            <Button variant="ghost" size="xs" onClick={onOpenContacts}>
              <Trans>See all</Trans>
            </Button>
          ) : null
        }
        className="py-5"
      >
        {previewPeople.length === 0 ? (
          <SectionEmpty>
            <Trans>No contacts yet</Trans>
          </SectionEmpty>
        ) : (
          <ul className="flex flex-col gap-2">
            {previewPeople.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  onClick={() => onFocusContact(person.id)}
                  className="flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-1.5 py-1 text-left transition-colors duration-[120ms] hover:bg-foreground/[0.04]"
                >
                  <ContactAvatar name={person.name} photo={person.photo} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {person.name}
                    </span>
                    {person.role ? (
                      <span className="block truncate text-xs text-muted-foreground">
                        {person.role}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {suggestedCount > 0 ? (
          <button
            type="button"
            onClick={onOpenContacts}
            className="w-fit cursor-pointer text-xs text-link hover:underline"
          >
            <Trans>{suggestedCount} suggestions in committee</Trans>
          </button>
        ) : null}
      </AccountSection>

      <AccountSection id="location" title={<Trans>Location</Trans>} className="py-5">
        <AccountLocationSection
          location={account.location}
          legalIdentifier={account.legalIdentifier}
          onSave={onLocationSave}
          onLookup={onLocationLookup}
          onCompleteFromRegistry={() => onRegistryRefresh(undefined)}
        />
      </AccountSection>

      <AccountSection
        id="registry"
        title={<Trans>Federal Revenue</Trans>}
        className="border-b-0 py-5"
      >
        <AccountRegistry
          legalIdentifier={account.legalIdentifier}
          registry={account.registry}
          onRefresh={onRegistryRefresh}
          onClear={onRegistryClear}
        />
      </AccountSection>
    </aside>
  );
}
