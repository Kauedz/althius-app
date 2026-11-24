import { Button, Tabs, TabsList, TabsTrigger } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AGENDA_ENABLED, INBOX_ENABLED } from "../../lib/features";
import { WorkspaceInteractionsInbox } from "../accounts/interactions-inbox";
import { AgendaTab } from "./agenda-tab";

type HubTab = "inbox" | "agenda";

/**
 * Hub: workspace-wide operational home for the commercial Inbox and Agenda,
 * keeping Accounts and Contacts focused on companies and buying committees.
 */
export function HubPage() {
  const [params, setParams] = useSearchParams();
  const tabParam = params.get("tab");
  const tab: HubTab | null =
    tabParam === "agenda" && AGENDA_ENABLED
      ? "agenda"
      : tabParam === "inbox" && INBOX_ENABLED
        ? "inbox"
        : INBOX_ENABLED
          ? "inbox"
          : AGENDA_ENABLED
            ? "agenda"
            : null;

  const [calendarCreateTrigger, setCalendarCreateTrigger] = useState(0);
  const [meetingCreateTrigger, setMeetingCreateTrigger] = useState(0);

  function setTab(next: string) {
    const updated = new URLSearchParams(params);
    if (next === "agenda") updated.set("tab", "agenda");
    else updated.set("tab", "inbox");
    setParams(updated, { replace: true });
  }

  if (!tab) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-6 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList variant="line">
            {INBOX_ENABLED ? (
              <TabsTrigger value="inbox">
                <Trans>Inbox</Trans>
              </TabsTrigger>
            ) : null}
            {AGENDA_ENABLED ? (
              <TabsTrigger value="agenda">
                <Trans>Agenda</Trans>
              </TabsTrigger>
            ) : null}
          </TabsList>
        </Tabs>

        {AGENDA_ENABLED && tab === "agenda" ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setCalendarCreateTrigger((n) => n + 1)}>
              <Trans>New calendar</Trans>
            </Button>
            <Button onClick={() => setMeetingCreateTrigger((n) => n + 1)}>
              <Plus size={15} aria-hidden="true" />
              <Trans>New meeting</Trans>
            </Button>
          </div>
        ) : null}
      </div>

      {INBOX_ENABLED && tab === "inbox" ? <WorkspaceInteractionsInbox /> : null}

      {AGENDA_ENABLED && tab === "agenda" ? (
        <AgendaTab
          createTrigger={calendarCreateTrigger}
          createMeetingTrigger={meetingCreateTrigger}
        />
      ) : null}
    </div>
  );
}
