import type { DescobertaCompany, Exclusion } from "@althius/contracts";
import { cnaeByCode, formatCnae } from "@althius/contracts/cnae-catalog";
import {
  Badge,
  Button,
  Checkbox,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  NativeSelect,
  NativeSelectOption,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@althius/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@althius/ui-web/components/ui/table";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  Ban,
  Building2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  MoreHorizontal,
  Plus,
  Tag,
  X,
} from "lucide-react";
import type { FormEvent, ReactNode } from "react";
import { useState } from "react";
import { LoadingState } from "../../components/ai/primitives";
import { IconTooltip } from "../../components/IconTooltip";
import { EmptyState } from "../../components/list-toolbar";
import { EnrichScribble } from "../../components/scribble/enrich-scribble";
import { useCopyText } from "../../lib/copy-text";
import { CompanyMark } from "../../pages/accounts/account-parts";
import { ExclusionsSheet } from "../../pages/accounts/exclusions-sheet";
import { FIRST_CELL, FIRST_HEAD, HEAD } from "../../pages/accounts/table-style";
import { bareDomain, formatCnpjDisplay, formatCompactBrl, formatCompactCount } from "./format";
import type { SocialLinkKind } from "./scribbles";
import { SocialScribbleIcon } from "./scribbles";

export const PAGE_SIZE_OPTIONS = [25, 50, 100, 200] as const;

function formatPhoneBr(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  return raw;
}

