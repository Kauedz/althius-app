import type { AddCandidateResult } from "@althius/contracts";
import { normalizeCnpj } from "@althius/contracts";
import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, useState } from "react";

/**
 * A company found straight by its CNPJ: the registry's record comes in with every fact the filters use, and the
 * company opens. A CNPJ already in Discovery, already an account or excluded says so instead.
 */
export function CnpjLookup({
  onAdd,
}: {
  onAdd: (cnpj: string) => Promise<AddCandidateResult["result"]>;
}) {
  const { t } = useLingui();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const valid = normalizeCnpj(text) !== null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cnpj = normalizeCnpj(text);
    if (!cnpj || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await onAdd(cnpj);
      setText("");
      if (result === "in_accounts") setMessage(t`This company is already in Accounts.`);
      else if (result === "excluded") setMessage(t`This company is excluded.`);
    } catch (error) {
      const reason = (error as { message?: string }).message;
      setMessage(
        reason === "No company found for this CNPJ."
          ? t`No company found for this CNPJ.`
          : t`Couldn't do that. Try again.`,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-1.5">
      <div className="flex gap-1.5">
        <Input
          aria-label={t`Find by CNPJ`}
          placeholder={t`Find by CNPJ`}
          inputMode="numeric"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setMessage(null);
          }}
        />
        <Button
          type="submit"
          size="lg"
          variant="outline"
          className="shrink-0"
          disabled={!valid || busy}
        >
          <Trans>Find</Trans>
        </Button>
      </div>
      {message ? (
        <p role="status" className="text-[13px] text-muted-foreground">
          {message}
        </p>
      ) : null}
    </form>
  );
}
