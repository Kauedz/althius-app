import type {
  AddCandidateInput,
  AddCandidateResult,
  BotAvatarSet,
  Candidate,
  CreateRoundInput,
  Exclusion,
  LgpdKind,
  Round,
  UpdateRoundInput,
} from "@althius/contracts";
import { newClientId } from "@althius/core";
import { useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";

export interface DiscoveryData {
  candidates: Candidate[];
  exclusions: Exclusion[];
  loading: boolean;
  error: boolean;
  add(input: AddCandidateInput): Promise<AddCandidateResult>;
  /** Adds the company of a CNPJ with what the registry holds about it. */
  addByCnpj(cnpj: string): Promise<AddCandidateResult>;
  /** Sends the company to Accounts; the term must have been accepted first. Resolves with the new account's id. */
  send(id: string): Promise<string>;
  dismiss(id: string): Promise<void>;
  /** Charges one credit and moves a Para revisar company into the qualified set. */
  includeReview(id: string): Promise<void>;
  exclude(id: string): Promise<void>;
  restoreExclusion(id: string): Promise<void>;
  /** Fills in the address of a company from its CEP. */
  locate(id: string, postalCode: string): Promise<void>;
  /** Reads the lists again, for when a search finished in the background. */
  reload(): Promise<void>;
}

/** How often the companies are read again while a search is still finding them. */
const LIVE_POLL_MS = 4_000;

/**
 * The companies waiting for a decision, and the ones the workspace excluded. `live`: a search is running, so the list
 * is read again and each company shows as soon as it is confirmed.
 */
export function useDiscovery(options: { live?: boolean } = {}): DiscoveryData {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const candidates = useQuery({
    ...queries.discovery.list.queryOptions({ input: { status: "new" } }),
    refetchInterval: options.live ? LIVE_POLL_MS : false,
  });
  const exclusions = useQuery(queries.discovery.exclusions.queryOptions());
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queries.discovery.list.key() }),
      queryClient.invalidateQueries({ queryKey: queries.discovery.exclusions.key() }),
      // A sent company is a new account.
      queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() }),
    ]);
  };
  return {
    candidates: candidates.data ?? [],
    exclusions: exclusions.data ?? [],
    loading: candidates.isPending,
    error: candidates.isError,
    reload: refresh,
    async locate(id, postalCode) {
      await rpc.discovery.locate({ id, postalCode });
      await refresh();
    },
    async add(input) {
      const result = await rpc.discovery.add(input);
      await refresh();
      return result;
    },
    async addByCnpj(cnpj) {
      const result = await rpc.discovery.addByCnpj({ cnpj });
      await refresh();
      return result;
    },
    async send(id) {
      const { accountId } = await rpc.discovery.send({ id });
      await refresh();
      return accountId;
    },
    async includeReview(id) {
      await rpc.discovery.includeReview({ id });
      await refresh();
    },
    async dismiss(id) {
      await rpc.discovery.dismiss({ id });
      await refresh();
    },
    async exclude(id) {
      await rpc.discovery.exclude({ id });
      await refresh();
    },
    async restoreExclusion(id) {
      await rpc.discovery.restoreExclusion({ id });
      await refresh();
    },
  };
}

/** Whether this person asked not to be shown the term again, and the way to agree to it. */
export function useLgpd(kind: LgpdKind): {
  remembered: boolean;
  loading: boolean;
  accept(remember: boolean): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const status = useQuery(queries.lgpd.status.queryOptions({ input: { kind } }));
  return {
    remembered: status.data?.accepted === true,
    loading: status.isPending,
    async accept(remember) {
      await rpc.lgpd.accept({ kind, remember });
      await queryClient.invalidateQueries({ queryKey: queries.lgpd.status.key() });
    },
  };
}

/** Proposing a company by hand, without loading the list: the Discovery tab refreshes when it is opened. */
export function useAddCandidate(): (input: AddCandidateInput) => Promise<AddCandidateResult> {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  return async (input) => {
    const result = await rpc.discovery.add(input);
    await queryClient.invalidateQueries({ queryKey: queries.discovery.list.key() });
    return result;
  };
}

export interface RoundsData {
  rounds: Round[];
  loading: boolean;
  reload(): Promise<void>;
  create(input: CreateRoundInput): Promise<Round>;
  /** Runs a search now, at the cost the person confirmed. */
  /** Runs a search; above the member's own monthly limit it fails with {@link overLimitMessage} until confirmed. */
  run(id: string, credits: number, confirmOverLimit?: boolean): Promise<void>;
  update(input: UpdateRoundInput): Promise<void>;
  remove(id: string): Promise<void>;
}

/** How often the list is read again while a run waits for the worker. */
const RUN_POLL_MS = 4_000;

/** The searches of the workspace. While one is waiting to run, the list and the candidates are read again. */
/**
 * What a run above the member's own monthly credit limit says, so the screen can ask before spending; null for any
 * other failure.
 */
export function overLimitMessage(error: unknown): string | null {
  const data = (error as { data?: { code?: string } } | null)?.data;
  if (data?.code !== "member_credit_limit") return null;
  return error instanceof Error && error.message ? error.message : "";
}

export function useRounds(): RoundsData {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const rounds = useQuery({
    ...queries.discovery.rounds.queryOptions(),
    refetchInterval: (query) =>
      query.state.data?.some((round) => round.runRequested) ? RUN_POLL_MS : false,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: queries.discovery.rounds.key() });
  return {
    rounds: rounds.data ?? [],
    loading: rounds.isPending,
    reload: refresh,
    async create(input) {
      const round = await rpc.discovery.createRound(input);
      await refresh();
      return round;
    },
    async run(id, credits, confirmOverLimit = false) {
      await rpc.discovery.runRound({
        id,
        credits,
        ...(confirmOverLimit ? { confirmOverLimit } : {}),
      });
      await refresh();
    },
    async update(input) {
      await rpc.discovery.updateRound(input);
      await refresh();
    },
    async remove(id) {
      await rpc.discovery.deleteRound({ id });
      await refresh();
    },
  };
}

/**
 * The bots a search can be handed to, and the way to ask one. A run spends credits, so it is never started from this
 * screen: the bot says what it costs and the person approves it on a card in the chat.
 */
/** A bot a search can be handed to. */
export type RunnerBot = { id: string; name: string; color: string; avatarSet?: BotAvatarSet };

export function useSearchRunner(): {
  bots: RunnerBot[];
  ask(botId: string, searchName: string): Promise<void>;
} {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const bots = useQuery(queries.bots.list.queryOptions());
  return {
    bots: (bots.data ?? []).map(({ id, name, color, avatarSet }) => ({
      id,
      name,
      color,
      ...(avatarSet ? { avatarSet } : {}),
    })),
    async ask(botId, searchName) {
      await rpc.threads.send({
        botId,
        // A plain request in the person's language: how to run it is in the bot's own tools.
        text: t`I'd like to run the Discovery search “${searchName}”.`,
        clientNonce: newClientId(),
      });
    },
  };
}
