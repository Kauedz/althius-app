// W3a: tela da loja de conectores.
// Copiado do OpenBot: packages/ui/src/features/connectors/connector-catalog.tsx (CONNECTOR_LISTINGS) e
// ConnectorDetailPanel.tsx (connectorSummary) -> apps/web/src/pages/connectors/connector-store-panel.tsx
// (catálogo com WhatsApp, LinkedIn e e-mail; o painel de cada um abre no lugar da lista).
import type { ConnectorProvider, ConnectorProviderState } from "@althius/contracts";
import { Badge, Button, Spinner } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Mail } from "lucide-react";
import { useState } from "react";
import { SettingsGroup } from "../../components/SettingsRows";
import { ConnectorMark } from "../../components/scribble/connector-mark";
import { useSpaceQueries } from "../../lib/query";
import { EmailConnectorPanel } from "./email-connector-panel";
import { LinkedInConnectorPanel } from "./linkedin-connector-panel";
import { WhatsAppConnectorPanel } from "./whatsapp-connector-panel";

export type ConnectorStatus = "connected" | "attention" | "idle" | "unavailable";

/** Copiado do OpenBot: whatsappIntegrationState (connected / attention / idle), mais "indisponível" do servidor. */
export function connectorStatus(state: ConnectorProviderState): ConnectorStatus {
  const links = state.links.filter((link) => link.status !== "pending");
  if (links.some((link) => link.status === "attention" || link.status === "disconnected"))
    return "attention";
  if (links.length > 0) return "connected";
  if (state.provider !== "email" && !state.bridgeAvailable && !state.fallbackAvailable)
    return "unavailable";
  return "idle";
}

export function ProviderMark({
  provider,
  size = 36,
}: {
  provider: ConnectorProvider;
  size?: number;
}) {
  if (provider === "email") {
    return (
      <span
        aria-hidden="true"
        className="grid shrink-0 place-items-center rounded-lg border border-border/60 bg-muted text-muted-foreground"
        style={{ width: size, height: size }}
      >
        <Mail className="size-1/2" />
      </span>
    );
  }
  return (
    <ConnectorMark
      name={provider === "whatsapp" ? "WhatsApp" : "LinkedIn"}
      slug={provider}
      size={size}
    />
  );
}

export function StatusBadge({ status }: { status: ConnectorStatus }) {
  const { t } = useLingui();
  if (status === "connected") return <Badge variant="success">{t`Connected`}</Badge>;
  if (status === "attention") return <Badge variant="warning">{t`Needs attention`}</Badge>;
  if (status === "unavailable") return <Badge variant="neutral">{t`Unavailable`}</Badge>;
  return <Badge variant="neutral">{t`Not connected`}</Badge>;
}

function useListing() {
  const { t } = useLingui();
  return {
    whatsapp: {
      title: "WhatsApp",
      tagline: t`Talk to your agents from your phone, on one or more numbers`,
    },
    linkedin: { title: "LinkedIn", tagline: t`Send invitations and messages from your profile` },
    email: { title: t`E-mail`, tagline: t`Read and send from your mailbox` },
  } satisfies Record<ConnectorProvider, { title: string; tagline: string }>;
}

function summary(
  state: ConnectorProviderState,
  t: ReturnType<typeof useLingui>["t"],
  tagline: string,
): string {
  const count = state.links.filter((link) => link.status !== "pending").length;
  if (count === 0) return tagline;
  if (state.provider === "whatsapp")
    return count === 1 ? t`1 number linked` : t`${count} numbers linked`;
  if (state.provider === "email") return count === 1 ? t`1 mailbox` : t`${count} mailboxes`;
  return count === 1 ? t`1 profile` : t`${count} profiles`;
}

/** Configurações → Conectores: a loja com cada aplicativo e, ao escolher um, o painel dele. */
export function ConnectorStorePanel() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const options = queries.connectorStore.overview.queryOptions();
  const query = useQuery({ ...options, refetchOnMount: "always" });
  const listing = useListing();
  const [open, setOpen] = useState<ConnectorProvider | null>(null);
  const refresh = async () => {
    await query.refetch();
  };

  if (query.isPending) {
    return (
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    );
  }
  if (query.isError || !query.data) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 text-[14px]">
        <p>
          <Trans>Couldn't load the connectors.</Trans>
        </p>
        <Button size="sm" variant="outline" onClick={() => void refresh()}>
          <Trans>Try again</Trans>
        </Button>
      </div>
    );
  }

  const state = open ? query.data.providers.find((entry) => entry.provider === open) : undefined;
  if (open && state) {
    return (
      <div className="flex flex-col gap-6" data-testid={`connector-detail-${open}`}>
        <Button
          variant="ghost"
          size="sm"
          className="-ms-2 w-fit"
          onClick={() => setOpen(null)}
          data-testid="connector-back"
        >
          <ChevronLeft className="rtl:rotate-180" aria-hidden="true" />
          <Trans>All connectors</Trans>
        </Button>
        <div className="flex items-center gap-3">
          <ProviderMark provider={open} size={40} />
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-medium leading-5">{listing[open].title}</h3>
            <p className="text-[13px] leading-5 text-muted-foreground">{listing[open].tagline}</p>
          </div>
          <StatusBadge status={connectorStatus(state)} />
        </div>
        {open === "whatsapp" ? <WhatsAppConnectorPanel state={state} onChanged={refresh} /> : null}
        {open === "linkedin" ? <LinkedInConnectorPanel state={state} onChanged={refresh} /> : null}
        {open === "email" ? <EmailConnectorPanel state={state} onChanged={refresh} /> : null}
      </div>
    );
  }

  return (
    <SettingsGroup data-testid="connector-store">
      {query.data.providers.map((entry) => {
        const item = listing[entry.provider];
        return (
          <button
            key={entry.provider}
            type="button"
            data-testid={`connector-card-${entry.provider}`}
            onClick={() => setOpen(entry.provider)}
            className="flex w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <ProviderMark provider={entry.provider} />
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-medium leading-5">{item.title}</span>
              <span className="block truncate text-[13px] leading-5 text-muted-foreground">
                {summary(entry, t, item.tagline)}
              </span>
            </span>
            <StatusBadge status={connectorStatus(entry)} />
            <ChevronRight
              className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"
              aria-hidden="true"
            />
          </button>
        );
      })}
    </SettingsGroup>
  );
}
