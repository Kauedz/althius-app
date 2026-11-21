import type { ReplyNotice, RunActivityRow } from "@althius/contracts";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  SegmentedControl,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Search, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { ActivityList } from "../ActivityList";
import { ReplyHistory } from "./reply-notices";
import type { SidebarSearch } from "./use-sidebar-search";

/**
 * All activity, recent and old, in a drawer opened from the rail bell ("Ver toda a atividade").
 * Replaces the activity mode of the removed nav panel: same runs list, search and filters,
 * and clicking a run opens the chat it belongs to.
 */
export function ActivityDrawer({
  open,
  onOpenChange,
  search,
  onOpenRun,
  onOpenReply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  search: SidebarSearch;
  onOpenRun: (run: RunActivityRow) => void;
  onOpenReply: (notice: ReplyNotice) => void;
}) {
  const { t } = useLingui();
  const [view, setView] = useState<"runs" | "replies">("runs");
  const {
    activityFilters,
    setActivityFilters,
    activityFiltersExpanded,
    setActivityFiltersExpanded,
    activityFiltersId,
    activityFilterCount,
  } = search;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={document.documentElement.dir === "rtl" ? "right" : "left"}
        data-testid="activity-drawer"
        className="w-[min(420px,calc(100vw-24px))] gap-3 rounded-e-2xl p-0 sm:max-w-[420px]"
      >
        <SheetHeader className="px-5 pt-5 pb-0">
          <SheetTitle className="font-heading text-lg uppercase tracking-wide">
            <Trans>Activity</Trans>
          </SheetTitle>
          {view === "runs" ? (
            <SheetDescription>
              <Trans>Everything your bots ran, recent and old. Click a run to open it.</Trans>
            </SheetDescription>
          ) : null}
        </SheetHeader>
        <div className="px-4">
          <SegmentedControl
            label={t`Activity`}
            value={view}
            onValueChange={(next) => setView(next === "replies" ? "replies" : "runs")}
            options={[
              { value: "runs", label: t`Runs` },
              { value: "replies", label: t`Replies` },
            ]}
          />
        </div>
        {view === "runs" ? (
          <>
            <div className="px-4">
              <InputGroup className="rounded-xl border border-border/60 bg-background text-muted-foreground focus-within:border-ring">
                <InputGroupAddon>
                  <Search size={15} strokeWidth={1.7} aria-hidden="true" />
                </InputGroupAddon>
                <InputGroupInput
                  value={activityFilters.query}
                  onChange={(event) =>
                    setActivityFilters({ ...activityFilters, query: event.target.value })
                  }
                  placeholder={t`Search runs`}
                  aria-label={t`Search runs`}
                  autoComplete="off"
                  data-testid="activity-drawer-search"
                />
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    size="icon-sm"
                    aria-label={t`Filters`}
                    aria-expanded={activityFiltersExpanded}
                    aria-controls={activityFiltersId}
                    onClick={() => setActivityFiltersExpanded((expanded) => !expanded)}
                    className="relative rounded-lg"
                  >
                    <SlidersHorizontal size={15} aria-hidden="true" />
                    {activityFilterCount > 0 ? (
                      <span
                        aria-hidden="true"
                        className="absolute end-1 top-1 size-1.5 rounded-full bg-primary"
                      />
                    ) : null}
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </div>
            <div className="rk-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-4">
              <ActivityList
                filters={activityFilters}
                onFiltersChange={setActivityFilters}
                filtersExpanded={activityFiltersExpanded}
                filtersId={activityFiltersId}
                onOpenRun={(run) => {
                  onOpenChange(false);
                  onOpenRun(run);
                }}
              />
            </div>
          </>
        ) : (
          <div className="rk-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-4">
            <ReplyHistory
              onOpen={(notice) => {
                onOpenChange(false);
                onOpenReply(notice);
              }}
            />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
