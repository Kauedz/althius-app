import type { AccountNote } from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";

/** What is written about one account, newest first: by hand here, or read from the CRM it is in. */
export function useAccountNotes(accountId: string): {
  notes: AccountNote[];
  add(body: string): Promise<void>;
  edit(id: string, body: string): Promise<void>;
  remove(id: string): Promise<void>;
  /** Reads the CRM's notes on the company again. */
  refresh(): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const query = useQuery(queries.notes.list.queryOptions({ input: { accountId } }));
  const reload = () => queryClient.invalidateQueries({ queryKey: queries.notes.list.key() });
  return {
    notes: query.data ?? [],
    async add(body) {
      await rpc.notes.create({ accountId, body });
      await reload();
    },
    async edit(id, body) {
      await rpc.notes.update({ id, body });
      await reload();
    },
    async remove(id) {
      await rpc.notes.delete({ id });
      await reload();
    },
    async refresh() {
      await rpc.notes.sync({ accountId });
      await reload();
    },
  };
}
