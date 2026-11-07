import type { AccountLocation } from "@althius/contracts";
import {
  formatPostalCode,
  hasMappableLocation,
  locationLines,
  mapUrl,
  normalizePostalCode,
} from "@althius/contracts";
import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, useState } from "react";
import { BrazilMap, stateCodeOf } from "../../components/maps/brazil-map";

type Draft = {
  postalCode: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
};

const EMPTY: Draft = {
  postalCode: "",
  street: "",
  number: "",
  complement: "",
  district: "",
  city: "",
  state: "",
};

function draftOf(location: AccountLocation | null): Draft {
  if (!location) return EMPTY;
  return {
    postalCode: location.postalCode ? formatPostalCode(location.postalCode) : "",
    street: location.street ?? "",
    number: location.number ?? "",
    complement: location.complement ?? "",
    district: location.district ?? "",
    city: location.city ?? "",
    state: location.state ?? "",
  };
}

/**
 * Where the company is: the address in lines, a sketch of Brazil with its state (and a pin when there is a point) and
 * links to open it in a map app. With no address it offers the CEP, the CNPJ or typing it; the account is never
 * dropped for lacking one.
 */
export function AccountLocationSection({
  location,
  legalIdentifier,
  onSave,
  onLookup,
  onCompleteFromRegistry,
}: {
  location: AccountLocation | null;
  legalIdentifier: string | null;
  onSave: (input: Partial<Draft>) => Promise<void>;
  /** What a CEP says, to check before saving; null when unknown. */
  onLookup: (postalCode: string) => Promise<AccountLocation | null>;
  /** Reads the address from the company registry, using the CNPJ the account has. */
  onCompleteFromRegistry: () => Promise<void>;
}) {
  const { t } = useLingui();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(draftOf(location));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<"unknown" | "failed" | null>(null);

  const set = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setMessage(null);
  };

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch {
      setMessage("failed");
    } finally {
      setBusy(false);
    }
  }

  const code = normalizePostalCode(draft.postalCode);

  async function lookup() {
    if (!code) return;
    await run(async () => {
      const found = await onLookup(code);
      if (!found) {
        setMessage("unknown");
        return;
      }
      setDraft(draftOf(found));
      setEditing(true);
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      await onSave(draft);
      setEditing(false);
    });
  }

  const form = (
    <form onSubmit={(event) => void save(event)} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t`CEP`}
          placeholder={t`CEP`}
          inputMode="numeric"
          value={draft.postalCode}
          onChange={(event) => set({ postalCode: event.target.value })}
          className="max-w-36"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || !code}
          onClick={() => void lookup()}
        >
          <Trans>Look up</Trans>
        </Button>
        {legalIdentifier ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await onCompleteFromRegistry();
                setEditing(false);
              })
            }
          >
            <Trans>Complete from CNPJ</Trans>
          </Button>
        ) : null}
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
        <Input
          aria-label={t`Street`}
          placeholder={t`Street`}
          value={draft.street}
          onChange={(event) => set({ street: event.target.value })}
        />
        <Input
          aria-label={t`Number`}
          placeholder={t`Number`}
          value={draft.number}
          onChange={(event) => set({ number: event.target.value })}
        />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Input
          aria-label={t`Complement`}
          placeholder={t`Complement`}
          value={draft.complement}
          onChange={(event) => set({ complement: event.target.value })}
        />
        <Input
          aria-label={t`District`}
          placeholder={t`District`}
          value={draft.district}
          onChange={(event) => set({ district: event.target.value })}
        />
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_6rem]">
        <Input
          aria-label={t`City`}
          placeholder={t`City`}
          value={draft.city}
          onChange={(event) => set({ city: event.target.value })}
        />
        <Input
          aria-label={t`State`}
          placeholder={t`State`}
          maxLength={2}
          value={draft.state}
          onChange={(event) => set({ state: event.target.value.toUpperCase() })}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          <Trans>Save</Trans>
        </Button>
        {location ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              setDraft(draftOf(location));
              setEditing(false);
              setMessage(null);
            }}
          >
            <Trans>Cancel</Trans>
          </Button>
        ) : null}
        {message === "unknown" ? (
          <p role="alert" className="text-[13px] text-muted-foreground">
            <Trans>No address found for this CEP. You can type it.</Trans>
          </p>
        ) : null}
        {message === "failed" ? (
          <p role="alert" className="text-[13px] text-destructive">
            <Trans>Couldn't do that. Try again.</Trans>
          </p>
        ) : null}
      </div>
    </form>
  );

  if (!location || editing) {
    return (
      <div className="flex flex-col gap-3">
        {!location ? (
          <p className="text-sm text-muted-foreground">
            <Trans>No address yet.</Trans>
          </p>
        ) : null}
        {form}
      </div>
    );
  }

  const hasPoint = location.latitude !== undefined && location.longitude !== undefined;
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <BrazilMap
        label={t`Map of Brazil`}
        highlight={stateCodeOf(location.state)}
        pins={
          hasPoint
            ? [
                {
                  id: "company",
                  latitude: location.latitude as number,
                  longitude: location.longitude as number,
                  label: t`Location`,
                },
              ]
            : []
        }
        className="h-48 w-48 shrink-0 text-foreground"
      />
      <div className="flex min-w-0 flex-col gap-3">
        <address className="flex flex-col text-sm not-italic">
          {locationLines(location).map((line) => (
            <span key={line}>{line}</span>
          ))}
        </address>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {hasMappableLocation(location) ? (
            <>
              <a
                href={mapUrl(location, "google")}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-3 hover:text-foreground"
              >
                Google Maps
              </a>
              <a
                href={mapUrl(location, "apple")}
                target="_blank"
                rel="noreferrer"
                className="text-muted-foreground underline underline-offset-3 hover:text-foreground"
              >
                Apple Maps
              </a>
              <a
                href={mapUrl(location, "waze")}
                target="_blank"
                rel="noreferrer"
                className="text-muted-foreground underline underline-offset-3 hover:text-foreground"
              >
                Waze
              </a>
            </>
          ) : null}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => {
            setDraft(draftOf(location));
            setEditing(true);
          }}
        >
          <Trans>Edit</Trans>
        </Button>
      </div>
    </div>
  );
}
