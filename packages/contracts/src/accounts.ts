import * as z from "zod";
import { AccountLocationInput, AccountLocationSchema } from "./account-location.js";
import { ACCOUNT_NOTE_MAX_LENGTH, AccountCrmLinkSchema } from "./crm.js";
import { Id } from "./ids.js";

export const ACCOUNT_STAGES = [
  "discovery",
  "hot",
  "fit",
  "reaching_out",
  "replied",
  "meeting",
  "no_show",
  "in_crm",
  "discarded",
] as const;
export const AccountStageSchema = z.enum(ACCOUNT_STAGES);
export type AccountStage = z.infer<typeof AccountStageSchema>;

/** Only the CRM send puts an account in `in_crm`, so neither a person nor a bot assigns it. */
export const NO_SHOW_STAGE = "no_show" as const;
export const CRM_STAGE = "in_crm" as const;
export const AssignableAccountStageSchema = AccountStageSchema.exclude([CRM_STAGE]);
export type AssignableAccountStage = z.infer<typeof AssignableAccountStageSchema>;
export const ASSIGNABLE_ACCOUNT_STAGES = AssignableAccountStageSchema.options;

export const FitSchema = z.enum(["fit", "not_fit"]);
export type Fit = z.infer<typeof FitSchema>;

export const SIGNAL_VALIDITY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** A signal counts from its firing until it completes 30 days; one fired in the future does not count yet. */
export function isSignalValid(firedAt: string, now: Date): boolean {
  const fired = new Date(firedAt).getTime();
  if (Number.isNaN(fired)) return false;
  return fired <= now.getTime() && now.getTime() < fired + SIGNAL_VALIDITY_DAYS * DAY_MS;
}

const CNPJ_LENGTH = 14;
const CNPJ_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

