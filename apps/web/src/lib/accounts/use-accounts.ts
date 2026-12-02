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
  PreviewImportAccountsOutput,
  QueueCallFollowUpInput,
  SendInboxReplyInput,
  SetLocationInput,
  Signal,
  UpdateContactInput,
} from "@althius/contracts";
import { isRetryableError, retryDelayMs } from "@althius/core";
import { fetchFresh } from "@althius/core/query";
import type { QueryClient } from "@tanstack/react-query";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { clearActivationChecklistCache } from "../../pages/shell/activation-checklist";
import type { RunnerBot } from "../discovery/use-discovery";
import { INBOX_ENABLED } from "../features";
import { useSpaceQueries } from "../query";
import { rpc, withSpaceHeaders } from "../rpc";

/** How long to hold a self-echo slot so a mutation that already updated the cache does not refetch the whole list. */
const SELF_ECHO_TTL_MS = 5_000;

function isAccountRecord(value: unknown): value is Account {
  return Boolean(value && typeof value === "object" && "id" in value && "stage" in value);
}

/**
 * Optimistically patches one account across all cached `accounts.list` queries and its `accounts.get` cache,
 * returning a rollback function in case the server rejects the write.
 */
function patchAccountCaches(
  queryClient: QueryClient,
  listKey: readonly unknown[],
  detailKey: readonly unknown[],
  id: string,
  patch: Partial<Account>,
): () => void {
  const previousLists = queryClient.getQueriesData<Account[]>({ queryKey: listKey });
  const previousDetail = queryClient.getQueryData<AccountDetail>(detailKey);
  for (const [key, items] of previousLists) {
    if (!Array.isArray(items)) continue;
    let changed = false;
    const next = items.map((item) => {
      if (item.id !== id) return item;
      changed = true;
      return { ...item, ...patch };
    });
    if (changed) queryClient.setQueryData<Account[]>(key, next);
  }
  if (previousDetail && previousDetail.id === id) {
    queryClient.setQueryData<AccountDetail>(detailKey, { ...previousDetail, ...patch });
  }
  return () => {
    for (const [key, items] of previousLists) {
      queryClient.setQueryData(key, items);
    }
    if (previousDetail !== undefined) {
      queryClient.setQueryData(detailKey, previousDetail);
    }
  };
}

/** Merges the authoritative account DTO returned by a write RPC into cached list and detail queries. */
function reconcileAccountCaches(
  queryClient: QueryClient,
  listKey: readonly unknown[],
  detailKey: readonly unknown[],
  updated: Account | AccountDetail,
): void {
  const lists = queryClient.getQueriesData<Account[]>({ queryKey: listKey });
  for (const [key, items] of lists) {
    if (!Array.isArray(items)) continue;
    let changed = false;
    const next = items.map((item) => {
      if (item.id !== updated.id) return item;
      changed = true;
      return { ...item, ...updated };
    });
    if (changed) queryClient.setQueryData<Account[]>(key, next);
  }
  const detail = queryClient.getQueryData<AccountDetail>(detailKey);
  if (detail && detail.id === updated.id) {
    queryClient.setQueryData<AccountDetail>(detailKey, { ...detail, ...updated });
  }
}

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
  previewImportAccounts(rows: ImportRow[]): Promise<PreviewImportAccountsOutput>;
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
  const detailOptions = queries.accounts.get.queryOptions({ input: { id } });
  const query = useQuery(detailOptions);
  const listKey = queries.accounts.list.key();
  const detailKey = detailOptions.queryKey;
  return {
    account: query.data,
    loading: query.isPending,
    notFound: query.isError,
    async transfer(assignedUserId: string) {
      const rollback = patchAccountCaches(queryClient, listKey, detailKey, id, {
        assignedUserId,
        assignedUserName: null,
      });
      try {
        const updated = await rpc.accounts.transfer({ id, assignedUserId });
        if (isAccountRecord(updated)) {
          reconcileAccountCaches(queryClient, listKey, detailKey, updated);
        }
      } catch (error) {
        rollback();
        throw error;
      }
    },
    async move(stage: AssignableAccountStage) {
      const rollback = patchAccountCaches(queryClient, listKey, detailKey, id, { stage });
      try {
        const updated = await rpc.accounts.move({ id, stage });
        if (isAccountRecord(updated)) {
          reconcileAccountCaches(queryClient, listKey, detailKey, updated);
        }
      } catch (error) {
        rollback();
        throw error;
      }
    },
    async win(won: boolean) {
      const wonAt = won ? (query.data?.wonAt ?? new Date().toISOString()) : null;
      const rollback = patchAccountCaches(queryClient, listKey, detailKey, id, { wonAt });
      try {
        const updated = await rpc.accounts.win({ id, won });
        if (isAccountRecord(updated)) {
          reconcileAccountCaches(queryClient, listKey, detailKey, updated);
        }
      } catch (error) {
        rollback();
        throw error;
      }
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

/** The signals of one account, newest first, with false-positive removal. */
export function useAccountSignals(accountId: string): {
  signals: Signal[];
  loading: boolean;
  error: boolean;
  removeSignal(id: string): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const query = useQuery(queries.signals.list.queryOptions({ input: { accountId } }));
  return {
    signals: query.data ?? [],
    loading: query.isPending,
    error: query.isError,
    async removeSignal(id: string) {
      await rpc.signals.remove({ id });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queries.signals.list.key() }),
        queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() }),
        queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() }),
      ]);
    },
  };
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

