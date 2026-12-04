// W3a: painel do LinkedIn na loja de conectores.
// Copiado do OpenBot: packages/ui/src/features/connectors/ConnectorDetailPanel.tsx (lista de contas + desconectar)
// -> apps/web/src/pages/connectors/linkedin-connector-panel.tsx. O login reaproveita o BridgeConnectDialog do
// Althius (senha, cookies, verificação) sobre as rotas connectorStore.link*.
import type {
  ConnectorLink,
  ConnectorLinkState,
  ConnectorProviderState,
  MatrixLoginState,
} from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useMemo, useRef, useState } from "react";
import { SettingsGroup } from "../../components/SettingsRows";
import { useSpaceRpc } from "../../lib/space-rpc";
import type { BridgeApi } from "../sequences/bridge-connect-dialog";
import { BridgeConnectDialog } from "../sequences/bridge-connect-dialog";
import { DisconnectDialog, useConnectorAction } from "./connector-parts";
import { ProviderMark } from "./connector-store-panel";

function profileName(link: ConnectorLink): string {
  return link.displayName || link.address || "LinkedIn";
}

/** The store's link states, in the shape the bridge dialog already knows. */
export function asLoginState(state: ConnectorLinkState): MatrixLoginState {
  if (state.status === "qr" || state.status === "input") return state;
  if (state.status === "linked") return { status: "connected" };
  if (state.status === "waiting") return { status: "waiting" };
  if (state.status === "failed") throw new Error(state.error);
  throw new Error("Unexpected step");
}

export function LinkedInConnectorPanel({
  state,
  onChanged,
}: {
  state: ConnectorProviderState;
  onChanged: () => Promise<void>;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const { busy, run } = useConnectorAction(onChanged);
  const [linking, setLinking] = useState(false);
  const [disconnecting, setDisconnecting] = useState<ConnectorLink | null>(null);
  const linkId = useRef<string | null>(null);
  const links = state.links.filter((link) => link.status !== "pending");

  const api = useMemo<BridgeApi>(
    () => ({
      async start(_channel, flow) {
        const next = await rpc.connectorStore.linkStart({
          provider: "linkedin",
          acceptedRisk: true,
          method: flow === "cookies" ? "cookies" : "password",
        });
        linkId.current = next.linkId;
        return asLoginState(next);
      },
      async submit(_channel, loginId, stepId, values) {
        if (!linkId.current) throw new Error("No link");
        return asLoginState(
          await rpc.connectorStore.linkSubmit({ linkId: linkId.current, loginId, stepId, values }),
        );
      },
      async wait(_channel, loginId, stepId) {
        if (!linkId.current) throw new Error("No link");
        return asLoginState(
          await rpc.connectorStore.linkWait({ linkId: linkId.current, loginId, stepId }),
        );
      },
      async cancel(_channel, loginId) {
        if (!linkId.current) return;
        await rpc.connectorStore.linkCancel({ linkId: linkId.current, loginId });
        linkId.current = null;
      },
    }),
    [rpc],
  );

  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup
        data-testid="linkedin-profiles"
        title={
          <span className="flex items-center justify-between gap-3">
            <Trans>Profiles</Trans>
            {state.bridgeAvailable ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setLinking(true)}
                data-testid="linkedin-connect"
              >
                <Trans>Connect a profile</Trans>
              </Button>
            ) : null}
          </span>
        }
      >
        {links.map((link) => (
          <div key={link.id} className="flex items-center gap-3 px-4 py-3">
            <ProviderMark provider="linkedin" size={32} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium leading-5">{profileName(link)}</p>
              {link.status === "attention" || link.status === "disconnected" ? (
                <p className="text-[13px] leading-5 text-muted-foreground">
                  <Trans>LinkedIn ended this session. Connect the profile again.</Trans>
                </p>
              ) : null}
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              disabled={busy}
              aria-label={t`Disconnect ${profileName(link)}`}
              onClick={() => setDisconnecting(link)}
            >
              <Trans>Disconnect</Trans>
            </Button>
          </div>
        ))}
        {links.length === 0 ? (
          <p className="px-4 py-3 text-[13px] text-muted-foreground">
            {state.bridgeAvailable
              ? t`No profile yet. Connect yours so your agents can send invitations and messages.`
              : t`This server can't connect LinkedIn yet. Ask an administrator to set it up.`}
          </p>
        ) : null}
      </SettingsGroup>

      <BridgeConnectDialog
        channel="linkedin"
        open={linking}
        onOpenChange={setLinking}
        api={api}
        onConnected={() => void onChanged()}
      />
      <DisconnectDialog
        name={disconnecting ? profileName(disconnecting) : null}
        effect={t`Your agents stop sending invitations and messages from this profile.`}
        onConfirm={() => {
          const link = disconnecting;
          setDisconnecting(null);
          if (link) void run(() => rpc.connectorStore.disconnect({ linkId: link.id }));
        }}
        onClose={() => setDisconnecting(null)}
      />
    </div>
  );
}
