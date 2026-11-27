import type { CompanyBaseFilter, DescobertaPerson } from "@althius/contracts";
import { RECEITA_AGE_BANDS } from "@althius/contracts";
import { Badge, Button, Input, NativeSelect, NativeSelectOption, Spinner } from "@althius/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@althius/ui-web/components/ui/table";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { rpc, selectedSpaceId } from "../../lib/rpc";
import { useDescobertaOptions } from "./api";

function formatCnpj(cnpj: string): string {
  const d = cnpj.replace(/\D/g, "");
  return d.length === 14
    ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
    : cnpj;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

/**
 * Lista de Pessoas: the Receita partners of the companies the filters keep, linked to their company. People carry no
 * phone or e-mail: the Receita contact is the company's. Adding a person adds the company with all its partners.
 */
export function DescobertaPeopleList({
  filters,
  disabled,
  busy,
  onAddCompany,
  onOpenCompany,
}: {
  filters: CompanyBaseFilter;
  disabled: boolean;
  busy: boolean;
  onAddCompany: (cnpj: string) => void;
  onOpenCompany: (cnpj: string) => void;
}) {
  const { t } = useLingui();
  const [qualification, setQualification] = useState("");
  const [ageBand, setAgeBand] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [name, setName] = useState("");
  // The name applies once typing pauses, not on every key.
  useEffect(() => {
    const timer = setTimeout(() => setName(nameInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [nameInput]);
  const [cursors, setCursors] = useState<string[]>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const space = selectedSpaceId() ?? "default";
  const qualifications = useDescobertaOptions({ field: "partnerQualifications", limit: 100 });

  // A new filter starts from the first page.
  useEffect(() => {
    setCursors([]);
    setPageIndex(0);
  }, [filters, qualification, ageBand, name]);

  const cursor = pageIndex > 0 ? cursors[pageIndex] : undefined;
  const query = useQuery({
    queryKey: [
      "descoberta",
      "people",
      space,
      filters,
      qualification,
      ageBand,
      name,
      cursor ?? null,
    ],
    queryFn: () =>
      rpc.descoberta.people({
        filters,
        limit: 25,
        ...(qualification ? { qualifications: [qualification] } : {}),
        ...(ageBand ? { ageBands: [ageBand] } : {}),
        ...(name ? { name } : {}),
        ...(cursor ? { cursor } : {}),
      }),
    enabled: !disabled,
    placeholderData: (previous) => previous,
  });
  const items: DescobertaPerson[] = query.data?.items ?? [];

  return (
    <section
      aria-label={t`People list`}
      data-testid="descoberta-people-section"
      className="ui-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-[14px]"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-card/80 px-4 py-2.5">
        <Input
          type="search"
          aria-label={t`Search people by name`}
          placeholder={t`Name and surname`}
          value={nameInput}
          onChange={(event) => setNameInput(event.target.value)}
          data-testid="descoberta-people-name"
          className="h-8 w-56 text-xs"
        />
        <NativeSelect
          aria-label={t`Partner qualification`}
          value={qualification}
          onChange={(event) => setQualification(event.target.value)}
          className="w-56 text-xs"
        >
          <NativeSelectOption value="">{t`Any qualification`}</NativeSelectOption>
          {(qualifications.data ?? []).map((option) => (
            <NativeSelectOption key={option.value} value={option.value}>
              {option.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label={t`Age band`}
          value={ageBand}
          onChange={(event) => setAgeBand(event.target.value)}
          className="w-40 text-xs"
          data-testid="descoberta-people-age"
        >
          <NativeSelectOption value="">{t`Any age band`}</NativeSelectOption>
          {Object.entries(RECEITA_AGE_BANDS).map(([code, label]) => (
            <NativeSelectOption key={code} value={code}>
              {t`${label} years`}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <span className="text-xs text-muted-foreground tabular-nums">
          {query.data
            ? t`${items.length} people in ${query.data.companies} companies on this page`
            : null}
        </span>
        {query.isFetching ? <Spinner className="size-3.5" aria-hidden="true" /> : null}
        <span className="ml-auto text-[11px] text-muted-foreground">
          <Trans>Source: Federal Revenue (sócios). People have no phone or e-mail.</Trans>
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {query.error ? (
          <p className="p-6 text-sm text-destructive">
            <Trans>Could not load the people list. Narrow the filters and try again.</Trans>
          </p>
        ) : (
          <Table aria-label={t`People list`}>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">
                  <Trans>Name</Trans>
                </TableHead>
                <TableHead>
                  <Trans>Qualification</Trans>
                </TableHead>
                <TableHead>
                  <Trans>Age band</Trans>
                </TableHead>
                <TableHead>
                  <Trans>Partner since</Trans>
                </TableHead>
                <TableHead>
                  <Trans>Company</Trans>
                </TableHead>
                <TableHead className="pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((person) => (
                <TableRow key={person.id} data-testid="descoberta-person-row">
                  <TableCell className="py-2 pl-4">
                    <div className="flex flex-col">
                      <span className="text-[13px] font-medium text-foreground">{person.name}</span>
                      {person.document ? (
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {person.document}
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="py-2 text-xs">
                    {person.qualificationText ?? person.qualification ?? "—"}
                  </TableCell>
                  <TableCell className="py-2 text-xs tabular-nums">
                    {person.ageBand && RECEITA_AGE_BANDS[person.ageBand]
                      ? t`${RECEITA_AGE_BANDS[person.ageBand]} years`
                      : "—"}
                  </TableCell>
                  <TableCell className="py-2 text-xs tabular-nums">
                    {formatDate(person.enteredAt)}
                  </TableCell>
                  <TableCell className="py-2 text-xs">
                    <button
                      type="button"
                      onClick={() => onOpenCompany(person.company.cnpj)}
                      className="flex flex-col items-start text-left hover:underline"
                    >
                      <span className="font-medium text-foreground">{person.company.name}</span>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {formatCnpj(person.company.cnpj)} · {person.company.city}/
                        {person.company.state}
                      </span>
                    </button>
                  </TableCell>
                  <TableCell className="py-2 pr-4 text-right">
                    {person.company.inAccounts ? (
                      <Badge
                        variant="secondary"
                        data-testid="descoberta-person-in-accounts"
                        className="h-5 rounded-full px-1.5 text-[10px]"
                      >
                        <Trans>Already in your accounts</Trans>
                      </Badge>
                    ) : (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={busy}
                        data-testid="descoberta-person-add"
                        title={t`Adds ${person.company.name} and all its partners to My Accounts (1 credit).`}
                        onClick={() => onAddCompany(person.company.cnpj)}
                        className="h-7 gap-1 rounded-full px-2.5 text-xs"
                      >
                        <Plus aria-hidden="true" className="size-3" />
                        <Trans>Add to My Accounts</Trans>
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {!query.isPending && items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="p-6 text-center text-sm text-muted-foreground">
                    <Trans>No partners found for these filters.</Trans>
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-border/60 px-4 py-2">
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={pageIndex === 0}
          onClick={() => setPageIndex(Math.max(0, pageIndex - 1))}
        >
          <Trans>Previous</Trans>
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={!query.data?.nextCursor}
          onClick={() => {
            const next = query.data?.nextCursor;
            if (!next) return;
            setCursors((prev) => {
              const copy = prev.slice(0, pageIndex + 1);
              copy[pageIndex + 1] = next;
              return copy;
            });
            setPageIndex(pageIndex + 1);
          }}
        >
          <Trans>Next</Trans>
        </Button>
      </div>
    </section>
  );
}
