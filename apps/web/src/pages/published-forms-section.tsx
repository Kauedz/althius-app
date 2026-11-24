import type { PublishedForm, PublishedFormSubmission } from "@althius/contracts";
import { DEFAULT_PUBLISHED_FORM_FIELDS } from "@althius/contracts";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Skeleton,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Copy, ExternalLink, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { rpc } from "../lib/rpc";

export function FormsSection() {
  const { t } = useLingui();
  const [forms, setForms] = useState<PublishedForm[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<PublishedForm | null>(null);
  const [subs, setSubs] = useState<PublishedFormSubmission[]>([]);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setForms(await rpc.publishedForms.list({}));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (!title.trim()) return;
    setCreating(true);
    try {
      const form = await rpc.publishedForms.create({
        title: title.trim(),
        fields: DEFAULT_PUBLISHED_FORM_FIELDS,
      });
      setForms((prev) => [form, ...prev]);
      setTitle("");
      setOpen(false);
    } finally {
      setCreating(false);
    }
  };

  const copy = async (form: PublishedForm) => {
    await navigator.clipboard?.writeText(form.url).catch(() => undefined);
    setCopied(form.id);
    setTimeout(() => setCopied((c) => (c === form.id ? null : c)), 1500);
  };

  const openSubs = async (form: PublishedForm) => {
    setSelected(form);
    setSubs(await rpc.publishedForms.submissions({ formId: form.id }));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-medium text-foreground">
            <Trans>Formulários de captura</Trans>
          </h2>
          <p className="text-xs text-muted-foreground">
            <Trans>Publique um formulário e crie contas/contatos automaticamente.</Trans>
          </p>
        </div>
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus className="mr-1.5 size-3.5" />
          <Trans>Novo formulário</Trans>
        </Button>
      </div>

      {loading ? (
        <Skeleton className="h-24 w-full rounded-lg" />
      ) : forms.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          <Trans>Nenhum formulário criado.</Trans>
        </Card>
      ) : (
        <div className="grid gap-3">
          {forms.map((form) => (
            <Card key={form.id} className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-medium">{form.title}</p>
                  <Badge variant={form.status === "live" ? "secondary" : "outline"}>
                    {form.status === "live" ? t`Ativo` : t`Inativo`}
                  </Badge>
                </div>
                <p className="truncate font-mono text-xs text-muted-foreground">{form.url}</p>
                <p className="truncate text-[11px] text-muted-foreground">{form.embedCode}</p>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => void copy(form)}>
                  <Copy className="mr-1.5 size-3.5" />
                  {copied === form.id ? <Trans>Copiado</Trans> : <Trans>Copiar link</Trans>}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard?.writeText(form.embedCode).catch(() => undefined);
                    setCopied(`embed:${form.id}`);
                    setTimeout(() => setCopied((c) => (c === `embed:${form.id}` ? null : c)), 1500);
                  }}
                >
                  {copied === `embed:${form.id}` ? (
                    <Trans>Copiado</Trans>
                  ) : (
                    <Trans>Copiar embed</Trans>
                  )}
                </Button>
                <Button variant="outline" size="sm" onClick={() => void openSubs(form)}>
                  <Trans>Submissões</Trans>
                </Button>
                <a
                  href={form.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted"
                >
                  <ExternalLink className="size-3.5" />
                  <Trans>Abrir</Trans>
                </a>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <Trans>Novo formulário</Trans>
            </DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t`Nome do formulário`}
            />
            <p className="text-xs text-muted-foreground">
              <Trans>
                Campos padrão: nome, e-mail, empresa, telefone, cargo e mensagem. O consentimento
                LGPD é obrigatório.
              </Trans>
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>
                <Trans>Cancelar</Trans>
              </Button>
              <Button onClick={() => void create()} disabled={creating || !title.trim()}>
                <Trans>Criar</Trans>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(selected)} onOpenChange={(v) => !v && setSelected(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{selected?.title}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-auto">
            {subs.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                <Trans>Nenhuma submissão ainda.</Trans>
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="p-2">Data</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">Conta</th>
                    <th className="p-2">Contato</th>
                  </tr>
                </thead>
                <tbody>
                  {subs.map((s) => (
                    <tr key={s.id} className="border-t">
                      <td className="p-2">{new Date(s.createdAt).toLocaleString("pt-BR")}</td>
                      <td className="p-2">{s.status}</td>
                      <td className="p-2">
                        {s.accountId ? (
                          <a className="text-primary underline" href={`/app/contas/${s.accountId}`}>
                            {s.accountName ?? s.accountId}
                          </a>
                        ) : (
                          (s.accountName ?? "-")
                        )}
                      </td>
                      <td className="p-2">{s.contactName ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
