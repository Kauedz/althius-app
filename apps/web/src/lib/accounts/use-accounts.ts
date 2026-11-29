import type {
  AcceptCallNoteInput,
  Account,
  AccountDetail,
  AccountLinkNetwork,
  AccountLocation,
  AccountNote,
  AddContactHandleInput,
  AssignableAccountStage,
  AssignInboxThreadInput,
  CallAnalysis,
  CommitteeEnrichmentRequest,
  Contact,
  CreateAccountInput,
  CreateContactInput,
  CreateInteractionInput,
  Fit,
  ImportAccountsOutput,
  ImportRow,
  InboxThreadState,
  Interaction,
  MarkInboxThreadReadInput,
  MarkInCrmInput,
  QueueCallFollowUpInput,
  SendInboxReplyInput,
  SetLocationInput,
  Signal,
  UpdateContactInput,
} from "@althius/contracts";
import { isRetryableError, retryDelayMs } from "@althius/core";
import { fetchFresh } from "@althius/core/query";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { RunnerBot } from "../discovery/use-discovery";
import { INBOX_ENABLED } from "../features";
import { useSpaceQueries } from "../query";
import { rpc, withSpaceHeaders } from "../rpc";

export interface AccountsData {
  accounts: Account[];
  contacts: Contact[];
  loading: boolean;
  error: boolean;
  moveAccount(id: string, stage: AssignableAccountStage): Promise<void>;
  /** Marks the company won, or takes that back; it also teaches the company profile. */
  winAccount(id: string, won: boolean): Promise<void>;
  transferAccount(id: string, assignedUserId: string): Promise<void>;
  setFit(id: string, fit: Fit | null): Promise<void>;
  createAccount(input: Pick<CreateAccountInput, "name" | "domain" | "segment">): Promise<void>;
  createContact(input: CreateContactInput): Promise<void>;
  updateContact(input: UpdateContactInput): Promise<void>;
  /** Removes the contacts for good; what they did stays on their account. */
  deleteContacts(ids: string[]): Promise<void>;
  /** One more phone, e-mail or LinkedIn for a contact, besides the primary ones. */
  addContactHandle(input: AddContactHandleInput): Promise<void>;
  removeContactHandle(id: string): Promise<void>;
  importAccounts(rows: ImportRow[]): Promise<ImportAccountsOutput>;
  archiveAccount(id: string): Promise<void>;
  restoreAccount(id: string): Promise<void>;
  decideContact(id: string, status: "accepted" | "discarded"): Promise<void>;
}

/** One account of the workspace, archived or not, with who created it. */
export function useAccount(id: string): {
  account: AccountDetail | undefined;
  loading: boolean;
  notFound: boolean;
  refreshRegistry(cnpj: string | undefined): Promise<void>;
  clearRegistry(): Promise<void>;
  setLocation(input: Omit<SetLocationInput, "id">): Promise<void>;
  /** Changes the site, or removes it with null; the server refuses what is no site or another account has. */
  setSite(domain: string | null): Promise<void>;
  /** Writes a social profile (an address or a handle), or takes it off with null; the server checks it is that network's. */
  setLink(network: AccountLinkNetwork, value: string | null): Promise<void>;
  transfer(assignedUserId: string): Promise<void>;
  move(stage: AssignableAccountStage): Promise<void>;
  win(won: boolean): Promise<void>;
  setNextStep(input: { nextStepAt?: string | null; nextStepNote?: string | null }): Promise<void>;
  /** What a CEP says, to check before saving; null when it is unknown. */
  lookupLocation(postalCode: string): Promise<AccountLocation | null>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const query = useQuery(queries.accounts.get.queryOptions({ input: { id } }));
  return {
    account: query.data,
    loading: query.isPending,
    notFound: query.isError,
    async transfer(assignedUserId: string) {
      await rpc.accounts.transfer({ id, assignedUserId });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() });
    },
    async move(stage: AssignableAccountStage) {
      await rpc.accounts.move({ id, stage });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() });
    },
    async win(won: boolean) {
      await rpc.accounts.win({ id, won });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() });
    },
    async setNextStep(input: { nextStepAt?: string | null; nextStepNote?: string | null }) {
      await rpc.accounts.setNextStep({ id, ...input });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() });
    },
    async clearRegistry() {
      await rpc.accounts.clearRegistry({ id });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() });
    },
    async setSite(domain) {
      await rpc.accounts.update({ id, domain });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() });
    },
    async setLink(network, value) {
      await rpc.accounts.update({ id, links: { [network]: value } });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() });
    },
    async setLocation(input) {
      await rpc.accounts.setLocation({ id, ...input });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() });
    },
    lookupLocation(postalCode) {
      return rpc.accounts.lookupLocation({ id, postalCode });
    },
    async refreshRegistry(cnpj) {
      await rpc.accounts.refreshRegistry({ id, ...(cnpj ? { cnpj } : {}) });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() });
    },
  };
}

