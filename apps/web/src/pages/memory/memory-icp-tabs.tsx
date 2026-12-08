import {
  emptyIcpGrifo,
  GRIFO_PERSONA_KEYS,
  type GrifoPersonaKey,
  type GrifoPersonaProfile,
  ICP_GRIFO_PATH,
  type IcpGrifo,
  parseIcpGrifo,
  writeIcpGrifo,
} from "@althius/contracts";
import { newClientId } from "@althius/core";
import { Button, Input, Textarea, toast } from "@althius/ui-web";
import { t as translate } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSpaceQueries } from "../../lib/query";
import { useSpaceRpc } from "../../lib/space-rpc";
import { findPrimaryBotId } from "../company-graph";

type MemoryDoc = { id: string; path: string; content: string; revision: number };

const UF_BY_NAME: Record<string, string> = {
  acre: "AC",
  alagoas: "AL",
  amapa: "AP",
  amazonas: "AM",
  bahia: "BA",
  ceara: "CE",
  "distrito federal": "DF",
  "espirito santo": "ES",
  goias: "GO",
  maranhao: "MA",
  "mato grosso do sul": "MS",
  "mato grosso": "MT",
  "minas gerais": "MG",
  para: "PA",
  paraiba: "PB",
  parana: "PR",
  pernambuco: "PE",
  piaui: "PI",
  "rio de janeiro": "RJ",
  "rio grande do norte": "RN",
  "rio grande do sul": "RS",
  rondonia: "RO",
  roraima: "RR",
  "santa catarina": "SC",
  "sao paulo": "SP",
  sergipe: "SE",
  tocantins: "TO",
};
const UFS = new Set(Object.values(UF_BY_NAME));

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** The state (UF) an ICP region names, if exactly one is clear: "SP", "São Paulo", "interior de SP". */
export function stateFromRegion(region: string): string | undefined {
  const tokens = region.match(/\b[A-Z]{2}\b/g)?.filter((token) => UFS.has(token)) ?? [];
  if (tokens.length === 1) return tokens[0];
  const folded = fold(region);
  const named = Object.entries(UF_BY_NAME)
    .sort((a, b) => b[0].length - a[0].length)
    .filter(([name]) => new RegExp(`\\b${name}\\b`).test(folded));
  return named.length >= 1 ? named[0]?.[1] : undefined;
}

/** The discovery URL "Buscar pelo ICP" opens: free text from the segment, the UF from the region. */
export function discoveryUrlFromIcp(grifo: IcpGrifo): string {
  const params = new URLSearchParams({ tab: "discovery" });
  const segment = grifo.organizacaoAlvo.segmentoIndustria.trim();
  const sells = grifo.organizacaoAlvo.tipoEmpresa.trim();
  const query = segment || sells;
  if (query) params.set("q", query.split(/\n/)[0]?.slice(0, 160) ?? query);
  const uf = stateFromRegion(grifo.organizacaoAlvo.regiaoAtuacao);
  if (uf) params.set("state", uf);
  return `/app/contas?${params.toString()}`;
}

export function buildIcpInterviewPrompt(): string {
  return translate`Let's build the ICP together. Ask 6 to 8 short questions, one at a time, about: industry/segment, region, number of employees, revenue, the target company's pains, the buyer's job title and their role in the purchase. After each answer, save the matching field in ${ICP_GRIFO_PATH} (the Memory ICP form) so I can watch the form fill in live. At the end, check what was saved and show me a short summary.`;
}

/** Reads and writes the ICP document; polls while open so what the bot saves shows up live. */
function useIcpDocument() {
  const queries = useSpaceQueries();
  const rpc = useSpaceRpc();
  const queryClient = useQueryClient();
  const list = queries.memory.list.queryOptions({ input: { scope: "user" } });
  const listQuery = useQuery({ ...list, refetchOnMount: "always", refetchInterval: 4000 });
  const doc = ((listQuery.data ?? []) as MemoryDoc[]).find((d) => d.path === ICP_GRIFO_PATH);
  const grifo = useMemo(() => (doc ? parseIcpGrifo(doc.content) : emptyIcpGrifo()), [doc]);
  async function save(next: IcpGrifo) {
    const content = writeIcpGrifo(next);
    if (doc) await rpc.memory.update({ documentId: doc.id, content });
    else await rpc.memory.save({ scope: "user", path: ICP_GRIFO_PATH, content });
    await queryClient.invalidateQueries({ queryKey: list.queryKey });
  }
  return { grifo, revision: doc?.revision ?? 0, save, loading: listQuery.isPending };
}

