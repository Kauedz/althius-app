import * as z from "zod";
import { Id } from "./ids.js";

/** A CRM the workspace connected in Composio, where accounts can be sent. */
export const CrmDestinationSchema = z.object({
  /** The connection to send through. */
  id: Id,
  /** The Composio app, such as `hubspot`. */
  provider: z.string(),
  label: z.string(),
});
export type CrmDestination = z.infer<typeof CrmDestinationSchema>;

/** The most accounts one send takes: each is one call to the CRM. */
export const CRM_SEND_MAX_ACCOUNTS = 50;

export const SendToCrmInput = z.object({
  connectionId: Id,
  accountIds: z.array(Id).min(1).max(CRM_SEND_MAX_ACCOUNTS),
});
export type SendToCrmInput = z.infer<typeof SendToCrmInput>;

/** How many went in, and the ones the CRM refused, so a person can try them again. */
export const SendToCrmResultSchema = z.object({
  sent: z.number().int().nonnegative(),
  failed: z.array(Id),
});
export type SendToCrmResult = z.infer<typeof SendToCrmResultSchema>;

/** How the company in the CRM was found for the account, from the surest: its CNPJ, its site, or because it was sent. */
export const CRM_MATCH_KINDS = ["cnpj", "domain", "name", "sent", "import", "manual"] as const;
export const CrmMatchKindSchema = z.enum(CRM_MATCH_KINDS);
export type CrmMatchKind = z.infer<typeof CrmMatchKindSchema>;

/** The account's record in a CRM. While it is `active` the account is In CRM. */
export const AccountCrmLinkSchema = z.object({
  provider: z.string(),
  label: z.string(),
  matchedBy: CrmMatchKindSchema,
  status: z.enum(["active", "gone"]),
  /** The company's page in the CRM, when the CRM lets it be told. */
  url: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
});
export type AccountCrmLink = z.infer<typeof AccountCrmLinkSchema>;

/** A company of a CRM that looks like the account but is not sure enough to move it. */
export const CrmSuggestionSchema = z.object({
  provider: z.string(),
  label: z.string(),
  externalId: z.string(),
  name: z.string(),
});
export type CrmSuggestion = z.infer<typeof CrmSuggestionSchema>;

export const CheckAccountCrmInput = z.object({ accountId: Id });
export type CheckAccountCrmInput = z.infer<typeof CheckAccountCrmInput>;

export const CheckAccountCrmResultSchema = z.object({
  /** `linked`: it is in a CRM. `suggested`: one looks like it. `not_found`. `no_crm`: none is connected. */
  status: z.enum(["linked", "suggested", "not_found", "no_crm"]),
  link: AccountCrmLinkSchema.nullable(),
  suggestion: CrmSuggestionSchema.nullable(),
});
export type CheckAccountCrmResult = z.infer<typeof CheckAccountCrmResultSchema>;

/** A person says the suggested company is the account's. */
export const ConfirmAccountCrmInput = z.object({
  accountId: Id,
  provider: z.string().min(1).max(40),
  externalId: z.string().min(1).max(200),
});
export type ConfirmAccountCrmInput = z.infer<typeof ConfirmAccountCrmInput>;

/** Companies one import run reads at most, so a run stays inside what the CRM allows. */
export const CRM_IMPORT_PAGE_SIZE = 100;
export const CRM_IMPORT_MAX_PAGES = 5;

/** Reads a page of the CRM's companies: with `dryRun` only to count them, without it to bring in the new ones. */
export const ImportFromCrmInput = z.object({
  connectionId: Id,
  cursor: z.string().max(300).optional(),
  dryRun: z.boolean().default(false),
  /** When false, skips companies not confirmed active in Receita (e.g. B2C or inactive records). */
  includeUnmatched: z.boolean().default(true),
});
export type ImportFromCrmInput = z.infer<typeof ImportFromCrmInput>;

export const ImportFromCrmResultSchema = z.object({
  /** How many companies of the CRM were read. */
  scanned: z.number().int().nonnegative(),
  /** New companies: brought in, or that would be. */
  created: z.number().int().nonnegative(),
  /** Companies the platform already has, now tied to the CRM's record. */
  existing: z.number().int().nonnegative(),
  /** Companies only the name says may be here: left alone. */
  possible: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  /** New companies correlated with an active Receita / Discovery record. */
  receitaMatched: z.number().int().nonnegative().optional(),
  /** New companies not found or inactive in Receita (e.g. B2C or unverified). */
  receitaUnmatched: z.number().int().nonnegative().optional(),
  /** Sample names of companies not found active in Receita so the user can review before importing. */
  unmatchedNames: z.array(z.string()).max(20).optional(),
  /** Where the next run goes on from; null when the whole CRM was read. */
  next: z.string().nullable(),
});
export type ImportFromCrmResult = z.infer<typeof ImportFromCrmResultSchema>;

export const ACCOUNT_NOTE_MAX_LENGTH = 5000;

/** What is written about an account: by hand here, or read from the CRM it is in. */
export const AccountNoteSchema = z.object({
  id: Id,
  accountId: Id,
  body: z.string(),
  source: z.enum(["manual", "crm"]),
  /** The CRM it was read from, by name. */
  crmLabel: z.string().nullable(),
  authorName: z.string().nullable(),
  occurredAt: z.string(),
  /** Whether the reader may change or remove it: a note by hand, of the reader or of a workspace admin. */
  editable: z.boolean(),
});
export type AccountNote = z.infer<typeof AccountNoteSchema>;

export const ListAccountNotesInput = z.object({ accountId: Id });
export type ListAccountNotesInput = z.infer<typeof ListAccountNotesInput>;

const NoteBody = z.string().trim().min(1).max(ACCOUNT_NOTE_MAX_LENGTH);

export const CreateAccountNoteInput = z.object({ accountId: Id, body: NoteBody });
export type CreateAccountNoteInput = z.infer<typeof CreateAccountNoteInput>;

export const UpdateAccountNoteInput = z.object({ id: Id, body: NoteBody });
export type UpdateAccountNoteInput = z.infer<typeof UpdateAccountNoteInput>;

export const DeleteAccountNoteInput = z.object({ id: Id });
export type DeleteAccountNoteInput = z.infer<typeof DeleteAccountNoteInput>;

/** Reads the CRM's notes on the account again. */
export const SyncAccountNotesInput = z.object({ accountId: Id });
export type SyncAccountNotesInput = z.infer<typeof SyncAccountNotesInput>;
