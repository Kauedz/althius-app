// Draws the pictures the Orbe shows during the owner's onboarding: real screens, fake data. Run through
// generate.mjs, which saves each one into public/onboarding. Nothing here ships in the app.
import "../../src/styles.css";
import type { Account, Contact, Sequence } from "@althius/contracts";
import { SIGNAL_TYPES } from "@althius/core/signal-catalog";
import { BotAvatar } from "@althius/ui-web";
import { I18nProvider } from "@lingui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { DescobertaDashboard } from "../../src/features/descoberta/descoberta-dashboard";
import { activateUiLocale, i18n } from "../../src/lib/i18n";
import { AccountsBoard } from "../../src/pages/accounts/accounts-board";
import { AccountsTable } from "../../src/pages/accounts/accounts-table";
import { ContactsTable } from "../../src/pages/accounts/contacts-table";
import { SenderAccounts } from "../../src/pages/sequences/sender-accounts";
import { SequenceTimeline } from "../../src/pages/sequences/sequence-timeline";
import { SignalCard } from "../../src/pages/signals/signal-card";

const params = new URLSearchParams(location.search);
// The pictures are always light, so they read the same in any theme the chat is in.
document.documentElement.dataset.theme = "light";
document.documentElement.style.colorScheme = "light";
const shot = params.get("shot") ?? "accounts";
const locale = params.get("locale") === "en" ? "en" : "pt-BR";

const iso = (days: number) => new Date(Date.UTC(2026, 10, 20) + days * 86_400_000).toISOString();

const COMPANIES: [string, string, string, Account["stage"], number, string][] = [
  ["Rota Norte Logística", "rotanorte.example", "Logística", "hot", 82, "Abertura de nova filial"],
  ["Metalúrgica Aurora", "aurora-metal.example", "Indústria", "fit", 64, "Vaga de compras aberta"],
  [
    "Grupo Vale Verde",
    "valeverde.example",
    "Agronegócio",
    "reaching_out",
    71,
    "Troca de diretoria",
  ],
  ["Casa dos Parafusos", "parafusos.example", "Varejo", "replied", 58, "Expansão comercial"],
  [
    "Tecnoplast Embalagens",
    "tecnoplast.example",
    "Indústria",
    "meeting",
    77,
    "Nova linha de produtos",
  ],
  [
    "Distribuidora Litoral",
    "litoral.example",
    "Distribuição",
    "no_show",
    49,
    "Contratação de vendas",
  ],
  ["Construtora Horizonte", "horizonte.example", "Construção", "in_crm", 66, "Licitação publicada"],
  ["Clínica Vida Plena", "vidaplena.example", "Saúde", "discovery", 41, "Sem sinal recente"],
];

const accounts: Account[] = COMPANIES.map(
  ([name, domain, segment, stage, score, signal], index) => ({
    id: `acc-${index + 1}`,
    spaceId: "space-1",
    name,
    domain,
    segment,
    fit: index === 7 ? null : "fit",
    stage,
    wonAt: null,
    hotSignals: index % 3,
    signalScore: score,
    lastSignal: { phrase: signal, firedAt: iso(-index - 1), source: "web" },
    lastContactAt: index % 2 === 0 ? iso(-index) : null,
    contactCount: 2 + (index % 3),
    committee: [
      { name: "Ana Souza", photo: null },
      { name: "Carlos Lima", photo: null },
    ],
    createdByBotId: null,
    createdByUserId: null,
    assignedUserId: null,
    assignedUserName: "Você",
    archivedAt: null,
    createdAt: iso(-30),
    updatedAt: iso(-1),
  }),
) as Account[];

const person = (id: string, name: string, role: string, extra: Partial<Contact>): Contact =>
  ({
    id,
    accountId: "acc-1",
    accountName: "Rota Norte Logística",
    name,
    role,
    email: null,
    phone: null,
    linkedinUrl: null,
    committeeRole: null,
    committeeStatus: null,
    createdAt: iso(-10),
    ...extra,
  }) as Contact;

const contacts: Contact[] = [
  person("c1", "Marcos Almeida", "Sócio-administrador", {
    email: "marcos@rotanorte.example",
    phone: "+55 11 98888-1010",
    linkedinUrl: "https://linkedin.com/in/marcos-almeida",
    whatsappStatus: "valid",
    committeeRole: "decision_maker",
  }),
  person("c2", "Helena Duarte", "Diretor comercial", {
    email: "helena@rotanorte.example",
    linkedinUrl: "https://linkedin.com/in/helena-duarte",
    committeeRole: "influencer",
  }),
  person("c3", "Carla Vieira", "Gerente de compras", {
    phone: "+55 11 97777-2020",
    whatsappStatus: "valid",
    linkedinUrl: "https://linkedin.com/in/carla-vieira",
    committeeRole: "champion",
  }),
  person("c4", "Rafael Moura", "Analista de operações", { email: "rafael@rotanorte.example" }),
];