/** The bots that can be asked about an account, and the two ways to act on it: ask a bot, or mark it In CRM. */
export function useAccountActions(accountId: string): {
  bots: RunnerBot[];
  ask(
    botId: string,
    text: string,
    agentContext?: string,
    enrichmentRequest?: CommitteeEnrichmentRequest,
  ): Promise<void>;
  markInCrm(input: Omit<MarkInCrmInput, "id">): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const bots = useQuery(queries.bots.list.queryOptions());
  return {
    bots: (bots.data ?? []).map(({ id, name, color, avatarSet }) => ({
      id,
      name,
      color,
      ...(avatarSet ? { avatarSet } : {}),
    })),
    async ask(botId, text, agentContext, enrichmentRequest) {
      await rpc.threads.send({
        botId,
        text,
        ...(agentContext?.trim() ? { agentContext: agentContext.trim() } : {}),
        ...(enrichmentRequest ? { enrichmentRequest } : {}),
        clientNonce: crypto.randomUUID(),
      });
    },
    async markInCrm(input) {
      await rpc.accounts.markInCrm({ id: accountId, ...input });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() }),
        queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() }),
      ]);
    },
  };
}

/** The signals of one account, newest first. */
export function useAccountSignals(accountId: string): {
  signals: Signal[];
  loading: boolean;
  error: boolean;
} {
  const queries = useSpaceQueries();
  const query = useQuery(queries.signals.list.queryOptions({ input: { accountId } }));
  return { signals: query.data ?? [], loading: query.isPending, error: query.isError };
}