function useStartBotConversation() {
  const queries = useSpaceQueries();
  const rpc = useSpaceRpc();
  const navigate = useNavigate();
  const { t } = useLingui();
  const bots = useQuery(queries.bots.list.queryOptions()).data ?? [];
  const [busy, setBusy] = useState(false);
  async function start(text: string, stay = false) {
    const botId = findPrimaryBotId(bots);
    if (!botId) {
      toast.error(t`No bot available to chat with`);
      return null;
    }
    setBusy(true);
    try {
      await rpc.threads.send({ botId, text, clientNonce: newClientId() });
      if (!stay) navigate(`/app/${botId}`);
      return botId;
    } catch {
      toast.error(t`Could not reach Orbe`);
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { start, busy };
}

type OrgField = keyof IcpGrifo["organizacaoAlvo"];
type BuyerField = keyof IcpGrifo["perfilConsumidor"];

const orgForm = (): ReadonlyArray<readonly [OrgField, string, boolean]> => [
  ["segmentoIndustria", translate`Industry / segment`, false],
  ["regiaoAtuacao", translate`Region`, false],
  ["numeroColaboradores", translate`Number of employees`, false],
  ["receitaAnual", translate`Annual revenue`, false],
  ["tipoEmpresa", translate`Company type`, false],
  ["doresEmpresa", translate`Target company pains`, true],
  ["caracteristicasSucesso", translate`What the best customers have in common`, true],
];
const buyerForm = (): ReadonlyArray<readonly [BuyerField, string, boolean]> => [
  ["cargoFuncao", translate`Buyer job title`, false],
  ["papelProcessoCompra", translate`Role in the purchase`, false],
  ["maioresDesafios", translate`Biggest challenges`, true],
];

/** How much of the ICP form is filled, and how many of the three personas have anything in them. */
export function icpProgress(grifo: IcpGrifo) {
  const filled = [
    ...orgForm().map(([f]) => grifo.organizacaoAlvo[f]),
    ...buyerForm().map(([f]) => grifo.perfilConsumidor[f]),
  ].filter((value) => value.trim().length > 0).length;
  const personas = GRIFO_PERSONA_KEYS.filter((key) =>
    Object.values(grifo.personas[key]).some((value) => value.trim().length > 0),
  ).length;
  return {
    icp: { filled, total: orgForm().length + buyerForm().length },
    personas: { filled: personas, total: GRIFO_PERSONA_KEYS.length },
  };
}

/** Aba ICP: a form the bot fills live in the conversation, and the person can edit directly. */
export function IcpTab() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const { grifo, revision, save, loading } = useIcpDocument();
  const bot = useStartBotConversation();
  const [draft, setDraft] = useState<IcpGrifo>(grifo);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const lastRevision = useRef(revision);
  // What the bot saves replaces the form, unless the person is in the middle of editing.
  useEffect(() => {
    if (revision !== lastRevision.current || !dirty) {
      lastRevision.current = revision;
      if (!dirty) setDraft(grifo);
    }
  }, [grifo, revision, dirty]);

  function setOrg(field: OrgField, value: string) {
    setDraft((d) => ({ ...d, organizacaoAlvo: { ...d.organizacaoAlvo, [field]: value } }));
    setDirty(true);
  }
  function setBuyer(field: BuyerField, value: string) {
    setDraft((d) => ({ ...d, perfilConsumidor: { ...d.perfilConsumidor, [field]: value } }));
    setDirty(true);
  }
  async function onSave() {
    setSaving(true);
    try {
      await save(draft);
      setDirty(false);
      toast.success(t`ICP saved`);
    } catch {
      toast.error(t`Could not save the ICP`);
    } finally {
      setSaving(false);
    }
  }
  const filled = [
    ...orgForm().map(([f]) => draft.organizacaoAlvo[f]),
    ...buyerForm().map(([f]) => draft.perfilConsumidor[f]),
  ].filter((v) => v.trim().length > 0).length;
  const total = orgForm().length + buyerForm().length;

  return (
    <div className="flex flex-col gap-4" data-testid="memory-icp-tab">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-baseline gap-2 text-base font-medium text-foreground">
          <Trans>Ideal customer profile (ICP)</Trans>
          <span className="text-[13px] font-normal text-muted-foreground tabular-nums">
            {filled}/{total}
          </span>
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            className="h-9 rounded-full"
            disabled={bot.busy}
            onClick={() => void bot.start(buildIcpInterviewPrompt())}
          >
            <MessageCircle aria-hidden="true" className="size-4" />
            <Trans>Montar com o Orbe</Trans>
          </Button>
          <Button
            className="h-9 rounded-full"
            data-testid="memory-icp-search"
            onClick={() => navigate(discoveryUrlFromIcp(draft))}
          >
            <Search aria-hidden="true" className="size-4" />
            <Trans>Buscar pelo ICP</Trans>
          </Button>
        </div>
      </div>
      {loading ? null : (
        <div className="grid gap-4 @xl:grid-cols-2">
          <section className="ui-card flex min-w-0 flex-col gap-3 p-4">
            <h3 className="text-sm font-medium text-foreground">
              <Trans>Empresa-alvo</Trans>
            </h3>
            {orgForm().map(([field, label, long]) => (
              <IcpField
                key={field}
                label={label}
                long={long}
                value={draft.organizacaoAlvo[field]}
                onChange={(value) => setOrg(field, value)}
              />
            ))}
          </section>
          <section className="ui-card flex min-w-0 flex-col gap-3 p-4">
            <h3 className="text-sm font-medium text-foreground">
              <Trans>Comprador</Trans>
            </h3>
            {buyerForm().map(([field, label, long]) => (
              <IcpField
                key={field}
                label={label}
                long={long}
                value={draft.perfilConsumidor[field]}
                onChange={(value) => setBuyer(field, value)}
              />
            ))}
          </section>
        </div>
      )}
      {dirty ? (
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(grifo);
              setDirty(false);
            }}
          >
            <Trans>Descartar</Trans>
          </Button>
          <Button size="sm" disabled={saving} onClick={() => void onSave()}>
            <Trans>Salvar ICP</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function IcpField({
  label,
  value,
  long,
  onChange,
}: {
  label: string;
  value: string;
  long: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5 text-[13px] text-muted-foreground">
      <label htmlFor={id}>{label}</label>
      {long ? (
        <Textarea
          id={id}
          rows={3}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Input id={id} value={value} onChange={(event) => onChange(event.target.value)} />
      )}
    </div>
  );
}

const personaTitles = (): Record<GrifoPersonaKey, string> => ({
  champion: translate`Champion`,
  decision_maker: translate`Decision maker`,
  influencer: translate`Influencer`,
});
const personaForm = (): ReadonlyArray<readonly [keyof GrifoPersonaProfile, string, boolean]> => [
  ["cargoFuncao", translate`Job title / function`, false],
  ["papelProcessoCompra", translate`Role in the purchase`, false],
  ["maioresDesafios", translate`Biggest challenges`, true],
  ["objecoes", translate`Objections`, true],
];

/** Aba Personas: Champion, Decisor e Influenciador; the committee search reads these. */
export function PersonasTab() {
  const { t } = useLingui();
  const { grifo, save, loading } = useIcpDocument();
  const [editing, setEditing] = useState<GrifoPersonaKey | null>(null);
  const [draft, setDraft] = useState<GrifoPersonaProfile | null>(null);
  const [saving, setSaving] = useState(false);
  async function onSave() {
    if (!editing || !draft) return;
    setSaving(true);
    try {
      await save({ ...grifo, personas: { ...grifo.personas, [editing]: draft } });
      setEditing(null);
      toast.success(t`Persona saved`);
    } catch {
      toast.error(t`Could not save the persona`);
    } finally {
      setSaving(false);
    }
  }
  if (loading) return null;
  return (
    <div className="flex flex-col gap-3" data-testid="memory-personas-tab">
      <p className="text-xs text-muted-foreground">
        <Trans>
          Each account's committee is built from these personas. Anyone who doesn't fit joins as
          Others.
        </Trans>
      </p>
      <div className="grid gap-4 @3xl:grid-cols-3">
        {GRIFO_PERSONA_KEYS.map((key) => {
          const persona = grifo.personas[key];
          const isEditing = editing === key && draft;
          return (
            <section key={key} className="ui-card flex min-w-0 flex-col gap-2 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-foreground">{personaTitles()[key]}</h3>
                {isEditing ? null : (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditing(key);
                      setDraft(persona);
                    }}
                  >
                    <Trans>Editar</Trans>
                  </Button>
                )}
              </div>
              {personaForm().map(([field, label, long]) =>
                isEditing ? (
                  <IcpField
                    key={field}
                    label={label}
                    long={long}
                    value={draft[field]}
                    onChange={(value) => setDraft((d) => (d ? { ...d, [field]: value } : d))}
                  />
                ) : (
                  <div key={field} className="text-[12.5px]">
                    <p className="text-muted-foreground">{label}</p>
                    <p className="whitespace-pre-wrap text-foreground">
                      {persona[field].trim() || <span className="text-muted-foreground">—</span>}
                    </p>
                  </div>
                ),
              )}
              {isEditing ? (
                <div className="flex justify-end gap-2 pt-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                    <Trans>Cancelar</Trans>
                  </Button>
                  <Button size="sm" disabled={saving} onClick={() => void onSave()}>
                    <Trans>Salvar</Trans>
                  </Button>
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}