function googleMapsUrlOf(company: DescobertaCompany): string {
  if (company.latitude !== null && company.longitude !== null) {
    return `https://www.google.com/maps/search/?api=1&query=${company.latitude},${company.longitude}`;
  }
  const query = [company.street, company.number, company.city, company.state, "Brasil"]
    .filter(Boolean)
    .join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function TagsMenu({
  label,
  availableTags,
  onApplyTag,
  busy,
  compact = false,
}: {
  label: string;
  availableTags: readonly string[];
  onApplyTag: (tag: string) => void;
  busy: boolean;
  compact?: boolean;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [newTag, setNewTag] = useState("");

  function handleCreate(event: FormEvent) {
    event.preventDefault();
    const clean = newTag.trim();
    if (!clean) return;
    onApplyTag(clean);
    setNewTag("");
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            size={compact ? "xs" : "sm"}
            variant="outline"
            disabled={busy}
            className={cn(
              "gap-1.5 rounded-full",
              compact ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-xs",
            )}
          />
        }
      >
        <Tag aria-hidden="true" className={compact ? "size-3" : "size-3.5"} />
        <span>{label}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-2 p-2.5">
        <div>
          <span className="px-1 text-[11px] font-medium text-muted-foreground">
            <Trans>Add tag</Trans>
          </span>
          {availableTags.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {availableTags.map((tag) => (
                <Button
                  key={tag}
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() => {
                    onApplyTag(tag);
                    setOpen(false);
                  }}
                  className="h-6 rounded-full px-2 text-[11px]"
                >
                  <Tag aria-hidden="true" className="size-2.5" />
                  {tag}
                </Button>
              ))}
            </div>
          ) : null}
          <form onSubmit={handleCreate} className="mt-2 flex items-center gap-1">
            <Input
              aria-label={t`New tag`}
              placeholder={t`New tag…`}
              value={newTag}
              onChange={(event) => setNewTag(event.target.value)}
              className="h-7 flex-1 text-xs"
            />
            <Button type="submit" size="xs" disabled={!newTag.trim()} className="h-7 px-2">
              <Plus aria-hidden="true" className="size-3" />
            </Button>
          </form>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function DescobertaCompaniesTable({
  items,
  loading,
  error,
  errorTitle,
  errorDetail,
  total,
  totalIsExact,
  totalIsLowerBound = false,
  receitaPeriod,
  picked,
  onPickedChange,
  knownAccountKeys,
  tagsByCnpj,
  availableTags,
  onAddTagToCompanies,
  onRemoveTagFromCompany,
  onEnrichCompanies,
  onAddCompaniesToAccounts,
  onExcludeCompanies,
  onExportCompanies,
  exclusions,
  onRestoreExclusion,
  busy,
  pageSize,
  onPageSizeChange,
  pageIndex,
  hasNextPage,
  onPrevPage,
  onNextPage,
  onClearFilters,
  signalHits,
  signalScanBanner,
}: {
  items: readonly DescobertaCompany[];
  loading: boolean;
  error: boolean;
  /** What went wrong, when the caller knows (invalid filters, a search that took too long). */
  errorTitle?: string | undefined;
  errorDetail?: string | undefined;
  total: number | undefined;
  totalIsExact: boolean;
  /** The count stopped at its cap: show "10.000+". */
  totalIsLowerBound?: boolean;
  receitaPeriod?: string | null;
  picked: ReadonlySet<string>;
  onPickedChange: (next: Set<string>) => void;
  knownAccountKeys: ReadonlySet<string>;
  tagsByCnpj: Readonly<Record<string, readonly string[]>>;
  availableTags: readonly string[];
  onAddTagToCompanies: (cnpjs: readonly string[], tag: string) => void;
  onRemoveTagFromCompany: (cnpj: string, tag: string) => void;
  onEnrichCompanies: (companies: readonly DescobertaCompany[]) => void;
  /** Adds to Minhas Contas, counted against the monthly quota. Companies already there are never passed. */
  onAddCompaniesToAccounts: (companies: readonly DescobertaCompany[]) => void;
  onExcludeCompanies: (companies: readonly DescobertaCompany[]) => void;
  onExportCompanies: (companies: readonly DescobertaCompany[]) => void;
  exclusions: Exclusion[];
  onRestoreExclusion: (id: string) => Promise<void>;
  busy: boolean;
  pageSize: number;
  onPageSizeChange: (next: number) => void;
  pageIndex: number;
  hasNextPage: boolean;
  onPrevPage: () => void;
  onNextPage: () => void;
  onClearFilters: () => void;
  /** CNPJs a signal search over this list has marked so far. */
  signalHits?: ReadonlySet<string> | undefined;
  /** Progress of a signal search over the filtered companies, shown above the rows. */
  signalScanBanner?: ReactNode;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "pt-BR";
  const [, copyText] = useCopyText();

  const isInAccounts = (company: DescobertaCompany) => {
    if (company.inAccounts === true) return true;
    const domain = bareDomain(company.website);
    return knownAccountKeys.has(company.root) || (domain ? knownAccountKeys.has(domain) : false);
  };
  // Companies already in Minhas Contas stay visible but are never selected, added again or counted.
  const selectable = items.filter((item) => !isInAccounts(item));
  const allSelected = selectable.length > 0 && selectable.every((item) => picked.has(item.cnpj));
  const selectedRows = selectable.filter((item) => picked.has(item.cnpj));

  const receitaTooltip = receitaPeriod
    ? t`Source: Federal Revenue · Base ${receitaPeriod}`
    : t`Source: Federal Revenue`;

  function toggleRow(cnpj: string, checked: boolean) {
    const next = new Set(picked);
    if (checked) next.add(cnpj);
    else next.delete(cnpj);
    onPickedChange(next);
  }

  function toggleAll(checked: boolean) {
    if (checked) {
      onPickedChange(new Set(selectable.map((item) => item.cnpj)));
    } else {
      onPickedChange(new Set());
    }
  }

  const startItem = items.length === 0 ? 0 : pageIndex * pageSize + 1;
  const endItem = pageIndex * pageSize + items.length;

  return (
    <section
      aria-label={t`Company list`}
      data-testid="descoberta-companies-section"
      className="ui-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-[14px]"
    >
      {signalScanBanner}
      {/* Top Bulk Actions Bar */}
      <div
        data-testid="descoberta-bulk-bar"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-card/80 px-4 py-2.5"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Checkbox
            aria-label={t`Select all on the page`}
            checked={allSelected}
            disabled={selectable.length === 0}
            onCheckedChange={(on) => toggleAll(Boolean(on))}
          />
          {selectedRows.length > 0 ? (
            <span className="rounded-full bg-primary/12 px-2.5 py-0.5 text-xs font-medium text-primary tabular-nums">
              {t`${selectedRows.length} selected`}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground tabular-nums">
              {total !== undefined
                ? totalIsLowerBound
                  ? t`${formatCompactCount(total, locale)}+ companies found`
                  : totalIsExact
                    ? t`${formatCompactCount(total, locale)} companies found`
                    : t`About ${formatCompactCount(total, locale)} companies`
                : t`${items.length} companies on this page`}
            </span>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={selectedRows.length > 0 ? "default" : "outline"}
              disabled={selectedRows.length === 0 || busy}
              onClick={() => onEnrichCompanies(selectedRows)}
              title={t`Queues the companies to look up their website and social profiles, at no cost. Buying committee contacts: coming soon.`}
              data-testid="descoberta-enrich"
              className="h-8 gap-1.5 rounded-full px-3 text-xs"
            >
              <EnrichScribble size={14} />
              <Trans>Enrich</Trans>
            </Button>

            <Button
              type="button"
              size="sm"
              variant={selectedRows.length > 0 ? "default" : "outline"}
              disabled={selectedRows.length === 0 || busy}
              onClick={() => onAddCompaniesToAccounts(selectedRows)}
              title={t`Adds the companies to My Accounts. Each one counts against the monthly quota.`}
              data-testid="descoberta-add-accounts"
              className="h-8 gap-1.5 rounded-full px-3 text-xs"
            >
              <Plus aria-hidden="true" className="size-3.5" />
              {selectedRows.length > 0
                ? t`Add ${selectedRows.length} to My Accounts`
                : t`Add to My Accounts`}
            </Button>

            <TagsMenu
              label={t`Tags`}
              availableTags={availableTags}
              busy={selectedRows.length === 0 || busy}
              onApplyTag={(tag) =>
                onAddTagToCompanies(
                  selectedRows.map((row) => row.cnpj),
                  tag,
                )
              }
            />

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={items.length === 0}
              onClick={() => onExportCompanies(selectedRows.length > 0 ? selectedRows : items)}
              className="h-8 gap-1.5 rounded-full px-3 text-xs"
            >
              <Download aria-hidden="true" className="size-3.5" />
              <Trans>Export</Trans>
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={selectedRows.length === 0 || busy}
              onClick={() => onExcludeCompanies(selectedRows)}
              className="h-8 gap-1.5 rounded-full px-3 text-xs"
            >
              <Ban aria-hidden="true" className="size-3.5" />
              <Trans>Exclusion list</Trans>
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {selectedRows.length > 0 ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => onPickedChange(new Set())}
              className="rounded-full text-xs"
            >
              <Trans>Clear selection</Trans>
            </Button>
          ) : null}
          <ExclusionsSheet exclusions={exclusions} onRestore={onRestoreExclusion} />
        </div>
      </div>

      {/* Table Content */}
      {loading && items.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-16">
          <LoadingState label={t`Loading companies…`} />
        </div>
      ) : error ? (
        <div className="flex flex-1 items-center justify-center py-16">
          <EmptyState
            testId="descoberta-list-error"
            icon={<Building2 aria-hidden="true" className="text-destructive" />}
            title={errorTitle ?? <Trans>Could not load the company list.</Trans>}
            {...(errorDetail ? { description: errorDetail } : {})}
          />
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-16">
          <EmptyState
            icon={<Building2 aria-hidden="true" />}
            title={<Trans>No company matches the selected filters.</Trans>}
            action={
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={onClearFilters}
              >
                <Trans>Clear filters</Trans>
              </Button>
            }
          />
        </div>
      ) : (
        <div className="rk-scroll min-h-0 flex-1 overflow-auto">
          <Table className="w-full min-w-[64rem] table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className={cn(FIRST_HEAD, "w-[26%] pl-4")}>
                  <Trans>Company</Trans>
                </TableHead>
                <TableHead className={cn(HEAD, "w-[17%]")}>
                  <Trans>Actions</Trans>
                </TableHead>
                <TableHead className={cn(HEAD, "w-[16%]")}>
                  <Trans>Phone / E-mail</Trans>
                </TableHead>
                <TableHead className={cn(HEAD, "w-[12%]")}>
                  <Trans>Links</Trans>
                </TableHead>
                <TableHead className={cn(HEAD, "w-[16%]")}>
                  <Trans>Activities</Trans>
                </TableHead>
                <TableHead className={cn(HEAD, "w-[13%] pr-4")}>
                  <Trans>Tags</Trans>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((company) => {
                const isSelected = picked.has(company.cnpj);
                const primaryName =
                  company.tradeName?.trim() ||
                  company.legalName?.trim() ||
                  formatCnpjDisplay(company.cnpj);
                const secondaryLegal =
                  company.tradeName?.trim() &&
                  company.legalName?.trim() &&
                  company.tradeName.trim().toLowerCase() !== company.legalName.trim().toLowerCase()
                    ? company.legalName.trim()
                    : null;
                const domain = bareDomain(company.website);
                const formattedCnpj = formatCnpjDisplay(company.cnpj);
                const cnaeFormatted = formatCnae(company.cnae);
                const cnaeTitle =
                  company.cnaeText ?? cnaeByCode(company.cnae)?.description ?? company.cnae;

                const inAccounts = isInAccounts(company);
                const customTags = tagsByCnpj[company.cnpj] ?? [];

                const links: ReadonlyArray<{
                  kind: SocialLinkKind;
                  label: string;
                  url: string | null | undefined;
                }> = [
                  { kind: "website", label: t`Website`, url: company.website },
                  { kind: "linkedin", label: "LinkedIn", url: company.linkedin },
                  { kind: "instagram", label: "Instagram", url: company.instagram },
                  { kind: "facebook", label: "Facebook", url: company.facebook },
                  { kind: "x", label: "X", url: null },
                ];

                const activityTooltip = [
                  `${cnaeFormatted} — ${cnaeTitle}`,
                  company.employeeBand
                    ? t`Estimated employees: ${company.employeeBand.label}`
                    : null,
                  company.capital !== null
                    ? t`Share capital: ${formatCompactBrl(company.capital, locale)}`
                    : null,
                  receitaTooltip,
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <TableRow
                    key={company.cnpj}
                    data-state={isSelected ? "selected" : undefined}
                    className="group/row h-16 align-middle"
                  >
                    {/* 1. Checkbox + Empresa */}
                    <TableCell className={cn(FIRST_CELL, "py-2 pl-4")}>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Checkbox
                          aria-label={t`Select ${primaryName}`}
                          checked={isSelected && !inAccounts}
                          disabled={inAccounts}
                          onCheckedChange={(on) => toggleRow(company.cnpj, Boolean(on))}
                        />
                        <CompanyMark
                          name={primaryName}
                          domain={domain}
                          className="size-8 text-xs"
                        />
                        <IconTooltip
                          label={`${primaryName} · CNPJ ${formattedCnpj} · ${company.city}/${company.state} · ${receitaTooltip}`}
                        >
                          <div className="flex min-w-0 flex-1 flex-col">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-[13px] font-medium text-foreground">
                                {primaryName}
                              </span>
                              {inAccounts ? (
                                <Badge
                                  variant="secondary"
                                  data-testid="descoberta-in-accounts"
                                  className="h-4 shrink-0 rounded-full px-1.5 text-[10px]"
                                >
                                  <Trans>Already in your accounts</Trans>
                                </Badge>
                              ) : null}
                              {signalHits?.has(company.cnpj) ? (
                                <Badge
                                  data-testid="descoberta-signal-hit"
                                  className="h-4 shrink-0 rounded-full px-1.5 text-[10px]"
                                >
                                  <Trans>signal</Trans>
                                </Badge>
                              ) : null}
                            </span>
                            {secondaryLegal ? (
                              <span className="truncate text-[11px] text-muted-foreground">
                                {secondaryLegal}
                              </span>
                            ) : null}
                            <span className="truncate text-[11px] text-muted-foreground/85 tabular-nums">
                              {formattedCnpj} · {company.headOffice ? t`Head office` : t`Branch`} ·{" "}
                              {company.city}/{company.state}
                            </span>
                          </div>
                        </IconTooltip>
                      </div>
                    </TableCell>

                    {/* 2. Ações (Enriquecer, Adicionar, Etiquetas, …) */}
                    <TableCell className="py-2">
                      <div className="flex items-center gap-1">
                        <IconTooltip label={t`Enrich contacts and data for ${primaryName}`}>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={busy}
                            onClick={() => onEnrichCompanies([company])}
                            className="h-7 gap-1 rounded-full px-2.5 text-xs"
                          >
                            <EnrichScribble size={13} />
                            <Trans>Enrich</Trans>
                          </Button>
                        </IconTooltip>

                        {inAccounts ? null : (
                          <IconTooltip label={t`Add ${primaryName} to My Accounts`}>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={busy}
                              data-testid="descoberta-row-add-accounts"
                              onClick={() => onAddCompaniesToAccounts([company])}
                              className="h-7 gap-1 rounded-full px-2.5 text-xs"
                            >
                              <Plus aria-hidden="true" className="size-3" />
                              <Trans>Add</Trans>
                            </Button>
                          </IconTooltip>
                        )}

                        <TagsMenu
                          label={t`Tags`}
                          compact
                          availableTags={availableTags}
                          busy={busy}
                          onApplyTag={(tag) => onAddTagToCompanies([company.cnpj], tag)}
                        />

                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                aria-label={t`More actions for ${primaryName}`}
                                className="rounded-full"
                              />
                            }
                          >
                            <MoreHorizontal aria-hidden="true" className="size-3.5" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuItem onClick={() => void copyText(formattedCnpj)}>
                              <Copy aria-hidden="true" className="size-3.5" />
                              <Trans>Copy CNPJ</Trans>
                            </DropdownMenuItem>
                            {inAccounts ? null : (
                              <DropdownMenuItem onClick={() => onAddCompaniesToAccounts([company])}>
                                <Plus aria-hidden="true" className="size-3.5" />
                                <Trans>Add to My Accounts</Trans>
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              onClick={() =>
                                window.open(
                                  googleMapsUrlOf(company),
                                  "_blank",
                                  "noopener,noreferrer",
                                )
                              }
                            >
                              <ExternalLink aria-hidden="true" className="size-3.5" />
                              <Trans>Open in Google Maps</Trans>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => onExcludeCompanies([company])}
                            >
                              <Ban aria-hidden="true" className="size-3.5" />
                              <Trans>Move to exclusion list</Trans>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>

                    {/* 3. Telefone / E-mail ("Enriqueça para ver") */}
                    <TableCell className="py-2">
                      <div className="flex min-w-0 flex-col items-start gap-0.5 text-xs">
                        {company.phone ? (
                          <IconTooltip label={receitaTooltip}>
                            <span className="truncate text-foreground tabular-nums">
                              {formatPhoneBr(company.phone)}
                            </span>
                          </IconTooltip>
                        ) : (
                          <IconTooltip
                            label={t`Enrich the company to reveal phones and decision makers`}
                          >
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onEnrichCompanies([company])}
                              className="inline-flex items-center gap-1 text-left text-[11.5px] text-muted-foreground underline decoration-dotted underline-offset-3 hover:text-foreground"
                            >
                              <Trans>Enrich to see</Trans>
                            </button>
                          </IconTooltip>
                        )}

                        {company.emailDomain ? (
                          <IconTooltip
                            label={t`Corporate domain (@${company.emailDomain}) · ${receitaTooltip}`}
                          >
                            <span className="truncate text-[11px] text-muted-foreground">
                              @{company.emailDomain}
                            </span>
                          </IconTooltip>
                        ) : (
                          <IconTooltip label={t`Enrich the company to find verified e-mails`}>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onEnrichCompanies([company])}
                              className="inline-flex items-center gap-1 text-left text-[11px] text-muted-foreground/80 underline decoration-dotted underline-offset-3 hover:text-foreground"
                            >
                              <Trans>Enrich to see</Trans>
                            </button>
                          </IconTooltip>
                        )}
                      </div>
                    </TableCell>

                    {/* 4. Links (Site, LinkedIn, Instagram, Facebook, X — lit only when present) */}
                    <TableCell className="py-2">
                      <div className="flex items-center gap-1.5">
                        {links.map((entry) =>
                          entry.url ? (
                            <IconTooltip
                              key={entry.kind}
                              label={t`${entry.label}: ${entry.url} · Source: Website / Web enrichment`}
                            >
                              <a
                                href={entry.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`${entry.label} ${primaryName}`}
                                className="inline-flex size-6 items-center justify-center rounded-md hover:bg-muted focus-brand"
                              >
                                <SocialScribbleIcon kind={entry.kind} active size={15} />
                              </a>
                            </IconTooltip>
                          ) : (
                            <IconTooltip key={entry.kind} label={t`${entry.label} not identified`}>
                              <span
                                role="img"
                                aria-label={t`${entry.label} not identified`}
                                className="inline-flex size-6 items-center justify-center rounded-md"
                              >
                                <SocialScribbleIcon kind={entry.kind} active={false} size={15} />
                              </span>
                            </IconTooltip>
                          ),
                        )}
                      </div>
                    </TableCell>

                    {/* 5. Atividades */}
                    <TableCell className="py-2">
                      <IconTooltip label={activityTooltip}>
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-xs text-foreground">{cnaeTitle}</span>
                          <span className="truncate text-[11px] text-muted-foreground tabular-nums">
                            {cnaeFormatted}
                            {company.employeeBand ? ` · ~${company.employeeBand.label} func.` : ""}
                          </span>
                        </div>
                      </IconTooltip>
                    </TableCell>

                    {/* 6. Etiquetas */}
                    <TableCell className="py-2 pr-4">
                      <div className="flex flex-wrap items-center gap-1">
                        {company.mei ? (
                          <IconTooltip label={receitaTooltip}>
                            <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                              MEI
                            </Badge>
                          </IconTooltip>
                        ) : company.simples ? (
                          <IconTooltip label={receitaTooltip}>
                            <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                              <Trans>Simples</Trans>
                            </Badge>
                          </IconTooltip>
                        ) : null}

                        {company.debtTotal && company.debtTotal > 0 ? (
                          <IconTooltip
                            label={t`Tax debt: ${formatCompactBrl(company.debtTotal, locale)} · Source: PGFN`}
                          >
                            <Badge variant="warning" className="h-5 px-1.5 text-[10px]">
                              PGFN
                            </Badge>
                          </IconTooltip>
                        ) : null}

                        {customTags.map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex h-5 max-w-28 items-center gap-1 rounded-full bg-primary/12 px-2 text-[10px] font-medium text-primary"
                          >
                            <span className="truncate">{tag}</span>
                            <button
                              type="button"
                              aria-label={t`Remove tag ${tag}`}
                              onClick={() => onRemoveTagFromCompany(company.cnpj, tag)}
                              className="hover:text-foreground"
                            >
                              <X aria-hidden="true" className="size-2.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Bottom Pagination Bar with "Itens por página" */}
      <div
        data-testid="descoberta-pagination"
        className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-card/80 px-4 py-2 text-xs"
      >
        <div className="flex items-center gap-2">
          <label htmlFor="descoberta-page-size" className="text-muted-foreground">
            <Trans>Items per page</Trans>
          </label>
          <NativeSelect
            id="descoberta-page-size"
            aria-label={t`Items per page`}
            value={String(pageSize)}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
            className="w-20 text-xs"
          >
            {PAGE_SIZE_OPTIONS.map((opt) => (
              <NativeSelectOption key={opt} value={String(opt)}>
                {opt}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-muted-foreground tabular-nums">
            {items.length > 0
              ? total !== undefined
                ? t`${startItem}–${endItem} of ${formatCompactCount(total, locale)}`
                : t`Page ${pageIndex + 1} (${startItem}–${endItem})`
              : t`Page ${pageIndex + 1}`}
          </span>

          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={pageIndex === 0 || loading}
              onClick={onPrevPage}
              className="h-7 gap-1 rounded-full px-2.5"
            >
              <ChevronLeft aria-hidden="true" className="size-3.5" />
              <Trans>Previous</Trans>
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!hasNextPage || loading}
              onClick={onNextPage}
              className="h-7 gap-1 rounded-full px-2.5"
            >
              <Trans>Next</Trans>
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
