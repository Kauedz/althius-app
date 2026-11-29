import {
  Button,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Tag, X } from "lucide-react";
import { useState } from "react";
import { LoadingState } from "../../components/ai/primitives";
import { selectedSpaceId } from "../../lib/rpc";
import { CompanyMark } from "../../pages/accounts/account-parts";
import { descobertaApi } from "./api";
import { formatCnpjDisplay } from "./format";

/**
 * The workspace's tags and the companies under each, opened from a quiet button like the exclusion list: pick a tag,
 * see who has it, take it off. It follows the tags wherever they change.
 */
export function TagsSheet({
  tagCount,
  onRemoveTag,
}: {
  tagCount: number;
  onRemoveTag: (cnpj: string, tag: string) => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const space = selectedSpaceId() ?? "default";
  const query = useQuery({
    queryKey: ["descoberta", "tagged", space, picked ?? ""],
    queryFn: () => descobertaApi.listTagged(picked),
    enabled: open && tagCount > 0,
  });
  if (tagCount === 0) return null;
  const tags = query.data?.tags ?? [];
  // Until one is picked, the server sends the first tag's companies.
  const current = picked ?? tags[0]?.tag;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button size="sm" variant="ghost" className="justify-start text-muted-foreground" />
        }
      >
        <Tag aria-hidden="true" />
        {t`Tags`} · {tagCount}
      </SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{t`Tags`}</SheetTitle>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">
          <div className="flex flex-wrap gap-1.5">
            {tags.map((entry) => (
              <Button
                key={entry.tag}
                type="button"
                size="xs"
                variant={entry.tag === current ? "default" : "secondary"}
                aria-pressed={entry.tag === current}
                onClick={() => setPicked(entry.tag)}
                className="h-7 rounded-full px-2.5 text-xs"
              >
                {entry.tag} · {entry.count}
              </Button>
            ))}
          </div>
          {query.isLoading ? (
            <LoadingState label={t`Loading companies…`} />
          ) : (
            <ul className="flex min-h-0 flex-col gap-1 overflow-auto">
              {(query.data?.companies ?? []).map((company) => (
                <li
                  key={company.cnpj}
                  data-testid="descoberta-tagged-company"
                  className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/60"
                >
                  <CompanyMark name={company.name} domain={null} className="size-8" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">{company.name}</span>
                    <span className="truncate text-xs text-muted-foreground tabular-nums">
                      {formatCnpjDisplay(company.cnpj)}
                      {company.city ? ` · ${company.city}/${company.state}` : ""}
                    </span>
                  </div>
                  {current ? (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t`Remove tag ${current}`}
                      onClick={() => onRemoveTag(company.cnpj, current)}
                      className="rounded-full"
                    >
                      <X aria-hidden="true" className="size-3.5" />
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