const EMPTY_ACCOUNTS: Account[] = [];
const EMPTY_CONTACTS: Contact[] = [];

/**
 * The workspace's accounts and contacts, kept current: a change by a bot or another person reaches the
 * screen through the live stream, and inline account edits update the cache optimistically and reconcile
 * with the server response without refetching the full accounts and contacts lists.
 */
export function useAccounts({ archived = false }: { archived?: boolean } = {}): AccountsData {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const accountsInput = archived ? { archived: true } : {};
  const accountsOptions = queries.accounts.list.queryOptions({ input: accountsInput });
  const contactsOptions = queries.contacts.list.queryOptions({ input: {} });
  const accountsQuery = useQuery(accountsOptions);
  const contactsQuery = useQuery(contactsOptions);
  const selfEchoDeadlinesRef = useRef<number[]>([]);

  const markSelfWrite = () => {
    const deadline = Date.now() + SELF_ECHO_TTL_MS;
    selfEchoDeadlinesRef.current.push(deadline);
    return () => {
      const idx = selfEchoDeadlinesRef.current.indexOf(deadline);
      if (idx !== -1) selfEchoDeadlinesRef.current.splice(idx, 1);
    };
  };

  const consumeSelfEcho = () => {
    const now = Date.now();
    const list = selfEchoDeadlinesRef.current;
    while (list.length > 0 && (list[0] ?? 0) <= now) {
      list.shift();
    }
    if (list.length > 0) {
      list.shift();
      return true;
    }
    return false;
  };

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
    let connectedOnce = false;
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
          // Only catch up on reconnect: the initial mount already fetched via useQuery above.
          if (connectedOnce) await refresh();
          connectedOnce = true;
          for await (const event of stream) {
            if (!active) return;
            if (
              event &&
              typeof event === "object" &&
              "kind" in event &&
              (event as { kind?: string }).kind === "heartbeat"
            ) {
              continue;
            }
            if (consumeSelfEcho()) continue;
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

  const listKey = queries.accounts.list.key();
  const detailKeyFor = (id: string) =>
    queries.accounts.get.queryOptions({ input: { id } }).queryKey;

  const optimisticAccountWrite = async (
    id: string,
    patch: Partial<Account>,
    write: () => Promise<Account | AccountDetail | undefined>,
  ) => {
    const detailKey = detailKeyFor(id);
    const rollback = patchAccountCaches(queryClient, listKey, detailKey, id, patch);
    const cancelEcho = markSelfWrite();
    try {
      const updated = await write();
      if (isAccountRecord(updated)) {
        reconcileAccountCaches(queryClient, listKey, detailKey, updated);
      }
    } catch (error) {
      cancelEcho();
      rollback();
      throw error;
    }
  };

  return {
    accounts: accountsQuery.data ?? EMPTY_ACCOUNTS,
    contacts: contactsQuery.data ?? EMPTY_CONTACTS,
    loading: accountsQuery.isPending || contactsQuery.isPending,
    error: Boolean(accountsQuery.error ?? contactsQuery.error),
    moveAccount(id, stage) {
      return optimisticAccountWrite(id, { stage }, () => rpc.accounts.move({ id, stage }));
    },
    winAccount(id, won) {
      const existing = (accountsQuery.data ?? EMPTY_ACCOUNTS).find((item) => item.id === id);
      const wonAt = won ? (existing?.wonAt ?? new Date().toISOString()) : null;
      return optimisticAccountWrite(id, { wonAt }, () => rpc.accounts.win({ id, won }));
    },
    transferAccount(id, assignedUserId) {
      return optimisticAccountWrite(id, { assignedUserId, assignedUserName: null }, () =>
        rpc.accounts.transfer({ id, assignedUserId }),
      );
    },
    setFit(id, fit) {
      return optimisticAccountWrite(id, { fit }, () => rpc.accounts.update({ id, fit }));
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
    async previewImportAccounts(rows) {
      return rpc.accounts.previewImport({ rows });
    },
    async importAccounts(rows) {
      const result = await rpc.accounts.import({ rows });
      clearActivationChecklistCache();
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
