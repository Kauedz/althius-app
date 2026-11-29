import {
  CADENCE_RULES_PATH,
  type CadenceRules,
  countCadenceRules,
  DEFAULT_CADENCE_RULES_EN,
  DEFAULT_CADENCE_RULES_PT,
  findSpaceKnowledgeDef,
  parseCadenceRules,
  writeCadenceRules,
} from "@althius/contracts";
import { Button, Input, toast } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import type { FormEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSpaceQueries } from "../../lib/query";
import { useSpaceRpc } from "../../lib/space-rpc";

type MemoryDoc = { id: string; path: string; content: string; revision: number };
type Group = keyof CadenceRules;

const CADENCE_DEF = findSpaceKnowledgeDef(CADENCE_RULES_PATH);

/** The cadence rules document, and a way to save it. */
export function useCadenceRulesDocument() {
  const queries = useSpaceQueries();
  const rpc = useSpaceRpc();
  const queryClient = useQueryClient();
  const list = queries.memory.list.queryOptions({ input: { scope: "user" } });
  const listQuery = useQuery({ ...list, refetchOnMount: "always" });
  const doc = ((listQuery.data ?? []) as MemoryDoc[]).find(
    (d) => d.path === CADENCE_RULES_PATH || d.path === CADENCE_DEF?.unvaultPath,
  );
  const rules = useMemo(() => (doc ? parseCadenceRules(doc.content) : null), [doc]);
  async function save(next: CadenceRules, locale: string) {
    await rpc.memory.save({
      ...(doc ? { documentId: doc.id, expectedRevision: doc.revision } : {}),
      scope: "user",
      path: doc?.path ?? CADENCE_RULES_PATH,
      content: writeCadenceRules(next, locale),
    });
    await queryClient.invalidateQueries({ queryKey: list.queryKey });
  }
  return { rules, save, loading: listQuery.isPending };
}

function RuleGroup({
  title,
  rules,
  onChange,
}: {
  title: string;
  rules: string[];
  onChange: (next: string[]) => void;
}) {
  const { t } = useLingui();
  const [draft, setDraft] = useState("");
  function add(event: FormEvent) {
    event.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onChange([...rules, clean]);
    setDraft("");
  }
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-baseline gap-2 text-sm font-medium text-foreground">
        {title}
        <span className="text-[12px] font-normal text-muted-foreground tabular-nums">
          {rules.length}
        </span>
      </h3>
      <ul className="flex flex-col">
        {rules.map((rule, index) => (
          <li key={index} className="group/rule flex items-center gap-1 border-b border-border/50">
            <Input
              aria-label={title}
              value={rule}
              onChange={(event) =>
                onChange(rules.map((item, i) => (i === index ? event.target.value : item)))
              }
              className="h-10 flex-1 rounded-none border-0 bg-transparent px-0 text-[14px] shadow-none focus-visible:ring-0"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t`Remover regra`}
              onClick={() => onChange(rules.filter((_, i) => i !== index))}
              className="rounded-full text-muted-foreground"
            >
              <X aria-hidden="true" className="size-3.5" />
            </Button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex items-center gap-1">
        <Input
          aria-label={t`Nova regra`}
          placeholder={t`Nova regra…`}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="h-9 flex-1 rounded-full text-[13px]"
        />
        <Button
          type="submit"
          variant="outline"
          size="icon-sm"
          aria-label={t`Nova regra`}
          disabled={!draft.trim()}
          className="rounded-full"
        >
          <Plus aria-hidden="true" className="size-4" />
        </Button>
      </form>
    </section>
  );
}

/**
 * The cadence rules as two plain lists, Escrita and Fluxo, edited in place. With nothing saved yet it shows the starter
 * rules, so saving is how a workspace adopts them.
 */
export function CadenceRulesEditor() {
  const { t, i18n } = useLingui();
  const { rules, save, loading } = useCadenceRulesDocument();
  const starter = i18n.locale.toLowerCase().startsWith("pt")
    ? DEFAULT_CADENCE_RULES_PT
    : DEFAULT_CADENCE_RULES_EN;
  const saved = rules ?? starter;
  const [draft, setDraft] = useState<CadenceRules>(saved);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  // What the bots save replaces the lists, unless the person is in the middle of editing.
  const lastSaved = useRef(saved);
  useEffect(() => {
    if (!dirty && lastSaved.current !== saved) {
      lastSaved.current = saved;
      setDraft(saved);
    }
  }, [saved, dirty]);

  function change(group: Group, next: string[]) {
    setDraft((current) => ({ ...current, [group]: next }));
    setDirty(true);
  }
  async function onSave() {
    setSaving(true);
    try {
      await save(
        {
          writing: draft.writing.map((r) => r.trim()).filter(Boolean),
          flow: draft.flow.map((r) => r.trim()).filter(Boolean),
        },
        i18n.locale,
      );
      setDirty(false);
      toast.success(t`Regras salvas`);
    } catch {
      toast.error(t`Não foi possível salvar as regras`);
    } finally {
      setSaving(false);
    }
  }
  if (loading) return null;
  const unsaved = dirty || rules === null;
  return (
    <div className="flex flex-col gap-6" data-testid="memory-cadence-rules">
      <p className="text-[14px] text-muted-foreground">
        <Trans>
          Escreva do jeito que fala. Toda cadência nova e toda reescrita leem isto antes, e uma
          regra daqui vence o jeito padrão do escritor.
        </Trans>
      </p>
      <RuleGroup
        title={t`Escrita`}
        rules={draft.writing}
        onChange={(next) => change("writing", next)}
      />
      <RuleGroup title={t`Fluxo`} rules={draft.flow} onChange={(next) => change("flow", next)} />
      {unsaved ? (
        <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-border/60 bg-panel px-4 py-3">
          {dirty ? (
            <Button
              variant="ghost"
              className="h-9 rounded-full"
              onClick={() => {
                setDraft(saved);
                setDirty(false);
              }}
            >
              <Trans>Descartar</Trans>
            </Button>
          ) : null}
          <Button
            className="h-9 rounded-full"
            disabled={saving || countCadenceRules(draft) === 0}
            onClick={() => void onSave()}
            data-testid="memory-cadence-save"
          >
            <Trans>Salvar</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