function cnpjDigit(digits: number[], length: number): number {
  const weights = CNPJ_WEIGHTS.slice(CNPJ_WEIGHTS.length - length);
  const sum = weights.reduce((total, weight, index) => total + weight * (digits[index] ?? 0), 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

/** The 14 digits of a CNPJ typed with or without punctuation; null unless both check digits hold. */
export function normalizeCnpj(input: string): string | null {
  const digits = input.replace(/[.\-/\s]/g, "");
  if (!/^\d{14}$/.test(digits) || /^(\d)\1+$/.test(digits)) return null;
  const numbers = [...digits].map(Number);
  const first = cnpjDigit(numbers, CNPJ_LENGTH - 2);
  const second = cnpjDigit([...numbers.slice(0, CNPJ_LENGTH - 2), first], CNPJ_LENGTH - 1);
  return numbers[CNPJ_LENGTH - 2] === first && numbers[CNPJ_LENGTH - 1] === second ? digits : null;
}

/** 11222333000181 as 11.222.333/0001-81; anything else as it came. */
export function formatCnpj(digits: string): string {
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

/** 1133334444 as (11) 3333-4444, and 11999998888 as (11) 99999-8888; anything else as it came. */
export function formatBrazilPhone(digits: string): string {
  return digits.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");
}

/** A CNAE code as the Federal Revenue writes it: 0111-3/01. Shorter prefixes are written as far as they go. */
export function formatCnae(code: string): string {
  const digits = code.replace(/\D/g, "");
  if (digits.length < 5) return digits;
  if (digits.length < 6) return `${digits.slice(0, 4)}-${digits[4]}`;
  return `${digits.slice(0, 4)}-${digits[4]}/${digits.slice(5)}`;
}

export const DOMAIN_MAX_LENGTH = 253;

/** `https://www.Acme.com/pt` and `acme.com` are the same company; text with no dot is not a domain. */
export function normalizeDomain(input: string): string | null {
  let host = input.trim().toLowerCase();
  host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  host = host.split(/[/?#]/)[0] ?? "";
  host = host.slice(host.lastIndexOf("@") + 1);
  host = host.replace(/:\d*$/, "");
  host = host.replace(/^www\./, "").replace(/\.$/, "");
  if (!host || host.length > DOMAIN_MAX_LENGTH) return null;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return null;
  return host;
}

/** Normalized company name for comparison: lowercased, accents stripped, corporate suffixes and fillers removed. */
export function normalizeCompanyName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\b(ltda|s\.?a\.?|sa|brasil|brazil|me|epp|eireli)\b/gi, "")
    .replace(/[^a-z0-9]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The social profiles an account can carry, besides its site. */
export const ACCOUNT_LINK_NETWORKS = ["instagram", "x", "linkedin", "facebook"] as const;
export type AccountLinkNetwork = (typeof ACCOUNT_LINK_NETWORKS)[number];
export const ACCOUNT_LINK_MAX_LENGTH = 300;

const LINK_HOSTS: Record<AccountLinkNetwork, RegExp> = {
  instagram: /^(?:[a-z0-9-]+\.)*instagram\.com$/,
  x: /^(?:[a-z0-9-]+\.)*(?:x|twitter)\.com$/,
  linkedin: /^(?:[a-z0-9-]+\.)*linkedin\.com$/,
  facebook: /^(?:[a-z0-9-]+\.)*(?:facebook\.com|fb\.com)$/,
};
const LINK_HANDLE_URL: Record<AccountLinkNetwork, (handle: string) => string> = {
  instagram: (handle) => `https://www.instagram.com/${handle}`,
  x: (handle) => `https://x.com/${handle}`,
  linkedin: (handle) => `https://www.linkedin.com/company/${handle}`,
  facebook: (handle) => `https://www.facebook.com/${handle}`,
};

/**
 * A profile as a person writes it, an address or just the handle ("@acme"), as the address of that network, or null
 * when it is not one of that network's. Only that network's own hosts are accepted, so a link never points elsewhere.
 */
export function normalizeAccountLink(network: AccountLinkNetwork, input: string): string | null {
  const text = input.trim();
  if (!text || text.length > ACCOUNT_LINK_MAX_LENGTH) return null;
  if (/^@?[A-Za-z0-9._-]+$/.test(text)) {
    const handle = text.replace(/^@/, "");
    return handle ? LINK_HANDLE_URL[network](handle) : null;
  }
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (!LINK_HOSTS[network].test(url.hostname.toLowerCase())) return null;
  const path = url.pathname.replace(/\/+$/, "");
  if (!path) return null;
  return `https://${url.hostname.toLowerCase()}${path}`;
}

/** What is shown for each network: the address, or null when the account has none. */
export const AccountLinksSchema = z.object({
  instagram: z.string().nullable(),
  x: z.string().nullable(),
  linkedin: z.string().nullable(),
  facebook: z.string().nullable(),
});
export type AccountLinks = z.infer<typeof AccountLinksSchema>;

export const ACCOUNT_NAME_MAX_LENGTH = 200;
export const ACCOUNT_SEGMENT_MAX_LENGTH = 80;
export const SIGNAL_PHRASE_MAX_LENGTH = 300;

const Name = z.string().trim().min(1).max(ACCOUNT_NAME_MAX_LENGTH);

export const AccountSignalSummarySchema = z.object({
  phrase: z.string(),
  firedAt: z.string(),
  source: z.string().nullable(),
});

/** One person in the committee avatar stack, with their name and optional photo. String accepted for backward compatibility. */
export const CommitteeMemberSchema = z.union([
  z.string(),
  z.object({
    name: z.string(),
    photo: z.string().nullable().optional(),
  }),
]);
export type CommitteeMember = z.infer<typeof CommitteeMemberSchema>;

export const AccountSchema = z.object({
  id: Id,
  spaceId: Id,
  name: z.string(),
  domain: z.string().nullable(),
  segment: z.string().nullable(),
  fit: FitSchema.nullable(),
  stage: AccountStageSchema,
  /** When the company was won. Apart from the stage: a won account can also be In CRM. Null until then. */
  wonAt: z.string().nullable().optional(),
  hotSignals: z.number().int().nonnegative(),
  /** 0 to 100, from how many signals the account has and how recent they are. Absent from older servers. */
  signalScore: z.number().int().min(0).max(100).optional(),
  lastSignal: AccountSignalSummarySchema.nullable(),
  /** When the newest interaction happened; null until there is one. */
  lastContactAt: z.string().nullable(),
  contactCount: z.number().int().nonnegative(),
  /** How many of them a sequence can reach: an e-mail, a LinkedIn profile or a phone known to be on WhatsApp. Absent from older servers. */
  reachableContactCount: z.number().int().nonnegative().optional(),
  /** Up to three contacts, for the avatar stack. */
  committee: z.array(CommitteeMemberSchema),
  createdByBotId: Id.nullable(),
  createdByUserId: Id.nullable(),
  assignedUserId: Id.nullable().optional(),
  assignedUserName: z.string().nullable().optional(),
  /** Set while the account is archived: out of the lists, the board and the bots' tools. */
  archivedAt: z.string().nullable(),
  /** Scheduled next follow-up timestamp and optional note. */
  nextStepAt: z.string().nullable().optional(),
  nextStepNote: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Account = z.infer<typeof AccountSchema>;

/** An account with who created it, for its own page. */
/** What the public company registry says about an account's CNPJ. */
export const CompanyRegistrySchema = z.object({
  legalName: z.string(),
  tradeName: z.string().optional(),
  status: z.string(),
  openedAt: z.string().optional(),
  mainActivity: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  street: z.string().optional(),
  number: z.string().optional(),
  complement: z.string().optional(),
  district: z.string().optional(),
  /** The CEP, digits only. */
  postalCode: z.string().optional(),
  email: z.string().optional(),
  /** DDD and number, digits only, as the registry keeps them. */
  phone: z.string().optional(),
  /**
   * Every company phone and e-mail known, with where each came from ("receita", a provider, "manual"). New ones are
   * appended; the primary `phone`/`email` above is never overwritten by a later source.
   */
  contacts: z
    .array(
      z.object({
        kind: z.enum(["phone", "email"]),
        value: z.string(),
        source: z.string(),
      }),
    )
    .optional(),
  /** The main CNAE code, digits only. */
  cnaeCode: z.string().optional(),
  /** The size as the registry words it, such as "MICRO EMPRESA". */
  size: z.string().optional(),
  simples: z.boolean().optional(),
  mei: z.boolean().optional(),
  /** Share capital, in reais. */
  capital: z.number().optional(),
  /** How many partners the registry lists. Their names are not kept here: the committee search records the people as contacts. */
  partners: z.number().int().optional(),
  /** The head office, or a branch of it. */
  branch: z.enum(["matriz", "filial"]).optional(),
  /** The other activities the company declared, besides its main one. */
  secondaryCnaes: z.array(z.object({ code: z.string(), description: z.string() })).optional(),
  rating: z.number().min(0).max(5).optional(),
  reviews: z.number().int().nonnegative().optional(),
  mapsUrl: z.string().optional(),
  category: z.string().optional(),
  instagram: z.string().optional(),
});
export type CompanyRegistry = z.infer<typeof CompanyRegistrySchema>;

/**
 * Adds a company phone or e-mail to a registry record: appended to `contacts` with its source when new, and made the
 * primary only when there is none yet. Nothing already there is overwritten.
 */
export function withRegistryContact<T extends Partial<CompanyRegistry>>(
  registry: T,
  kind: "phone" | "email",
  value: string | null | undefined,
  source: string,
): T {
  const clean =
    kind === "phone" ? (value ?? "").replace(/\D/g, "") : (value ?? "").trim().toLowerCase();
  if (!clean) return registry;
  const contacts = registry.contacts ?? [];
  const known = contacts.some((entry) => entry.kind === kind && entry.value === clean);
  if (known && registry[kind]) return registry;
  return {
    ...registry,
    ...(registry[kind] ? {} : { [kind]: clean }),
    contacts: known ? contacts : [...contacts, { kind, value: clean, source }],
  };
}

/** Keeps every contact of the record before when a new registry answer replaces it. */
export function mergeRegistryContacts<T extends Partial<CompanyRegistry>>(
  before: Partial<CompanyRegistry> | null | undefined,
  next: T,
  source: string,
): T {
  let merged: T = { ...next, contacts: before?.contacts ?? next.contacts };
  if (before?.phone)
    merged = withRegistryContact(
      { ...merged, phone: before.phone },
      "phone",
      before.phone,
      "registry",
    );
  if (before?.email)
    merged = withRegistryContact(
      { ...merged, email: before.email },
      "email",
      before.email,
      "registry",
    );
  merged = withRegistryContact(merged, "phone", next.phone, source);
  merged = withRegistryContact(merged, "email", next.email, source);
  return merged;
}

export const AccountDetailSchema = AccountSchema.extend({
  createdByName: z.string().nullable(),
  assignedUserName: z.string().nullable().optional(),
  /** The CNPJ, digits only. */
  legalIdentifier: z.string().nullable(),
  registry: CompanyRegistrySchema.nullable(),
  /** Where the company is, when known. */
  location: AccountLocationSchema.nullable(),
  /** Set when the account was sent to a CRM, by the bot or by hand. */
  crmName: z.string().nullable(),
  crmUrl: z.string().nullable(),
  sentToCrmAt: z.string().nullable(),
  /** The company's record in a connected CRM, when it was found there. */
  crmLink: AccountCrmLinkSchema.nullable().optional(),
  /** Its social profiles: what a person wrote, else what the company base found for its CNPJ. */
  links: AccountLinksSchema.optional(),
});
export type AccountDetail = z.infer<typeof AccountDetailSchema>;

export const COMMITTEE_ROLES = ["decision_maker", "champion", "influencer", "other"] as const;
export const CommitteeRoleSchema = z.enum(COMMITTEE_ROLES);
export type CommitteeRole = z.infer<typeof CommitteeRoleSchema>;

export const CommitteeStatusSchema = z.enum(["suggested", "accepted", "discarded"]);
export type CommitteeStatus = z.infer<typeof CommitteeStatusSchema>;

/** Where a person can be reached besides their primary e-mail, phone and LinkedIn. A phone serves calls and WhatsApp. */
export const CONTACT_HANDLE_KINDS = ["phone", "email", "linkedin", "instagram"] as const;
export const ContactHandleKindSchema = z.enum(CONTACT_HANDLE_KINDS);
export type ContactHandleKind = z.infer<typeof ContactHandleKindSchema>;
export const ContactHandleSchema = z.object({
  id: Id,
  kind: ContactHandleKindSchema,
  value: z.string(),
  /** What the person calls it: Celular, Comercial, Pessoal. */
  label: z.string().nullable(),
});
export type ContactHandle = z.infer<typeof ContactHandleSchema>;

/**
 * Where a contact detail came from. `platform_ai` is the platform's own intelligence; `connected_app` is one of the
 * apps the workspace connected itself; `apollo` and `clay` are older records from those connections; `public_records`
 * is open data about the company; `manual` is a person typing it in; `note` is a fact read from a note.
 */
export const CONTACT_DATA_SOURCES = [
  "platform_ai",
  "connected_app",
  "apollo",
  "clay",
  "public_records",
  "manual",
  "note",
] as const;
export const ContactDataSourceSchema = z.enum(CONTACT_DATA_SOURCES);
export type ContactDataSource = z.infer<typeof ContactDataSourceSchema>;

/** `verified`: confirmed by the source; `probable`: found, not confirmed; `unverified`: given, never checked. */
export const CONTACT_DATA_CONFIDENCES = ["verified", "probable", "unverified"] as const;
export const ContactDataConfidenceSchema = z.enum(CONTACT_DATA_CONFIDENCES);
export type ContactDataConfidence = z.infer<typeof ContactDataConfidenceSchema>;

export const ContactDatumOriginSchema = z.object({
  source: ContactDataSourceSchema,
  confidence: ContactDataConfidenceSchema,
});
export type ContactDatumOrigin = z.infer<typeof ContactDatumOriginSchema>;

/** The origin and confidence of each detail of a person. A detail with no entry has no recorded origin. */
export const ContactProvenanceSchema = z.object({
  email: ContactDatumOriginSchema.optional(),
  phone: ContactDatumOriginSchema.optional(),
  linkedinUrl: ContactDatumOriginSchema.optional(),
});
export type ContactProvenance = z.infer<typeof ContactProvenanceSchema>;

export const ContactSchema = z.object({
  id: Id,
  accountId: Id,
  accountName: z.string(),
  name: z.string(),
  role: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  linkedinUrl: z.string().nullable(),
  /** Whether the phone is on WhatsApp, once asked; null until then. */
  whatsappStatus: z.enum(["valid", "unavailable"]).nullable().optional(),
  /** More phones, e-mails or profiles than the primary ones above, in the order the person set. */
  handles: z.array(ContactHandleSchema).optional(),
  /** The person's picture as a data URL, when one was found from their profile. */
  photo: z.string().nullable().optional(),
  /** Where the e-mail, the phone and the profile came from, and how sure each is. Absent for older contacts. */
  provenance: ContactProvenanceSchema.nullable().optional(),
  /** The place suggested or chosen in the buying committee. */
  committeeRole: CommitteeRoleSchema.nullable(),
  /** null for a person added by hand, who counts in the committee right away. */
  committeeStatus: CommitteeStatusSchema.nullable(),
  createdAt: z.string(),
});
export type Contact = z.infer<typeof ContactSchema>;

export const CreateAccountInput = z.object({
  name: Name,
  domain: z
    .string()
    .trim()
    .max(DOMAIN_MAX_LENGTH + 60)
    .optional(),
  cnpj: z.string().trim().optional(),
  segment: z.string().trim().max(ACCOUNT_SEGMENT_MAX_LENGTH).optional(),
  fit: FitSchema.optional(),
  stage: AssignableAccountStageSchema.default("discovery"),
  assignedUserId: Id.optional(),
});
export type CreateAccountInput = z.infer<typeof CreateAccountInput>;

export const TransferAccountInput = z.object({
  id: Id,
  assignedUserId: Id,
});
export type TransferAccountInput = z.infer<typeof TransferAccountInput>;

export const UpdateAccountInput = z.object({
  id: Id,
  name: Name.optional(),
  domain: z.string().trim().nullable().optional(),
  cnpj: z.string().trim().nullable().optional(),
  segment: z.string().trim().max(ACCOUNT_SEGMENT_MAX_LENGTH).nullable().optional(),
  fit: FitSchema.nullable().optional(),
  /** A profile to set, or null to take it off. A network left out is not touched. */
  links: z
    .object({
      instagram: z.string().trim().max(ACCOUNT_LINK_MAX_LENGTH).nullable().optional(),
      x: z.string().trim().max(ACCOUNT_LINK_MAX_LENGTH).nullable().optional(),
      linkedin: z.string().trim().max(ACCOUNT_LINK_MAX_LENGTH).nullable().optional(),
      facebook: z.string().trim().max(ACCOUNT_LINK_MAX_LENGTH).nullable().optional(),
    })
    .optional(),
});
export type UpdateAccountInput = z.infer<typeof UpdateAccountInput>;

/** The address typed by a person; what is saved here is never overwritten by a later lookup. */
export const SetLocationInput = AccountLocationInput.extend({ id: Id });
export type SetLocationInput = z.infer<typeof SetLocationInput>;

/** Asks what a CEP says, without saving it, so the person can check it and save. */
export const LookupLocationInput = z.object({ id: Id, postalCode: z.string().trim().max(20) });
export type LookupLocationInput = z.infer<typeof LookupLocationInput>;

export const ArchiveAccountInput = z.object({ id: Id });
export type ArchiveAccountInput = z.infer<typeof ArchiveAccountInput>;

/** Without a CNPJ the one already on the account is looked up again. */
export const RefreshRegistryInput = z.object({
  id: Id,
  cnpj: z.string().trim().max(40).optional(),
});
export type RefreshRegistryInput = z.infer<typeof RefreshRegistryInput>;

export const CRM_NAME_MAX_LENGTH = 80;

/** The account is in the CRM: it leaves the funnel stages for In CRM, and the CRM is the source of truth. */
export const MarkInCrmInput = z.object({
  id: Id,
  crmName: z.string().trim().min(1).max(CRM_NAME_MAX_LENGTH),
  crmUrl: z.string().trim().url().max(500).optional(),
});
export type MarkInCrmInput = z.infer<typeof MarkInCrmInput>;

export const MoveAccountInput = z.object({ id: Id, stage: AssignableAccountStageSchema });
export type MoveAccountInput = z.infer<typeof MoveAccountInput>;

/** Marks the company won, or takes that back. The stage does not change either way. */
export const WinAccountInput = z.object({ id: Id, won: z.boolean() });
export type WinAccountInput = z.infer<typeof WinAccountInput>;

/** Sets or clears the scheduled next follow-up date and note on an account. */
export const SetAccountNextStepInput = z.object({
  id: Id,
  nextStepAt: z.string().datetime().nullable().optional(),
  nextStepNote: z.string().trim().max(500).nullable().optional(),
});
export type SetAccountNextStepInput = z.infer<typeof SetAccountNextStepInput>;

export const ListAccountsInput = z.object({
  q: z.string().trim().max(200).optional(),
  stage: AccountStageSchema.optional(),
  /** true lists only the archived accounts; the default lists only the others. */
  archived: z.boolean().optional(),
  assignedUserId: Id.optional(),
  mineOnly: z.boolean().optional(),
});
export type ListAccountsInput = z.infer<typeof ListAccountsInput>;

export const CreateContactInput = z.object({
  accountId: Id,
  name: Name,
  role: z.string().trim().max(120).optional(),
  email: z.string().trim().max(254).optional(),
  phone: z.string().trim().max(60).optional(),
  linkedinUrl: z.string().trim().max(300).optional(),
  /** With a role the person arrives as a suggestion to accept or discard. */
  committeeRole: CommitteeRoleSchema.optional(),
});
export type CreateContactInput = z.infer<typeof CreateContactInput>;

/** What is sent changes; what is left out stays. An empty role, e-mail, phone or LinkedIn clears it. */
export const UpdateContactInput = z.object({
  id: Id,
  name: Name.optional(),
  role: z.string().trim().max(120).optional(),
  email: z.string().trim().max(254).optional(),
  phone: z.string().trim().max(60).optional(),
  linkedinUrl: z.string().trim().max(300).optional(),
});
export type UpdateContactInput = z.infer<typeof UpdateContactInput>;

/** One more phone, e-mail or LinkedIn profile for a contact; the one it already has is not added twice. */
export const AddContactHandleInput = z.object({
  contactId: Id,
  kind: ContactHandleKindSchema,
  value: z.string().trim().min(1).max(300),
  label: z.string().trim().max(60).optional(),
});
export type AddContactHandleInput = z.infer<typeof AddContactHandleInput>;

export const RemoveContactHandleInput = z.object({ id: Id });
export type RemoveContactHandleInput = z.infer<typeof RemoveContactHandleInput>;

export const DecideContactInput = z.object({
  id: Id,
  status: z.enum(["accepted", "discarded"]),
});
export type DecideContactInput = z.infer<typeof DecideContactInput>;

export const ListContactsInput = z.object({ accountId: Id.optional() });
export type ListContactsInput = z.infer<typeof ListContactsInput>;

/** The longest excerpt of a source kept on a signal as its evidence. */
export const SIGNAL_SNIPPET_MAX_LENGTH = 500;

export const AddSignalInput = z.object({
  accountId: Id,
  phrase: z.string().trim().min(1).max(SIGNAL_PHRASE_MAX_LENGTH),
  source: z.string().trim().max(120).optional(),
  firedAt: z.string().datetime().optional(),
  /** The catalog signal it is. */
  typeId: z.string().trim().min(1).max(80).optional(),
  /** The page that shows it happened. */
  evidenceUrl: z.string().trim().url().max(2000).optional(),
  snippet: z.string().trim().max(SIGNAL_SNIPPET_MAX_LENGTH).optional(),
  /** When the source says it happened. */
  publishedAt: z.string().datetime().optional(),
  confidence: z.number().min(0).max(1).optional(),
  /** Names the evidence; the same key on the same account is the same signal. */
  dedupeKey: z.string().trim().min(1).max(200).optional(),
});
export type AddSignalInput = z.infer<typeof AddSignalInput>;

export const SignalSchema = z.object({
  id: Id,
  accountId: Id,
  phrase: z.string(),
  source: z.string().nullable(),
  firedAt: z.string(),
  /** Still inside its 30 days of validity when listed. */
  valid: z.boolean(),
  typeId: z.string().nullable().optional(),
  evidenceUrl: z.string().nullable().optional(),
  snippet: z.string().nullable().optional(),
  publishedAt: z.string().nullable().optional(),
  confidence: z.number().nullable().optional(),
  detector: z.string().nullable().optional(),
});
export type Signal = z.infer<typeof SignalSchema>;

export const ListSignalsInput = z.object({ accountId: Id });
export type ListSignalsInput = z.infer<typeof ListSignalsInput>;

export const INTERACTION_KINDS = [
  "email_sent",
  "email_received",
  "message_sent",
  "message_received",
  "call",
  "meeting",
  /** Something written down about the account that was no touch, such as what was heard at an event. */
  "note",
] as const;
export const InteractionKindSchema = z.enum(INTERACTION_KINDS);
export type InteractionKind = z.infer<typeof InteractionKindSchema>;

/** Where a touch happened, so the screen can offer the way to answer in the same place. */
export const INTERACTION_CHANNELS = ["email", "whatsapp", "linkedin", "phone"] as const;
export const InteractionChannelSchema = z.enum(INTERACTION_CHANNELS);
export type InteractionChannel = z.infer<typeof InteractionChannelSchema>;
export const INTERACTION_NOTE_MAX_LENGTH = 1000;

/**
 * Who wrote a touch down: a person by hand, a bot, a sequence step, a reply through a bridge, a public booking link,
 * or a reply read from a connected mailbox.
 */
export const INTERACTION_ORIGINS = [
  "manual",
  "bot",
  "sequence",
  "bridge",
  "booking",
  "mailbox",
] as const;
export const InteractionOriginSchema = z.enum(INTERACTION_ORIGINS);
export type InteractionOrigin = z.infer<typeof InteractionOriginSchema>;

/** Who on the workspace's side wrote a touch down: a person of it, or one of its bots. */
export const InteractionAuthorSchema = z.object({
  kind: z.enum(["user", "bot"]),
  name: z.string(),
});
export type InteractionAuthor = z.infer<typeof InteractionAuthorSchema>;

export const CALL_TRANSCRIPT_STATUSES = [
  "pending",
  "processing",
  "completed",
  "failed",
  "no_audio",
] as const;
export const CallTranscriptStatusSchema = z.enum(CALL_TRANSCRIPT_STATUSES);
export type CallTranscriptStatus = z.infer<typeof CallTranscriptStatusSchema>;

export const CALL_SUMMARY_STATUSES = [
  "pending",
  "processing",
  "completed",
  "no_model",
  "failed",
  "skipped",
] as const;
export const CallSummaryStatusSchema = z.enum(CALL_SUMMARY_STATUSES);
export type CallSummaryStatus = z.infer<typeof CallSummaryStatusSchema>;

export const CALL_NOTE_STATUSES = ["pending", "accepted", "discarded"] as const;
export const CallNoteStatusSchema = z.enum(CALL_NOTE_STATUSES);
export type CallNoteStatus = z.infer<typeof CallNoteStatusSchema>;

export const CallFollowUpDraftSchema = z.object({
  channel: z.enum(["email", "linkedin", "whatsapp"]),
  subject: z.string().trim().max(200).nullable(),
  body: z.string().trim().min(1).max(5000),
});
export type CallFollowUpDraft = z.infer<typeof CallFollowUpDraftSchema>;

/** Asynchronous transcription + client-model summary attached to a call or voice-note interaction. */
export const CallAnalysisSchema = z.object({
  id: Id,
  interactionId: Id,
  transcriptStatus: CallTranscriptStatusSchema,
  transcript: z.string().nullable(),
  transcriptError: z.string().nullable(),
  transcribedAt: z.string().nullable(),
  summaryStatus: CallSummaryStatusSchema,
  summary: z.string().nullable(),
  actionItems: z.array(z.string()),
  suggestedNote: z.string().nullable(),
  suggestedNextStep: z.string().nullable(),
  meetingAgreed: z.boolean().nullable(),
  followUpDraft: CallFollowUpDraftSchema.nullable(),
  followUpSequenceId: Id.nullable(),
  summaryError: z.string().nullable(),
  summaryModel: z.string().nullable(),
  summarizedAt: z.string().nullable(),
  noteStatus: CallNoteStatusSchema,
  acceptedNoteId: Id.nullable(),
  updatedAt: z.string(),
});
export type CallAnalysis = z.infer<typeof CallAnalysisSchema>;

export const AcceptCallNoteInput = z.object({
  interactionId: Id,
  /** Optional edited text for the account note; defaults to the suggested note from the summary. */
  body: z.string().trim().min(1).max(ACCOUNT_NOTE_MAX_LENGTH).optional(),
});
export type AcceptCallNoteInput = z.infer<typeof AcceptCallNoteInput>;

export const DiscardCallNoteInput = z.object({
  interactionId: Id,
});
export type DiscardCallNoteInput = z.infer<typeof DiscardCallNoteInput>;

export const ReprocessCallAnalysisInput = z.object({
  interactionId: Id,
});
export type ReprocessCallAnalysisInput = z.infer<typeof ReprocessCallAnalysisInput>;

export const QueueCallFollowUpInput = z.object({
  interactionId: Id,
  channel: z.enum(["email", "linkedin", "whatsapp"]).optional(),
  subject: z.string().trim().max(200).nullable().optional(),
  body: z.string().trim().min(1).max(5000).optional(),
});
export type QueueCallFollowUpInput = z.infer<typeof QueueCallFollowUpInput>;

export const InteractionSchema = z.object({
  id: Id,
  accountId: Id,
  contactId: Id.nullable(),
  kind: InteractionKindSchema,
  /** Null for a touch recorded without one, such as the ones from before channels were kept. */
  channel: InteractionChannelSchema.nullable(),
  occurredAt: z.string(),
  note: z.string().nullable(),
  /** The phone, e-mail or profile the touch went to or came from, so "open" opens that conversation. */
  address: z.string().nullable().optional(),
  /** Null for the touches from before it was kept. */
  origin: InteractionOriginSchema.nullable().optional(),
  /** Who wrote it down, when it was a person or a bot of the workspace. */
  author: InteractionAuthorSchema.nullable().optional(),
  /** A voice message the person sent; its sound is read from the interaction's audio address. */
  audio: z.object({ durationMs: z.number().int().nonnegative().nullable() }).nullable().optional(),
  /** Local Whisper transcript + client-model call summary, when processed for this interaction. */
  callAnalysis: CallAnalysisSchema.nullable().optional(),
});
export type Interaction = z.infer<typeof InteractionSchema>;

/** Puts a message that came in through a bridge on the other side: it was the owner's, or it was the person's. */
export const FlipInteractionInput = z.object({ id: Id });
export type FlipInteractionInput = z.infer<typeof FlipInteractionInput>;

export const ListInteractionsInput = z.object({ accountId: Id.optional() });
export type ListInteractionsInput = z.infer<typeof ListInteractionsInput>;

export const AccountInteractionsInput = z.object({ accountId: Id });
export type AccountInteractionsInput = z.infer<typeof AccountInteractionsInput>;

export const INBOX_CHANNELS = ["email", "linkedin", "whatsapp"] as const;
export const InboxChannelSchema = z.enum(INBOX_CHANNELS);
export type InboxChannel = z.infer<typeof InboxChannelSchema>;

export const InboxThreadStateSchema = z.object({
  id: Id,
  accountId: Id,
  contactId: Id.nullable(),
  channel: InboxChannelSchema,
  assignedUserId: Id.nullable(),
  assignedUserName: z.string().nullable(),
  lastReadAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type InboxThreadState = z.infer<typeof InboxThreadStateSchema>;

export const ListInboxThreadStatesInput = z
  .object({
    accountId: Id.optional(),
  })
  .optional();
export type ListInboxThreadStatesInput = z.infer<typeof ListInboxThreadStatesInput>;

export const MarkInboxThreadReadInput = z.object({
  accountId: Id,
  contactId: Id.nullable().optional(),
  channel: InboxChannelSchema,
  read: z.boolean().default(true),
  readThrough: z.string().datetime().optional(),
});
export type MarkInboxThreadReadInput = z.infer<typeof MarkInboxThreadReadInput>;

export const AssignInboxThreadInput = z.object({
  accountId: Id,
  contactId: Id.nullable().optional(),
  channel: InboxChannelSchema,
  assignedUserId: Id.nullable(),
});
export type AssignInboxThreadInput = z.infer<typeof AssignInboxThreadInput>;

export const SendInboxReplyInput = z.object({
  accountId: Id,
  contactId: Id.nullable().optional(),
  channel: InboxChannelSchema,
  address: z.string().trim().max(300).optional(),
  subject: z.string().trim().max(200).optional(),
  body: z.string().trim().min(1).max(5000),
});
export type SendInboxReplyInput = z.infer<typeof SendInboxReplyInput>;

/** A reply someone is told about, with what they need to read it at a glance. */
export const ReplyNoticeSchema = z.object({
  id: Id,
  accountId: Id,
  accountName: z.string(),
  contactId: Id.nullable(),
  contactName: z.string().nullable(),
  channel: InteractionChannelSchema.nullable(),
  /** A call, which has no text of its own. */
  call: z.boolean(),
  /** A voice message; its text, when transcribed, is the preview. */
  audio: z.boolean(),
  preview: z.string().nullable(),
  createdAt: z.string(),
  read: z.boolean(),
});
export type ReplyNotice = z.infer<typeof ReplyNoticeSchema>;

export const ReplyNoticesSchema = z.object({
  items: z.array(ReplyNoticeSchema),
  unread: z.number().int().nonnegative(),
});
export type ReplyNotices = z.infer<typeof ReplyNoticesSchema>;

/** The bell asks for the unread ones only; the history pages back by date. */
export const ListReplyNoticesInput = z
  .object({ unreadOnly: z.boolean().optional(), before: z.string().datetime().optional() })
  .optional();
export type ListReplyNoticesInput = z.infer<typeof ListReplyNoticesInput>;

/** Marks these notices read, or all of them when none are named. */
export const ReadReplyNoticesInput = z.object({ ids: z.array(Id).max(100).optional() });
export type ReadReplyNoticesInput = z.infer<typeof ReadReplyNoticesInput>;

/** Whether the person hears when this contact replies. */
export const ContactWatchSchema = z.object({ contactId: Id, watching: z.boolean() });
export type ContactWatch = z.infer<typeof ContactWatchSchema>;

export const SetContactWatchInput = ContactWatchSchema;
export type SetContactWatchInput = z.infer<typeof SetContactWatchInput>;

export const CreateInteractionInput = z.object({
  accountId: Id,
  contactId: Id.optional(),
  kind: InteractionKindSchema,
  channel: InteractionChannelSchema.optional(),
  occurredAt: z.string().datetime().optional(),
  note: z.string().trim().max(INTERACTION_NOTE_MAX_LENGTH).optional(),
  /** One of the contact's own addresses; the server refuses one the contact does not have. */
  address: z.string().trim().max(300).optional(),
  /** Keep an address the contact does not have yet as one more of theirs, instead of refusing it. */
  rememberAddress: z.boolean().optional(),
});
export type CreateInteractionInput = z.infer<typeof CreateInteractionInput>;

/** Most rows one import call takes. */
export const ACCOUNT_IMPORT_MAX_ROWS = 1000;

export const ACCOUNT_IMPORT_JOB_STATES = [
  "queued",
  "extracting",
  "ready",
  "importing",
  "completed",
  "failed",
] as const;
export const AccountImportJobStateSchema = z.enum(ACCOUNT_IMPORT_JOB_STATES);
export type AccountImportJobState = z.infer<typeof AccountImportJobStateSchema>;

export const AccountImportCountsSchema = z.object({
  total: z.number().int().nonnegative(),
  valid: z.number().int().nonnegative(),
  invalid: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
});
export type AccountImportCounts = z.infer<typeof AccountImportCountsSchema>;

export const AccountImportPreviewSchema = z.object({
  created: z.number().int().nonnegative(),
  ignored: z.number().int().nonnegative(),
  rejected: z.number().int().nonnegative(),
});
export type AccountImportPreview = z.infer<typeof AccountImportPreviewSchema>;

/** One line of an imported file; a bad line is refused with a reason rather than failing the file. */
export const ImportRowSchema = z.object({
  name: z.string().max(300),
  cnpj: z.string().max(40).optional(),
  domain: z.string().max(400).optional(),
  segment: z.string().max(200).optional(),
  fit: FitSchema.optional(),
  city: z.string().max(120).optional(),
  state: z.string().max(40).optional(),
  size: z.string().max(120).optional(),
  /** A person of the company; the company is made if the file names one that is not there yet. */
  contactName: z.string().max(200).optional(),
  contactRole: z.string().max(120).optional(),
  contactEmail: z.string().max(254).optional(),
  contactPhone: z.string().max(60).optional(),
  contactLinkedin: z.string().max(300).optional(),
});
export type ImportRow = z.infer<typeof ImportRowSchema>;

export const DeleteContactsInput = z.object({
  ids: z.array(Id).min(1).max(200),
});
export type DeleteContactsInput = z.infer<typeof DeleteContactsInput>;

export const ImportAccountsInput = z.object({
  rows: z.array(ImportRowSchema).min(1).max(ACCOUNT_IMPORT_MAX_ROWS),
});
export type ImportAccountsInput = z.infer<typeof ImportAccountsInput>;

export const ImportAccountsOutput = z.object({
  created: z.number().int().nonnegative(),
  existing: z.number().int().nonnegative(),
  contactsCreated: z.number().int().nonnegative(),
  contactsExisting: z.number().int().nonnegative(),
  rejected: z.array(z.object({ row: z.number().int().positive(), reason: z.string() })),
});
export type ImportAccountsOutput = z.infer<typeof ImportAccountsOutput>;

export const IMPORT_CORRELATION_STATUSES = [
  "receita_active",
  "receita_inactive",
  "existing_account",
  "not_found_receita",
  "invalid",
] as const;
export const ImportCorrelationStatusSchema = z.enum(IMPORT_CORRELATION_STATUSES);
export type ImportCorrelationStatus = z.infer<typeof ImportCorrelationStatusSchema>;

export const ImportReceitaMatchSchema = z.object({
  cnpj: z.string(),
  legalName: z.string().nullable(),
  tradeName: z.string().nullable(),
  situation: z.string().nullable(),
  active: z.boolean(),
  cnae: z.string().nullable(),
  cnaeText: z.string().nullable(),
  size: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  website: z.string().nullable(),
});
export type ImportReceitaMatch = z.infer<typeof ImportReceitaMatchSchema>;

export const ImportPreviewRowSchema = z.object({
  row: z.number().int().positive(),
  inputName: z.string(),
  inputCnpj: z.string().nullable().optional(),
  inputDomain: z.string().nullable().optional(),
  inputState: z.string().nullable().optional(),
  contactName: z.string().nullable().optional(),
  status: ImportCorrelationStatusSchema,
  reason: z.string().nullable().optional(),
  matchedBy: z.enum(["cnpj", "domain", "name", "existing"]).nullable().optional(),
  existingAccountId: Id.nullable().optional(),
  existingAccountName: z.string().nullable().optional(),
  receita: ImportReceitaMatchSchema.nullable().optional(),
  enrichedRow: ImportRowSchema,
});
export type ImportPreviewRow = z.infer<typeof ImportPreviewRowSchema>;

export const PreviewImportAccountsInput = ImportAccountsInput;
export type PreviewImportAccountsInput = z.infer<typeof PreviewImportAccountsInput>;

export const PreviewImportAccountsOutput = z.object({
  summary: z.object({
    total: z.number().int().nonnegative(),
    receitaActive: z.number().int().nonnegative(),
    receitaInactive: z.number().int().nonnegative(),
    existingAccounts: z.number().int().nonnegative(),
    notFoundReceita: z.number().int().nonnegative(),
    invalid: z.number().int().nonnegative(),
    contactsTotal: z.number().int().nonnegative(),
  }),
  items: z.array(ImportPreviewRowSchema),
});
export type PreviewImportAccountsOutput = z.infer<typeof PreviewImportAccountsOutput>;

export const AccountEventSchema = z.object({
  spaceId: Id,
  createdAt: z.string(),
  kind: z.enum(["change", "heartbeat"]).optional(),
});
export type AccountEvent = z.infer<typeof AccountEventSchema>;

/** Most accounts one list call returns, newest first. */
export const ACCOUNT_LIST_LIMIT = 500;
