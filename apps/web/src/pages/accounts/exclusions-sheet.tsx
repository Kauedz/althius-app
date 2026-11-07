import type { Exclusion } from "@althius/contracts";
import {
  Button,
  Input,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Ban } from "lucide-react";
import { useState } from "react";
import { CompanyMark } from "./account-parts";

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The first eight digits of a CNPJ, written as the registry writes them: 11.222.333. */
const rootLabel = (root: string) => `${root.slice(0, 2)}.${root.slice(2, 5)}.${root.slice(5, 8)}`;

/**
 * The companies that are never proposed again, each with what recognizes it (its site, or its CNPJ root and so every
 * branch), opened from a quiet button and searchable; each can be allowed again.
 */
export function ExclusionsSheet({
  exclusions,
  onRestore,
}: {
  exclusions: Exclusion[];
  onRestore: (id: string) => Promise<void>;
}) {
  const { t, i18n } = useLingui();
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  if (exclusions.length === 0) return null;
  const shown = exclusions.filter(
    (item) =>
      !filter ||
      fold(`${item.name} ${item.domain ?? ""} ${item.cnpjRoot ?? ""}`).includes(fold(filter)),
  );
  const count = exclusions.length;

  return (
    <Sheet>
      <SheetTrigger
        render={
          <Button size="sm" variant="ghost" className="justify-start text-muted-foreground" />
        }
      >
        <Ban aria-hidden="true" />
        {t`Excluded · ${count}`}
      </SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>
            <Trans>Excluded companies</Trans>
          </SheetTitle>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">
          {count > 8 ? (
            <Input
              aria-label={t`Search excluded`}
              placeholder={t`Search`}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          ) : null}
          <ul className="flex min-h-0 flex-col gap-1 overflow-auto">
            {shown.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/60"
              >
                <CompanyMark name={item.name} domain={item.domain} className="size-8" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{item.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {item.domain ??
                      (item.cnpjRoot ? t`CNPJ ${rootLabel(item.cnpjRoot)} and branches` : "")}
                    {" · "}
                    {new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium" }).format(
                      new Date(item.createdAt),
                    )}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy(item.id);
                    try {
                      await onRestore(item.id);
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  <Trans>Allow again</Trans>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </SheetContent>
    </Sheet>
  );
}
