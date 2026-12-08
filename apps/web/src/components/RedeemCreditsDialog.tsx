// W3b. Copiado do OpenBot: packages/ui/src/features/credits/RedeemCreditsDialog.tsx -> este arquivo. Mesmo fluxo
// (campo que formata o código em grupos, envia só quando o código está completo, erro abaixo do campo, créditos
// contando para cima ao acertar); Solid virou React, a estrela e o confete viraram o SuccessPop do Althius e o alvo
// é sempre o workspace atual.
import {
  CREDIT_CODE_INPUT_LENGTH,
  CREDIT_CODE_LENGTH,
  formatCreditCode,
  isCreditCode,
  normalizeCreditCode,
} from "@althius/contracts";
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { useCountUp } from "../lib/count-up";
import { redeemRefusal } from "../lib/credit-codes";
import { SuccessPop } from "./ai/primitives";

const CODE_PLACEHOLDER = formatCreditCode("X".repeat(CREDIT_CODE_LENGTH));

function Won({ credits }: { credits: number }) {
  const { i18n } = useLingui();
  const counted = useCountUp(credits);
  const count = new Intl.NumberFormat(i18n.locale, { signDisplay: "always" });
  return (
    <p className="text-[28px] leading-none font-medium tabular-nums text-foreground">
      <span className="sr-only">{count.format(credits)}</span>
      <span aria-hidden="true">{count.format(counted)}</span>
    </p>
  );
}

export function RedeemCreditsDialog({
  open,
  onClose,
  onRedeem,
}: {
  open: boolean;
  onClose: () => void;
  /** Redeems the code for the workspace and answers with the credits it added. */
  onRedeem: (code: string) => Promise<number>;
}) {
  const { t } = useLingui();
  const errorId = useId();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [won, setWon] = useState<number | null>(null);
  const ready = isCreditCode(code);

  const messageFor = (cause: unknown) => {
    switch (redeemRefusal(cause)) {
      case "invalid":
      case "disabled":
        return t`This code is not valid. Check it and try again.`;
      case "redeemed_before":
        return t`This workspace already redeemed this code.`;
      case "expired":
        return t`This code expired.`;
      case "used_up":
        return t`This code was already used.`;
      case "rate_limited":
        return t`Too many tries. Try again in one hour.`;
      default:
        return t`Could not redeem the code.`;
    }
  };

  const close = () => {
    if (pending) return;
    setCode("");
    setError(null);
    setWon(null);
    onClose();
  };

  const submit = async () => {
    if (!ready || pending || won !== null) return;
    setPending(true);
    setError(null);
    try {
      setWon(await onRedeem(code));
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="sm:max-w-sm" data-testid="redeem-credits">
        <DialogHeader>
          <DialogTitle>
            <Trans>Redeem a code</Trans>
          </DialogTitle>
        </DialogHeader>
        {won === null ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Input
                aria-label={t`Credit code`}
                aria-describedby={error ? errorId : undefined}
                aria-invalid={error !== null}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                autoFocus
                maxLength={CREDIT_CODE_INPUT_LENGTH}
                placeholder={CODE_PLACEHOLDER}
                className="font-mono tracking-wider"
                value={formatCreditCode(code)}
                disabled={pending}
                onChange={(event) => {
                  setCode(normalizeCreditCode(event.target.value).slice(0, CREDIT_CODE_LENGTH));
                  setError(null);
                }}
              />
              {error ? (
                <p id={errorId} role="alert" className="text-[13px] text-destructive">
                  {error}
                </p>
              ) : null}
            </div>
            <Button type="submit" disabled={!ready || pending}>
              <Trans>Redeem</Trans>
            </Button>
          </form>
        ) : (
          <div className="flex flex-col items-start gap-3">
            <Won credits={won} />
            <SuccessPop label={t`Credits added to the workspace`} />
            <Button className="w-full" onClick={close}>
              <Trans>Done</Trans>
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
