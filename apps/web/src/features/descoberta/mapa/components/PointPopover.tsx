import { Badge, Button, cn } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ExternalLink, Plus, Radar, Route, X } from "lucide-react";
import { companyAddressLine, companyDisplayName, formatCnpj } from "../geo";
import { PinScribbleIcon } from "../scribble-icons";
import type { DescobertaCompany, SelectedPointPopover } from "../types";

/**
 * Click popover over a map point.
 * - Single company: displays name, formatted CNPJ, address, and direct actions ("Ver ficha",
 *   "Adicionar à rota", "Radar aqui").
 * - Multiple companies at the same coordinate: opens `"N empresas neste ponto"` with a scrollable
 *   list of name + CNPJ, each clickable to open the company ficha or add to the route.
 */
export function PointPopover({
  selection,
  routeCnpjs,
  routeFull,
  onClose,
  onOpenCompany,
  onAddToAccounts,
  onAddToRoute,
  onOpenRadarHere,
}: {
  selection: SelectedPointPopover;
  routeCnpjs: ReadonlySet<string>;
  routeFull: boolean;
  onClose: () => void;
  onOpenCompany?: (company: DescobertaCompany) => void;
  /** Adds the company to Minhas Contas; companies already there show a badge instead. */
  onAddToAccounts?: (company: DescobertaCompany) => void;
  onAddToRoute: (company: DescobertaCompany) => void;
  onOpenRadarHere: (latitude: number, longitude: number, label?: string) => void;
}) {
  const { t } = useLingui();
  const { group, x, y } = selection;
  const companies = group.companies;
  const isMulti = companies.length > 1;
  const below = y < 280;

  return (
    <div
      role="dialog"
      aria-label={
        isMulti ? t`${companies.length} companies at this point` : companyDisplayName(companies[0]!)
      }
      data-testid="map-point-popover"
      style={{
        left: `clamp(12px, ${x}px - 10rem, calc(100% - 21rem))`,
        top: y,
        transform: below ? "translateY(14px)" : "translateY(calc(-100% - 18px))",
      }}
      className="menu-surface t-panel-reveal pointer-events-auto absolute z-30 flex w-80 flex-col rounded-2xl border border-border/70 text-popover-foreground"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <PinScribbleIcon size={16} className="text-primary" />
          <span className="truncate text-xs font-semibold text-foreground">
            {isMulti
              ? t`${companies.length} companies at this point`
              : companyDisplayName(companies[0]!)}
          </span>
        </div>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="rounded-full"
          aria-label={t`Close`}
          onClick={onClose}
        >
          <X className="size-3.5" />
        </Button>
      </div>

      {(() => {
        const precision = companies[0]?.geoPrecision;
        const note =
          precision === "address"
            ? null
            : precision === "cep"
              ? isMulti
                ? t`Approximate location: these companies share a CEP and are placed at its centre, not at their street number.`
                : t`Approximate location: centre of the CEP, not the street number.`
              : t`Approximate location: centre of the city.`;
        return note ? (
          <p
            data-testid="map-point-precision"
            className="border-b border-border/60 px-3.5 py-1.5 text-[11px] text-muted-foreground"
          >
            {note}
          </p>
        ) : null;
      })()}

      {isMulti ? (
        <ul className="flex max-h-64 flex-col divide-y divide-border/50 overflow-y-auto px-1.5 py-1">
          {companies.map((company) => {
            const inRoute = routeCnpjs.has(company.cnpj);
            return (
              <li key={company.cnpj} className="flex items-center justify-between gap-2 px-2 py-2">
                <button
                  type="button"
                  onClick={() => onOpenCompany?.(company)}
                  className="flex min-w-0 flex-1 flex-col text-left outline-none hover:underline"
                >
                  <span className="truncate text-xs font-medium text-foreground">
                    {companyDisplayName(company)}
                  </span>
                  <span className="truncate text-[11px] text-muted-foreground tabular-nums">
                    {formatCnpj(company.cnpj)}
                  </span>
                </button>
                <Button
                  type="button"
                  size="icon-xs"
                  variant={inRoute ? "secondary" : "ghost"}
                  disabled={inRoute || routeFull}
                  className="shrink-0 rounded-full"
                  aria-label={t`Add to route`}
                  title={inRoute ? t`On route` : t`Add to route`}
                  onClick={() => onAddToRoute(company)}
                >
                  <Route className="size-3.5" />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        (() => {
          const company = companies[0]!;
          const address = companyAddressLine(company);
          const inRoute = routeCnpjs.has(company.cnpj);
          return (
            <div className="flex flex-col gap-2.5 px-3.5 py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="neutral" className="tabular-nums">
                  {formatCnpj(company.cnpj)}
                </Badge>
                {company.cnaeText ? (
                  <Badge variant="outline" className="max-w-full truncate">
                    {company.cnaeText}
                  </Badge>
                ) : null}
                {company.inAccounts ? (
                  <Badge variant="secondary" data-testid="map-point-in-accounts">
                    <Trans>Already in your accounts</Trans>
                  </Badge>
                ) : null}
              </div>
              {address ? <p className="text-xs text-muted-foreground">{address}</p> : null}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {onOpenCompany ? (
                  <Button
                    type="button"
                    size="xs"
                    className="rounded-full"
                    onClick={() => onOpenCompany(company)}
                  >
                    <ExternalLink className="size-3" />
                    <Trans>View profile</Trans>
                  </Button>
                ) : null}
                {onAddToAccounts && !company.inAccounts ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="rounded-full"
                    data-testid="map-point-add-accounts"
                    onClick={() => onAddToAccounts(company)}
                  >
                    <Plus className="size-3" />
                    <Trans>Add to My Accounts</Trans>
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={inRoute || routeFull}
                  className={cn("rounded-full", inRoute && "border-primary/40 text-primary")}
                  onClick={() => onAddToRoute(company)}
                >
                  <Route className="size-3" />
                  {inRoute ? <Trans>On route</Trans> : <Trans>Add to route</Trans>}
                </Button>
              </div>
            </div>
          );
        })()
      )}

      <div className="flex items-center justify-between border-t border-border/60 px-3.5 py-2">
        <span className="truncate text-[11px] text-muted-foreground">
          {companies[0]?.city ? `${companies[0].city} - ${companies[0].state}` : ""}
        </span>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-6 rounded-full px-2 text-[11px]"
          onClick={() =>
            onOpenRadarHere(
              group.latitude,
              group.longitude,
              isMulti
                ? `${companies[0]?.district ?? companies[0]?.city ?? ""}`.trim() || undefined
                : companyDisplayName(companies[0]!),
            )
          }
        >
          <Radar className="size-3" />
          <Trans>Radar here</Trans>
        </Button>
      </div>
    </div>
  );
}
