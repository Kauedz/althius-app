import { Button } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Menu } from "lucide-react";
import { useLocation } from "react-router-dom";
import type { ShellPageModuleId } from "../../lib/shell-modules";
import { AccountPage } from "../accounts/account-page";
import { AccountsPage } from "../accounts/accounts-page";
import { ApprovalsPage } from "../approvals/approvals-page";
import { SequencePage } from "../sequences/sequence-page";
import { SequencesPage } from "../sequences/sequences-page";
import { SignalsPage } from "../signals/signals-page";
import { MODULE_ICONS } from "./module-icons";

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
  // A module page can have one item open: /app/contas/:id or /app/sequencias/:id.
  const itemId = pathname.split("/")[3];
  const titles: Record<ShellPageModuleId, string> = {
    accounts: t`Accounts and Contacts`,
    sequences: t`Sequences`,
    signals: t`Signals`,
    approvals: t`Approvals`,
  };
  const Icon = MODULE_ICONS[module];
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
      <h1 className="flex items-center gap-3 px-6 pt-6 pb-4 text-heading2 md:pt-10">
        <Icon
          aria-hidden="true"
          weight="duotone"
          className="size-6 shrink-0 text-muted-foreground"
        />
        <span className="text-brand-gradient font-light tracking-wide uppercase">
          {titles[module]}
        </span>
      </h1>
      {module === "accounts" ? (
        itemId ? (
          <AccountPage accountId={decodeURIComponent(itemId)} />
        ) : (
          <AccountsPage />
        )
      ) : null}
      {module === "sequences" ? (
        itemId ? (
          <SequencePage sequenceId={decodeURIComponent(itemId)} />
        ) : (
          <SequencesPage />
        )
      ) : null}
      {module === "approvals" ? <ApprovalsPage /> : null}
      {module === "signals" ? <SignalsPage /> : null}
    </div>
  );
}
