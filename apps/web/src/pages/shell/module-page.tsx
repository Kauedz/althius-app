import { useLingui } from "@lingui/react/macro";
import { Button } from "@rakazo/ui-web";
import { Menu } from "lucide-react";
import { useLocation } from "react-router-dom";
import type { ShellPageModuleId } from "../../lib/shell-modules";
import { AccountPage } from "../accounts/account-page";
import { AccountsPage } from "../accounts/accounts-page";
import { ApprovalsPage } from "../approvals/approvals-page";
import { SequencesPage } from "../sequences/sequences-page";
import { SignalsPage } from "../signals/signals-page";

/** A module's page in the main pane. Contas e Contatos has its screen; the others arrive with their own phase. */
export function ModulePage({
  module,
  onOpenNavigation,
}: {
  module: ShellPageModuleId;
  onOpenNavigation: () => void;
}) {
  const { t } = useLingui();
  const { pathname } = useLocation();
  const accountId = pathname.split("/")[3];
  const titles: Record<ShellPageModuleId, string> = {
    accounts: t`Accounts and Contacts`,
    sequences: t`Sequences`,
    signals: t`Signals`,
    approvals: t`Approvals`,
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center px-3 py-3 md:hidden">
        <Button
          variant="floating"
          size="icon-lg"
          aria-label={t`Open navigation`}
          onClick={onOpenNavigation}
          className="app-no-drag"
        >
          <Menu strokeWidth={1.7} className="size-[19px]" />
        </Button>
      </div>
      <h1 className="px-6 pt-6 pb-4 text-heading2 font-semibold md:pt-10">{titles[module]}</h1>
      {module === "accounts" ? (
        accountId ? (
          <AccountPage accountId={decodeURIComponent(accountId)} />
        ) : (
          <AccountsPage />
        )
      ) : null}
      {module === "sequences" ? <SequencesPage /> : null}
      {module === "approvals" ? <ApprovalsPage /> : null}
      {module === "signals" ? <SignalsPage /> : null}
    </div>
  );
}
