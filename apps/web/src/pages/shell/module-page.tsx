import { BlurTitle, Button, toast } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Menu } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { FirstVisitTip } from "../../components/FirstVisitTip";
import { HelpCenter } from "../../docs/DocsPortal";
import { getMarketingFlags, subscribeMarketingFlags } from "../../lib/bootstrap";
import { useMarketingPosts } from "../../lib/marketing/use-marketing-calendar";
import type { ShellPageModuleId } from "../../lib/shell-modules";
import { HELP_PAGE_PATH } from "../../lib/shell-modules";
import { AccountPage } from "../accounts/account-page";
import { AccountsPage } from "../accounts/accounts-page";
import { ApprovalsPage } from "../approvals/approvals-page";
import { HubPage } from "../hub/hub-page";
import { MarketingPage } from "../marketing/marketing-page";
import { friendlyPostError } from "../marketing/post-errors";
import { MemoryGrifoPage } from "../memory/memory-grifo-page";
import { SequencePage } from "../sequences/sequence-page";
import { SequencesPage } from "../sequences/sequences-page";
import { SignalsPage } from "../signals/signals-page";
import { WorkflowsPage } from "../workflows/workflows-page";
import { ActivationChecklist } from "./activation-checklist";
import { CopilotDrawer } from "./copilot-drawer";
import { MODULE_ICONS } from "./module-icons";

/** Only posts still waiting for a decision belong on Approvals; approved or rejected ones leave the list. */
export function ApprovalsWithMarketingPosts() {
  const { t } = useLingui();
  const { posts, approvePost, rejectPost, deletePost } = useMarketingPosts({ enabled: true });
  const proposed = posts.filter((post) => post.status === "proposed");
  const run = (action: Promise<unknown>, done: string) =>
    action.then(
      () => void toast.success(done),
      (error: unknown) => void toast.error(friendlyPostError(error)),
    );
  return (
    <ApprovalsPage
      posts={proposed}
      onApprovePost={(id) => run(approvePost(id), t`Post approved`)}
      onRejectPost={(id) => run(rejectPost(id), t`Post rejected`)}
      onDeletePost={(id) => run(deletePost(id), t`Post deleted`)}
    />
  );
}

/** A module's page in the main pane. Contas e Contatos has its screen; the others arrive with their own phase. */
export function ModulePage({
  module,
  onOpenNavigation,
}: {
  module: ShellPageModuleId;
  onOpenNavigation: () => void;
}) {
  const { t } = useLingui();
  const { pathname, search } = useLocation();
  const marketingFlags = useSyncExternalStore(
    subscribeMarketingFlags,
    getMarketingFlags,
    getMarketingFlags,
  );
  // A module page can have one item open: /app/contas/:id or /app/sequencias/:id.
  const itemId = pathname.split("/")[3];
  const titles: Record<ShellPageModuleId, string> = {
    accounts: t`Accounts and Contacts`,
    memory: t`Memory`,
    hub: t`Hub`,
    sequences: t`Sequences`,
    signals: t`Signals`,
    automations: t`Automations`,
    marketing: t`Marketing`,
    approvals: t`Approvals`,
    help: t`Help center`,
  };
  const Icon = MODULE_ICONS[module];
  // What each area is for, said once per session the first time it opens.
  const tips: Partial<Record<ShellPageModuleId, string>> = {
    accounts: t`Your companies and the people at each one live here. Use the table or the board to follow each stage.`,
    sequences: t`Sequences are the messages Orbe prepares in steps. Nothing is sent until you approve it.`,
    signals: t`Signals show when a company may be ready to buy. They tell you the moment; your ICP tells you the fit.`,
    approvals: t`Everything waiting for your yes shows up here before it goes out.`,
  };
  // Discovery, a tab of Accounts, has its own tip.
  const tip =
    module === "accounts" && new URLSearchParams(search).get("tab") === "discovery"
      ? undefined
      : tips[module];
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
        <Icon aria-hidden="true" weight="light" className="size-6 shrink-0 text-muted-foreground" />
        <BlurTitle
          text={titles[module]}
          className="font-light tracking-wide text-foreground uppercase"
        />
      </h1>
      <ActivationChecklist module={module} itemId={itemId} />
      {tip && !itemId ? <FirstVisitTip id={module}>{tip}</FirstVisitTip> : null}
      <div key={`${module}:${itemId ?? ""}`} className="t-page-enter flex min-h-0 flex-1 flex-col">
        {module === "accounts" ? (
          itemId ? (
            <AccountPage accountId={decodeURIComponent(itemId)} />
          ) : (
            <AccountsPage />
          )
        ) : null}
        {module === "memory" ? <MemoryGrifoPage /> : null}
        {module === "hub" ? <HubPage /> : null}
        {module === "sequences" ? (
          itemId ? (
            <SequencePage sequenceId={decodeURIComponent(itemId)} />
          ) : (
            <SequencesPage />
          )
        ) : null}
        {module === "approvals" ? (
          marketingFlags.marketingPostsEnabled ? (
            <ApprovalsWithMarketingPosts />
          ) : (
            <ApprovalsPage />
          )
        ) : null}
        {module === "signals" ? <SignalsPage /> : null}
        {module === "automations" ? <WorkflowsPage /> : null}
        {module === "marketing" ? <MarketingPage /> : null}
        {module === "help" ? <HelpCenter basePath={HELP_PAGE_PATH} /> : null}
      </div>
      <CopilotDrawer module={module} itemId={itemId} />
    </div>
  );
}
