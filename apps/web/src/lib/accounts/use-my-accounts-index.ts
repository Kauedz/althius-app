import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useSpaceQueries } from "../query";
import { myAccountsAndContacts } from "./my-accounts-search";
import { useWorkspaceOwnership } from "./use-ownership";

/** The person's own accounts and their contacts, read only while a search is open and shared with the lists' cache. */
export function useMyAccountsIndex(enabled: boolean) {
  const queries = useSpaceQueries();
  const { me } = useWorkspaceOwnership();
  const accounts = useQuery({ ...queries.accounts.list.queryOptions({ input: {} }), enabled });
  const contacts = useQuery({ ...queries.contacts.list.queryOptions({ input: {} }), enabled });
  return useMemo(
    () => myAccountsAndContacts(accounts.data ?? [], contacts.data ?? [], me?.userId),
    [accounts.data, contacts.data, me?.userId],
  );
}
