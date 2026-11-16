import type { SpaceMembersView } from "@althius/contracts";
import { useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";

/** Workspace member directory and current user info for account ownership and transfers. */
export function useWorkspaceOwnership() {
  const queries = useSpaceQueries();
  const meQuery = useQuery(
    queries.me?.queryOptions
      ? queries.me.queryOptions()
      : { queryKey: ["me"], queryFn: async () => null },
  );
  const membersQuery = useQuery(
    queries.spaces?.members?.list?.queryOptions
      ? queries.spaces.members.list.queryOptions()
      : {
          queryKey: ["spaces", "members"],
          queryFn: async (): Promise<SpaceMembersView> => ({
            members: [],
            invitations: [],
            seats: { used: 0, limit: null },
            canManage: false,
            yourRole: "member",
          }),
        },
  );
  return {
    me: meQuery.data ?? null,
    members: membersQuery.data?.members ?? [],
  };
}