/** The interactions of one account (or the workspace when omitted), newest first, with inbox thread state and reply actions. */
export function useAccountInteractions(
  accountId?: string,
  options?: { includeThreadStates?: boolean },
): {
  interactions: Interaction[];
  threadStates: InboxThreadState[];
  loading: boolean;
  createInteraction(input: CreateInteractionInput): Promise<Interaction>;
  uploadInteractionAudio(interactionId: string, file: File): Promise<Interaction>;
  acceptCallNote(
    input: AcceptCallNoteInput,
  ): Promise<{ analysis: CallAnalysis; note: AccountNote }>;
  discardCallNote(interactionId: string): Promise<CallAnalysis>;
  reprocessCallAnalysis(interactionId: string): Promise<CallAnalysis>;
  queueCallFollowUp(
    input: QueueCallFollowUpInput,
  ): Promise<{ analysis: CallAnalysis; sequenceId: string }>;
  markThreadRead(input: MarkInboxThreadReadInput): Promise<void>;
  assignThread(input: AssignInboxThreadInput): Promise<void>;
  sendReply(input: SendInboxReplyInput): Promise<Interaction>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const listInput = accountId ? { accountId } : {};
  const loadThreadStates = INBOX_ENABLED && (options?.includeThreadStates ?? !accountId);
  const query = useQuery(queries.interactions.list.queryOptions({ input: listInput }));
  const threadStatesQuery = useQuery(
    loadThreadStates &&
      typeof rpc.interactions?.threadStates === "function" &&
      queries.interactions?.threadStates?.queryOptions
      ? queries.interactions.threadStates.queryOptions({ input: listInput })
      : {
          queryKey: ["interactions", "threadStates", accountId ?? "all"],
          queryFn: async (): Promise<InboxThreadState[]> => [],
          enabled: false,
        },
  );
  const invalidateStates = () =>
    loadThreadStates &&
    typeof rpc.interactions?.threadStates === "function" &&
    queries.interactions?.threadStates?.key
      ? queryClient.invalidateQueries({ queryKey: queries.interactions.threadStates.key() })
      : Promise.resolve();
  return {
    interactions: query.data ?? [],
    threadStates: threadStatesQuery.data ?? [],
    loading: query.isPending,
    async createInteraction(input) {
      const created = await rpc.interactions.create(input);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queries.interactions.list.key() }),
        queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() }),
        queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() }),
        invalidateStates(),
        // A new address typed in the form is kept on the contact.
        ...(input.rememberAddress
          ? [queryClient.invalidateQueries({ queryKey: queries.contacts.list.key() })]
          : []),
      ]);
      return created;
    },
    async uploadInteractionAudio(interactionId, file) {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(`/api/interactions/${encodeURIComponent(interactionId)}/audio`, {
        method: "POST",
        headers: withSpaceHeaders(),
        credentials: "include",
        body: form,
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `Upload failed (${response.status})`);
      }
      const data = (await response.json()) as { interaction: Interaction };
      await queryClient.invalidateQueries({ queryKey: queries.interactions.list.key() });
      return data.interaction;
    },
    async acceptCallNote(input) {
      const result = await rpc.interactions.acceptCallNote(input);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queries.interactions.list.key() }),
        queryClient.invalidateQueries({ queryKey: queries.notes.list.key() }),
      ]);
      return result;
    },
    async discardCallNote(interactionId) {
      const result = await rpc.interactions.discardCallNote({ interactionId });
      await queryClient.invalidateQueries({ queryKey: queries.interactions.list.key() });
      return result;
    },
    async reprocessCallAnalysis(interactionId) {
      const result = await rpc.interactions.reprocessCallAnalysis({ interactionId });
      await queryClient.invalidateQueries({ queryKey: queries.interactions.list.key() });
      return result;
    },
    async queueCallFollowUp(input) {
      const result = await rpc.interactions.queueCallFollowUp(input);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queries.interactions.list.key() }),
        queryClient.invalidateQueries({ queryKey: queries.sequences.list.key() }),
      ]);
      return result;
    },
    async markThreadRead(input) {
      if (typeof rpc.interactions?.markThreadRead === "function") {
        await rpc.interactions.markThreadRead(input);
      }
      await Promise.all([
        invalidateStates(),
        ...(queries.replies?.list?.key
          ? [queryClient.invalidateQueries({ queryKey: queries.replies.list.key() })]
          : []),
      ]);
    },
    async assignThread(input) {
      if (typeof rpc.interactions?.assignThread === "function") {
        await rpc.interactions.assignThread(input);
      }
      await invalidateStates();
    },
    async sendReply(input) {
      const sent = await rpc.interactions.sendReply(input);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queries.interactions.list.key() }),
        queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() }),
        queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() }),
        invalidateStates(),
      ]);
      return sent;
    },
  };
}

/**
 * The workspace's accounts and contacts, kept current: a change by a bot or another person reaches the
 * screen through the live stream, and a write made here reads fresh data back.
 */
