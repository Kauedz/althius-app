import { Trans } from "@lingui/react/macro";
import type { MatrixLoginState, SequenceChannel } from "@rakazo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@rakazo/ui-web";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";
import { useChannelLabels } from "./sequence-labels";

/** What the dialog asks of the server: start a login, wait for its next step, give it up. */
export interface BridgeApi {
  start(channel: SequenceChannel): Promise<MatrixLoginState>;
  wait(channel: SequenceChannel, loginId: string, stepId: string): Promise<MatrixLoginState>;
  cancel(channel: SequenceChannel, loginId: string): Promise<void>;
}

type Qr = Extract<MatrixLoginState, { status: "qr" }>;

/**
 * Connects the person's own account through the bridge. The login starts only after they accept that the connection
 * is unofficial and the network may block the account; then a code is shown to scan, refreshed as it changes, until
 * the bridge says the login is done.
 */
export function BridgeConnectDialog({
  channel,
  open,
  onOpenChange,
  api,
  onConnected,
}: {
  channel: SequenceChannel;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: BridgeApi;
  onConnected: () => void;
}) {
  const labels = useChannelLabels();
  const [qr, setQr] = useState<Qr | null>(null);
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState(false);
  // The login to give up when the dialog closes before it finished.
  const unfinished = useRef<string | null>(null);
  // What the wait loop calls, read when it is needed, so a new function from the parent never restarts the loop.
  const latest = useRef({ api, onConnected, onOpenChange });
  useEffect(() => {
    latest.current = { api, onConnected, onOpenChange };
  });

  useEffect(() => {
    if (!qr) return;
    let live = true;
    let step = qr;
    unfinished.current = qr.loginId;
    (async () => {
      while (live) {
        const next = await latest.current.api.wait(channel, step.loginId, step.stepId);
        if (!live) return;
        if (next.status === "connected") {
          unfinished.current = null;
          latest.current.onConnected();
          latest.current.onOpenChange(false);
          return;
        }
        if (next.status === "qr") {
          step = next;
          setQr(next);
        }
      }
    })().catch(() => {
      if (live) setFailed(true);
    });
    return () => {
      live = false;
    };
    // Only the login itself restarts the wait; a refreshed code keeps the same loop going.
  }, [qr?.loginId, channel]);

  function close(next: boolean) {
    if (!next) {
      if (unfinished.current) void api.cancel(channel, unfinished.current).catch(() => undefined);
      unfinished.current = null;
      setQr(null);
      setFailed(false);
    }
    onOpenChange(next);
  }

  async function start() {
    if (starting) return;
    setStarting(true);
    setFailed(false);
    try {
      const first = await api.start(channel);
      if (first.status === "qr") setQr(first);
      else if (first.status === "connected") {
        onConnected();
        onOpenChange(false);
      }
    } catch {
      setFailed(true);
    } finally {
      setStarting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels[channel]}</DialogTitle>
        </DialogHeader>
        {qr ? (
          <div className="flex flex-col items-center gap-3">
            <div className="rounded-lg bg-white p-3">
              <QRCodeSVG value={qr.qr} size={208} role="img" aria-label={labels[channel]} />
            </div>
            <p className="text-sm text-muted-foreground">
              <Trans>Scan with your phone</Trans>
            </p>
          </div>
        ) : (
          <p className="text-sm">
            <Trans>
              This connection is unofficial. The network may limit or block accounts that send
              automatic messages or many at once. You use it at your own risk, and Althius is not
              responsible for blocks.
            </Trans>
          </p>
        )}
        {failed ? (
          <p role="alert" className="text-[13px] text-destructive">
            <Trans>Couldn't do it. Try again.</Trans>
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)}>
            <Trans>Cancel</Trans>
          </Button>
          {qr ? null : (
            <Button disabled={starting} onClick={() => void start()}>
              <Trans>I understand, connect</Trans>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
