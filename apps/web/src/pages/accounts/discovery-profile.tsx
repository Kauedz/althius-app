import { newClientId } from "@althius/core";
import { Button, cn, Textarea } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { BookmarkSimple, FunnelSimple, X } from "@phosphor-icons/react";
import { useState } from "react";
import type { DiscoveryFilters } from "../../lib/discovery/filters";
import {
  applyProfileSuggestions,
  interpretProfilePrompt,
  MAX_PROFILE_PROMPT,
  type ProfilePreset,
  type ProfileSuggestion,
  readProfilePresets,
  suggestionKey,
  writeProfilePresets,
} from "../../lib/discovery/profile-prompt";
import { useCnaeSynonyms } from "../../lib/discovery/use-cnae-synonyms";

/**
 * The custom part of "Personalizar filtros": the person describes the companies they want in their
 * own words. The text is read into filter chips (activity, state, size, head office, site, phone)
 * that can be removed before applying, and the text itself goes with the search so the bot refines
 * the filters it could not map and ranks the companies by fit. Saved profiles come back in one click.
 */
export function DiscoveryProfileCard({
  prompt,
  onPromptChange,
  filters,
  onApply,
}: {
  prompt: string;
  onPromptChange: (prompt: string) => void;
  filters: DiscoveryFilters;
  onApply: (filters: DiscoveryFilters) => void;
}) {
  const { t } = useLingui();
  const cnae = useCnaeSynonyms();
  const [suggestions, setSuggestions] = useState<ProfileSuggestion[] | null>(null);
  const [presets, setPresets] = useState<ProfilePreset[]>(() => readProfilePresets());
  const [presetName, setPresetName] = useState("");
  const [naming, setNaming] = useState(false);

  const labelOf = (item: ProfileSuggestion): string => {
    switch (item.kind) {
      case "size":
        return item.code === "demais" ? t`Mid or large size` : item.label;
      case "branch":
        return item.code === "matriz" ? t`Head office` : t`Branch`;
      case "hasWebsite":
        return t`Has a website`;
      case "hasPhone":
        return t`Has a phone`;
      default:
        return item.label;
    }
  };
  const kindOf = (item: ProfileSuggestion): string => {
    switch (item.kind) {
      case "cnae":
        return t`Activity`;
      case "state":
        return t`State`;
      case "size":
        return t`Size`;
      default:
        return t`Company`;
    }
  };

  function interpret() {
    setSuggestions(interpretProfilePrompt(prompt, cnae.data?.CNAE_ACTIVITIES ?? []));
  }

  function savePreset() {
    const name = presetName.trim() || prompt.trim().slice(0, 40);
    if (!name || !prompt.trim()) return;
    const next = [
      { id: newClientId(), name, prompt: prompt.trim(), filters },
      ...presets.filter((preset) => preset.name !== name),
    ];
    setPresets(next);
    writeProfilePresets(next);
    setNaming(false);
    setPresetName("");
  }

  function removePreset(id: string) {
    const next = presets.filter((preset) => preset.id !== id);
    setPresets(next);
    writeProfilePresets(next);
  }

  return (
    <section
      aria-label={t`Custom profile`}
      className="ui-card flex flex-col gap-3 p-4"
      data-testid="discovery-profile"
    >
      <div className="flex flex-col gap-0.5">
        <h2 className="text-sm font-medium">
          <Trans>Describe the company profile you're looking for</Trans>
        </h2>
        <p className="text-[12.5px] text-muted-foreground">
          <Trans>
            In your own words. We turn it into filters you can review, and the bot uses the text to
            refine the search and rank the companies by fit.
          </Trans>
        </p>
      </div>
      <Textarea
        value={prompt}
        maxLength={MAX_PROFILE_PROMPT}
        onChange={(event) => {
          onPromptChange(event.target.value);
          setSuggestions(null);
        }}
        rows={3}
        placeholder={t`E.g. food distributors in São Paulo, small size, head office, with a website, that are hiring sales reps`}
        aria-label={t`Custom profile`}
        data-testid="discovery-profile-prompt"
        className="min-h-20 resize-y rounded-xl"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          className="rounded-full"
          disabled={!prompt.trim() || cnae.loading}
          onClick={interpret}
          data-testid="discovery-profile-interpret"
        >
          <FunnelSimple aria-hidden="true" weight="light" />
          <Trans>Turn into filters</Trans>
        </Button>
        {naming ? (
          <span className="flex items-center gap-1.5">
            <input
              value={presetName}
              onChange={(event) => setPresetName(event.target.value)}
              placeholder={t`Profile name`}
              aria-label={t`Profile name`}
              className="h-8 w-44 rounded-full border border-border/70 bg-background px-3 text-[13px] outline-none focus:border-ring"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={savePreset}
            >
              <Trans>Save</Trans>
            </Button>
          </span>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="rounded-full"
            disabled={!prompt.trim()}
            onClick={() => setNaming(true)}
          >
            <BookmarkSimple aria-hidden="true" weight="light" />
            <Trans>Save profile</Trans>
          </Button>
        )}
        <span className="ms-auto text-xs tabular-nums text-muted-foreground">
          {prompt.length}/{MAX_PROFILE_PROMPT}
        </span>
      </div>

      {suggestions ? (
        suggestions.length > 0 ? (
          <div
            className="flex flex-col gap-2 rounded-xl bg-foreground/[0.03] p-3"
            data-testid="discovery-profile-suggestions"
          >
            <span className="text-[12px] text-muted-foreground">
              <Trans>Filters found in your text. Remove what doesn't fit, then apply.</Trans>
            </span>
            <ul className="flex flex-wrap gap-1.5">
              {suggestions.map((item) => (
                <li key={suggestionKey(item)}>
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border/70 bg-background py-1 ps-3 pe-1 text-[12.5px]">
                    <span className="text-muted-foreground">{kindOf(item)}:</span>
                    <span className="truncate">{labelOf(item)}</span>
                    <button
                      type="button"
                      aria-label={t`Remove ${labelOf(item)}`}
                      onClick={() =>
                        setSuggestions((list) =>
                          (list ?? []).filter(
                            (other) => suggestionKey(other) !== suggestionKey(item),
                          ),
                        )
                      }
                      className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground"
                    >
                      <X aria-hidden="true" className="size-3" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            <Button
              type="button"
              size="sm"
              className="self-start rounded-full"
              data-testid="discovery-profile-apply"
              onClick={() => {
                onApply(applyProfileSuggestions(filters, suggestions));
                setSuggestions(null);
              }}
            >
              <Trans>Apply filters</Trans>
            </Button>
          </div>
        ) : (
          <p className="rounded-xl bg-foreground/[0.03] p-3 text-[12.5px] text-muted-foreground">
            <Trans>
              No filter could be read from the text. Pick an activity below; the bot still uses your
              description when it searches.
            </Trans>
          </p>
        )
      ) : null}

      {presets.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-muted-foreground">
            <Trans>Saved profiles</Trans>
          </span>
          <ul className="flex flex-wrap gap-1.5">
            {presets.map((preset) => (
              <li key={preset.id}>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border py-1 ps-3 pe-1 text-[12.5px]",
                    preset.prompt === prompt.trim()
                      ? "border-primary/50 bg-primary/10"
                      : "border-border/70 bg-background",
                  )}
                >
                  <button
                    type="button"
                    className="max-w-48 truncate"
                    onClick={() => {
                      onPromptChange(preset.prompt);
                      onApply(preset.filters);
                      setSuggestions(null);
                    }}
                  >
                    {preset.name}
                  </button>
                  <button
                    type="button"
                    aria-label={t`Delete ${preset.name}`}
                    onClick={() => removePreset(preset.id)}
                    className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground"
                  >
                    <X aria-hidden="true" className="size-3" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