const sequence = {
  id: "seq-1",
  accountId: "acc-1",
  accountName: "Rota Norte Logística",
  accountDomain: "rotanorte.example",
  name: "Primeiro contato · Rota Norte",
  status: "proposed",
  pauseReason: null,
  endedBy: null,
  approvedAt: null,
  nextStep: null,
  createdByName: "Orbe",
  ownerName: "Você",
  createdAt: iso(0),
  schedule: {
    timezone: "America/Sao_Paulo",
    sendDays: [1, 2, 3, 4, 5],
    windowStart: "09:00",
    windowEnd: "17:00",
    dailyLimit: 20,
    intervalMinutes: 30,
    sendOnHolidays: false,
  },
  steps: [
    {
      id: "s1",
      order: 1,
      channel: "email",
      linkedinKind: "message",
      contactId: "c1",
      delayDays: 0,
      title: "Apresentação",
      subject: "Uma ideia para a expansão da Rota Norte",
      body: "Olá Marcos, vi a abertura da nova filial e pensei em como podemos ajudar a organizar as compras do período.",
      status: "pending",
      sentAt: null,
    },
    {
      id: "s2",
      order: 2,
      channel: "linkedin",
      linkedinKind: "connection_note",
      contactId: "c2",
      delayDays: 2,
      title: "Convite no LinkedIn",
      subject: null,
      body: "Helena, trabalhamos com empresas de logística em expansão. Posso te conectar?",
      status: "pending",
      sentAt: null,
    },
    {
      id: "s3",
      order: 3,
      channel: "whatsapp",
      linkedinKind: "message",
      contactId: "c3",
      delayDays: 4,
      title: "Mensagem curta",
      subject: null,
      body: "Oi Carla, tudo bem? Enviei um e-mail ao Marcos sobre a nova filial. Faz sentido conversarmos?",
      status: "pending",
      sentAt: null,
    },
  ],
} as unknown as Sequence;

const noop = async () => undefined;
const noopSync = () => undefined;

function Card({ children, width = 1040 }: { children: React.ReactNode; width?: number }) {
  return <div style={{ width }}>{children}</div>;
}

function Shot() {
  switch (shot) {
    case "discovery":
      return (
        <Card width={1040}>
          <DescobertaDashboard
            total={25508866}
            activeFilterCount={3}
            catalog={undefined}
            ufBuckets={["SP", "MG", "RJ", "PR", "RS", "SC", "BA", "GO", "PE", "CE"].map(
              (state, index) => ({ state, count: 7600000 - index * 650000 }),
            )}
            loadingUfs={false}
            onOpenList={noopSync}
            onPickState={noopSync}
          />
        </Card>
      );
    case "accounts":
      return (
        <Card>
          <AccountsTable accounts={accounts} members={[]} onMove={noop} onWin={noop} />
        </Card>
      );
    case "enrich":
      return (
        <Card width={880}>
          <ContactsTable contacts={contacts} showCompany={false} />
        </Card>
      );
    case "senders":
      return (
        <Card width={560}>
          <SenderAccounts
            accounts={[
              { channel: "email", status: "connected", connectedAt: iso(-3) },
              { channel: "linkedin", status: "connected", connectedAt: iso(-3) },
              { channel: "whatsapp", status: "pending", connectedAt: null },
            ]}
            onConnect={noop}
            onDisconnect={noop}
          />
        </Card>
      );
    case "sequence":
      return (
        <Card width={760}>
          <SequenceTimeline
            sequence={sequence}
            contacts={contacts}
            senderName="Você"
            onAction={noop}
          />
        </Card>
      );
    case "learn":
      return (
        <Card width={980}>
          <ul
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: 12,
              margin: 0,
              padding: 0,
              listStyle: "none",
            }}
          >
            {SIGNAL_TYPES.slice(0, 3).map((type) => (
              <SignalCard key={type.id} type={type} active={1} onOpen={noopSync} />
            ))}
          </ul>
        </Card>
      );
    case "crm":
      return (
        <Card width={1068}>
          <AccountsBoard accounts={accounts} onMove={noopSync} onWin={noopSync} />
        </Card>
      );
    case "bots":
      return (
        <Card width={720}>
          <div style={{ display: "flex", gap: 28, alignItems: "flex-end" }}>
            {[
              ["Orbe", "#8B5CF6", "althius"],
              ["Pesquisa", "#10B981", "organic"],
              ["Prospecção", "#F59E0B", "organic"],
              ["Conteúdo", "#EF4444", "organic"],
            ].map(([name, color, set]) => (
              <div
                key={name}
                style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}
              >
                <BotAvatar
                  color={color as string}
                  avatarSet={set as "althius" | "organic"}
                  size={84}
                  identity={name as string}
                />
                <span style={{ fontSize: 15 }}>{name}</span>
              </div>
            ))}
          </div>
        </Card>
      );
    default:
      return <Card>{shot}</Card>;
  }
}

const client = new QueryClient();
void activateUiLocale(locale).then(() => {
  createRoot(document.getElementById("root") as HTMLElement).render(
    <I18nProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <div id="stage">
            <Shot />
          </div>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nProvider>,
  );
});
