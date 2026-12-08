import { Badge, buttonVariants } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../lib/query";
import { rpc } from "../lib/rpc";

/** Operator control for the shared Meta Ad Library index used by Discovery searches. */
export function MetaAdLibraryIndexPanel() {
  const { t, i18n } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const status = useQuery({
    ...queries.metaAdLibraryIndex.status.queryOptions(),
    staleTime: 10_000,
    refetchInterval: 15_000,
  });
  const request = useMutation({
    mutationFn: () => rpc.metaAdLibraryIndex.request({ segment: "contabilidade" }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queries.metaAdLibraryIndex.status.key() }),
  });

  const data = status.data;
  const when = data?.lastFinishedAt
    ? new Date(data.lastFinishedAt).toLocaleString(i18n.locale, { timeZone: "America/Sao_Paulo" })
    : undefined;

  return (
    <section
      aria-label={t`Meta Ad Library index`}
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="font-medium">
            <Trans>Meta Ad Library index</Trans>
          </h2>
          <p className="text-[13px] text-muted-foreground">
            <Trans>
              Nightly pull of active ads in Brazil, used by Discovery to match advertisers without a
              live scrape.
            </Trans>
          </p>
        </div>
        {data ? (
          <Badge variant={data.fresh ? "default" : "secondary"}>
            {data.status === "running" ? (
              <Trans>Updating</Trans>
            ) : data.queued ? (
              <Trans>Queued</Trans>
            ) : data.fresh ? (
              <Trans>Ready</Trans>
            ) : data.pages > 0 ? (
              <Trans>Needs update</Trans>
            ) : (
              <Trans>Not built</Trans>
            )}
          </Badge>
        ) : null}
      </div>
      {status.isError ? (
        <p className="text-[13px] text-destructive">
          <Trans>Could not read the Meta Ad Library index.</Trans>
        </p>
      ) : status.isPending ? (
        <p className="text-[13px] text-muted-foreground">
          <Trans>Loading index status…</Trans>
        </p>
      ) : data ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">
              <Trans>Pages</Trans>
            </dt>
            <dd>{data.pages.toLocaleString(i18n.locale)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">
              <Trans>Ads seen</Trans>
            </dt>
            <dd>{data.ads.toLocaleString(i18n.locale)}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-muted-foreground">
              <Trans>Last finished</Trans>
            </dt>
            <dd>{when ?? t`Never`}</dd>
          </div>
        </dl>
      ) : null}
      <div>
        <button
          type="button"
          className={buttonVariants({ variant: "secondary", size: "sm" })}
          disabled={request.isPending || data?.running || data?.queued}
          onClick={() => request.mutate()}
        >
          {request.isPending || data?.running || data?.queued ? (
            <Trans>Updating…</Trans>
          ) : (
            <Trans>Update index</Trans>
          )}
        </button>
        {request.isError ? (
          <p className="mt-2 text-[13px] text-destructive">
            <Trans>Could not start the index update.</Trans>
          </p>
        ) : null}
      </div>
    </section>
  );
}
