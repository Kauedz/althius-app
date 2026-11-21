import { BrandPulse, Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { rpc } from "../lib/rpc";
import { errorText } from "../lib/user-error";

export function AcceptInvitePage({ invitationId }: { invitationId: string }) {
  const { t } = useLingui();
  const [status, setStatus] = useState<"idle" | "working" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      setStatus("working");
      try {
        const result = await rpc.spaces.members.acceptInvitation({ invitationId });
        if (cancelled) return;
        setStatus("done");
        window.location.assign(`/?spaceId=${encodeURIComponent(result.spaceId)}`);
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setError(errorText(err, t`Could not accept invitation`));
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [invitationId, t]);

  return (
    <div className="mx-auto flex min-h-[40vh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      {status === "working" || status === "idle" ? (
        <>
          <BrandPulse size="md" label={t`Accepting invitation…`} />
          <p className="text-[14px] text-muted-foreground">
            <Trans>Accepting invitation…</Trans>
          </p>
        </>
      ) : null}
      {status === "error" ? (
        <>
          <p role="alert" className="text-[14px] text-destructive">
            {error}
          </p>
          <Button
            variant="secondary"
            onClick={() =>
              window.location.assign(
                `/sign-in?next=${encodeURIComponent(`/invite/${invitationId}`)}`,
              )
            }
          >
            <Trans>Sign in</Trans>
          </Button>
        </>
      ) : null}
      {status === "done" ? (
        <p className="text-[14px] text-muted-foreground">
          <Trans>Invitation accepted. Opening your space…</Trans>
        </p>
      ) : null}
    </div>
  );
}