export function useAccounts({ archived = false }: { archived?: boolean } = {}): AccountsData {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const accountsInput = archived ? { archived: true } : {};
  const accountsOptions = queries.accounts.list.queryOptions({ input: accountsInput });
  const contactsOptions = queries.contacts.list.queryOptions({ input: {} });
  const accountsQuery = useQuery(accountsOptions);
  const contactsQuery = useQuery(contactsOptions);

  const reload = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() }),
      queryClient.invalidateQueries({ queryKey: queries.signals.list.key() }),
      queryClient.invalidateQueries({ queryKey: queries.interactions.list.key() }),
      ...(INBOX_ENABLED &&
      typeof rpc.interactions?.threadStates === "function" &&
      queries.interactions?.threadStates?.key
        ? [queryClient.invalidateQueries({ queryKey: queries.interactions.threadStates.key() })]
        : []),
      fetchFresh(queryClient, accountsOptions),
      fetchFresh(queryClient, contactsOptions),
    ]);
  };

  useEffect(() => {
    let active = true;
    let controller: AbortController | undefined;
    let cancelRetry: (() => void) | undefined;
    const refresh = () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() }),
        queryClient.invalidateQueries({ queryKey: queries.signals.list.key() }),
        queryClient.invalidateQueries({ queryKey: queries.interactions.list.key() }),
        ...(INBOX_ENABLED &&
        typeof rpc.interactions?.threadStates === "function" &&
        queries.interactions?.threadStates?.key
          ? [queryClient.invalidateQueries({ queryKey: queries.interactions.threadStates.key() })]
          : []),
        fetchFresh(queryClient, queries.accounts.list.queryOptions({ input: accountsInput })),
        fetchFresh(queryClient, queries.contacts.list.queryOptions({ input: {} })),
      ]);
    void (async () => {
      while (active) {
        controller = new AbortController();
        let failure: unknown;
        try {
          const stream = await rpc.accounts.subscribe(undefined, { signal: controller.signal });
          if (!active) return;
          await refresh();
          for await (const _ of stream) {
            if (!active) return;
            await refresh();
          }
        } catch (cause) {
          failure = cause;
        } finally {
          controller.abort();
        }
        if (!active || !isRetryableError(failure)) return;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, retryDelayMs(failure, 1_000));
          cancelRetry = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        cancelRetry = undefined;
      }
    })();
    return () => {
      active = false;
      controller?.abort();
      cancelRetry?.();
    };
  }, [queries, queryClient, archived]);

  return {
    accounts: accountsQuery.data ?? [],
    contacts: contactsQuery.data ?? [],
    loading: accountsQuery.isPending || contactsQuery.isPending,
    error: Boolean(accountsQuery.error ?? contactsQuery.error),
    async moveAccount(id, stage) {
      await rpc.accounts.move({ id, stage });
      await reload();
    },
    async winAccount(id, won) {
      await rpc.accounts.win({ id, won });
      await reload();
    },
    async transferAccount(id, assignedUserId) {
      await rpc.accounts.transfer({ id, assignedUserId });
      await reload();
    },
    async setFit(id, fit) {
      await rpc.accounts.update({ id, fit });
      await reload();
    },
    async createAccount(input) {
      await rpc.accounts.create(input);
      await reload();
    },
    async archiveAccount(id) {
      await rpc.accounts.archive({ id });
      await reload();
    },
    async restoreAccount(id) {
      await rpc.accounts.restore({ id });
      await reload();
    },
    async importAccounts(rows) {
      const result = await rpc.accounts.import({ rows });
      await reload();
      return result;
    },
    async createContact(input) {
      await rpc.contacts.create(input);
      await reload();
    },
    async updateContact(input) {
      await rpc.contacts.update(input);
      await reload();
    },
    async deleteContacts(ids) {
      await rpc.contacts.delete({ ids });
      await reload();
    },
    async addContactHandle(input) {
      await rpc.contacts.addHandle(input);
      await reload();
    },
    async removeContactHandle(id) {
      await rpc.contacts.removeHandle({ id });
      await reload();
    },
    async decideContact(id, status) {
      await rpc.contacts.decide({ id, status });
      await reload();
    },
  };
}
