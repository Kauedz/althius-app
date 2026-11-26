import type { MemoryDocument, SpaceKnowledgeDocDef } from "@althius/contracts";
import {
  canEditSpaceMemoryPath,
  decodeKnowledgeProposal,
  findKnowledgeProposalDef,
  getSpaceKnowledgeSeed,
  isKnowledgeProposalPath,
  isVaultPath,
  SPACE_KNOWLEDGE_DOCUMENTS,
} from "@althius/contracts";
import { writeSaved } from "@althius/core/query";
import { Badge, Button, Skeleton, Textarea } from "@althius/ui-web";
import { Tooltip, TooltipContent, TooltipTrigger } from "@althius/ui-web/components/ui/tooltip";
import { Trans, useLingui } from "@lingui/react/macro";
import { ORPCError } from "@orpc/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronUp, Download, RotateCcw, Vault } from "lucide-react";
import { useState } from "react";
import { SettingsSectionHeading } from "../components/SettingsSectionHeading";
import { downloadArtifactBytes } from "../lib/artifact-open";
import { useSpaceQueries } from "../lib/query";
import { useSpaceRpc } from "../lib/space-rpc";

const NO_DOCS: MemoryDocument[] = [];
const fieldClass = "mt-2.5 w-full font-mono text-[13px] leading-relaxed";

export function SpaceKnowledgeSection({
  viewerRole,
}: {
  viewerRole?: "owner" | "admin" | "member" | "viewer";
} = {}) {
  const { t, i18n } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const list = queries.memory.list.queryOptions({ input: { scope: "user" } });
  const listQuery = useQuery({ ...list, refetchOnMount: "always" });
  const docs = listQuery.data ?? NO_DOCS;
  const loading = listQuery.isPending;

  const cachedMembers = queries.spaces?.members?.list?.queryKey
    ? queryClient.getQueryData<{
        yourRole?: "owner" | "admin" | "member" | "viewer";
      }>(queries.spaces.members.list.queryKey())
    : undefined;
  const effectiveRole: "owner" | "admin" | "member" | "viewer" =
    viewerRole ?? cachedMembers?.yourRole ?? "owner";
  const readOnlyError = t`Only space owners and admins can edit this document`;

  const [expandedId, setExpandedId] = useState<string | null>(null);

  function setDocs(update: (current: MemoryDocument[]) => MemoryDocument[]) {
    return writeSaved(queryClient, list.queryKey, (current) => update(current ?? []));
  }

  const configuredKnowledgeDocs = SPACE_KNOWLEDGE_DOCUMENTS.flatMap((def) => {
    const found = docs.find((doc) => doc.path === def.vaultPath || doc.path === def.unvaultPath);
    return found ? [found] : [];
  });

  function exportKnowledgeBase() {
    if (configuredKnowledgeDocs.length === 0) return;
    const markdown = configuredKnowledgeDocs
      .map((doc) => `<!-- ${doc.path} -->\n${doc.content.trim()}`)
      .join("\n\n---\n\n");
    downloadArtifactBytes(
      "space-knowledge.md",
      "text/markdown",
      new TextEncoder().encode(`${markdown}\n`),
    );
  }

  return (
    <section
      className="rounded-xl border border-border px-4 py-4"
      data-testid="space-knowledge-base"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <SettingsSectionHeading className="mb-0">
            <Trans>Space knowledge base</Trans>
          </SettingsSectionHeading>
          <p className="mt-1 text-[13px] text-muted-foreground">
            <Trans>
              Core business and revenue strategy documents. Items in the vault are always included
              in bot context.
            </Trans>
          </p>
        </div>
        {configuredKnowledgeDocs.length > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            type="button"
            data-testid="export-space-knowledge"
            aria-label={t`Export knowledge base`}
            onClick={exportKnowledgeBase}
            className="shrink-0 gap-1.5 text-[13px] text-muted-foreground"
          >
            <Download className="size-3.5" />
            <Trans>Export</Trans>
          </Button>
        ) : null}
      </div>

      {!loading ? (
        <PendingKnowledgeProposals
          docs={docs}
          onChange={setDocs}
          rpc={rpc}
          t={t}
          locale={i18n.locale}
          viewerRole={effectiveRole}
        />
      ) : null}

      {loading ? (
        <div className="mt-4 space-y-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : null}

      {!loading ? (
        <div className="mt-4 divide-y divide-border rounded-lg border border-border">
          {SPACE_KNOWLEDGE_DOCUMENTS.map((def) => {
            const existingDoc = docs.find(
              (doc) => doc.path === def.vaultPath || doc.path === def.unvaultPath,
            );
            const isExpanded = expandedId === def.id;
            const canEdit = canEditSpaceMemoryPath(def.vaultPath, effectiveRole);

            return (
              <KnowledgeCard
                key={def.id}
                def={def}
                doc={existingDoc}
                canEdit={canEdit}
                readOnlyError={readOnlyError}
                isExpanded={isExpanded}
                locale={i18n.locale}
                onToggleExpand={() => setExpandedId(isExpanded ? null : def.id)}
                onSaved={(savedDoc) => {
                  setDocs((current) => {
                    const withoutPrevious = current.filter(
                      (d) =>
                        d.id !== savedDoc.id &&
                        d.path !== def.vaultPath &&
                        d.path !== def.unvaultPath,
                    );
                    return [...withoutPrevious, savedDoc];
                  });
                }}
                onDeleted={(deletedId) => {
                  setDocs((current) => current.filter((d) => d.id !== deletedId));
                }}
                rpc={rpc}
                t={t}
              />
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

function KnowledgeCard({
  def,
  doc,
  canEdit,
  readOnlyError,
  isExpanded,
  locale,
  onToggleExpand,
  onSaved,
  onDeleted,
  rpc,
  t,
}: {
  def: SpaceKnowledgeDocDef;
  doc: MemoryDocument | undefined;
  canEdit: boolean;
  readOnlyError: string;
  isExpanded: boolean;
  locale: string;
  onToggleExpand: () => void;
  onSaved: (doc: MemoryDocument) => void;
  onDeleted: (documentId: string) => void;
  rpc: ReturnType<typeof useSpaceRpc>;
  t: (parts: TemplateStringsArray) => string;
}) {
  const seedTemplate = getSpaceKnowledgeSeed(def, locale);
  const initialContent = doc?.content ?? seedTemplate;

  const [draft, setDraft] = useState(initialContent);
  const [inVault, setInVault] = useState(doc ? isVaultPath(doc.path) : true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Sync draft when document changes externally or on load
  const isDocPresent = Boolean(doc);
  const currentPath = doc?.path ?? (inVault ? def.vaultPath : def.unvaultPath);

  function resetDraft() {
    setDraft(doc?.content ?? seedTemplate);
    setInVault(doc ? isVaultPath(doc.path) : true);
    setError(null);
    setConfirmingDelete(false);
  }

  async function handleToggleVault() {
    if (busy || !canEdit) return;
    if (doc) {
      setBusy(true);
      setError(null);
      try {
        const nextInVault = !isVaultPath(doc.path);
        const updated = await rpc.memory.setVault({
          documentId: doc.id,
          vault: nextInVault,
        });
        setInVault(nextInVault);
        onSaved(updated);
      } catch (err) {
        if (err instanceof ORPCError && err.code === "FORBIDDEN") {
          setError(readOnlyError);
        } else {
          setError(t`Could not move`);
        }
      } finally {
        setBusy(false);
      }
    } else {
      setInVault(!inVault);
    }
  }

  async function handleSave() {
    if (busy || !canEdit) return;
    setBusy(true);
    setError(null);
    try {
      const targetPath = inVault ? def.vaultPath : def.unvaultPath;
      const saved = await rpc.memory.save({
        documentId: doc?.id,
        scope: "user",
        path: targetPath,
        content: draft,
        expectedRevision: doc?.revision,
      });
      setDraft(saved.content);
      setInVault(isVaultPath(saved.path));
      onSaved(saved);
      onToggleExpand();
    } catch (err) {
      if (err instanceof ORPCError && err.code === "FORBIDDEN") {
        setError(readOnlyError);
      } else {
        setError(t`Could not save`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!doc || busy || !canEdit) return;
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await rpc.memory.remove({ documentId: doc.id });
      onDeleted(doc.id);
      setDraft(seedTemplate);
      setInVault(true);
      setConfirmingDelete(false);
      onToggleExpand();
    } catch (err) {
      if (err instanceof ORPCError && err.code === "FORBIDDEN") {
        setError(readOnlyError);
      } else {
        setError(t`Could not remove`);
      }
    } finally {
      setBusy(false);
    }
  }

  const isPt = locale.toLowerCase().startsWith("pt");
  const title = isPt ? def.defaultTitlePt : def.defaultTitle;
  const description = isPt ? def.defaultDescriptionPt : def.defaultDescription;

  return (
    <div className="p-3 sm:p-4" data-testid={`knowledge-card-${def.id}`}>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onToggleExpand}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-start hover:opacity-80"
          aria-expanded={isExpanded}
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[14px] font-medium text-foreground">{title}</span>
              {isDocPresent ? (
                <Badge
                  variant={isVaultPath(doc!.path) ? "secondary" : "outline"}
                  className="gap-1 text-[11px] font-normal"
                >
                  {isVaultPath(doc!.path) ? (
                    <>
                      <Vault className="size-3" />
                      <Trans>In vault</Trans>
                    </>
                  ) : (
                    <Trans>Saved</Trans>
                  )}
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="border-dashed text-[11px] font-normal text-muted-foreground"
                >
                  <Trans>Not configured</Trans>
                </Badge>
              )}
              {!canEdit ? (
                <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
                  <Trans>Read-only</Trans>
                </Badge>
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">{description}</p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {canEdit ? (
            <Tooltip>
              <TooltipTrigger
                render={<Button variant="ghost" size="icon-sm" />}
                aria-label={inVault ? t`In vault` : t`Add to vault`}
                aria-pressed={inVault}
                disabled={busy}
                onClick={handleToggleVault}
              >
                <Vault
                  className={`size-4 ${inVault ? "text-foreground" : "text-muted-foreground"}`}
                />
              </TooltipTrigger>
              <TooltipContent>
                {inVault ? (
                  <Trans>In vault (always in bot memory)</Trans>
                ) : (
                  <Trans>Add to vault</Trans>
                )}
              </TooltipContent>
            </Tooltip>
          ) : null}

          <Button
            variant="ghost"
            size="sm"
            onClick={onToggleExpand}
            className="text-[13px] text-muted-foreground"
          >
            {isExpanded ? (
              <ChevronUp className="size-4" />
            ) : !canEdit ? (
              <Trans>View</Trans>
            ) : isDocPresent ? (
              <Trans>Edit</Trans>
            ) : (
              <Trans>Create</Trans>
            )}
          </Button>
        </div>
      </div>

      {isExpanded ? (
        <div className="mt-3 border-t border-border/60 pt-3">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-mono">{currentPath}</span>
            <span>
              {isDocPresent ? (
                <Trans>Revision {doc!.revision}</Trans>
              ) : (
                <Trans>Seed template</Trans>
              )}
            </span>
          </div>

          {error ? <div className="mt-2 text-[13px] text-destructive">{error}</div> : null}

          <Textarea
            aria-label={title}
            disabled={busy}
            readOnly={!canEdit}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={Math.min(18, Math.max(8, draft.split("\n").length + 1))}
            className={fieldClass}
            dir="auto"
          />

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {canEdit ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  disabled={busy || (isDocPresent && draft === doc?.content)}
                  onClick={handleSave}
                >
                  {isDocPresent ? <Trans>Save</Trans> : <Trans>Create document</Trans>}
                </Button>

                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    resetDraft();
                    onToggleExpand();
                  }}
                  className="text-muted-foreground"
                >
                  <Trans>Cancel</Trans>
                </Button>

                {!isDocPresent || draft !== seedTemplate ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    disabled={busy}
                    onClick={() => setDraft(seedTemplate)}
                    className="gap-1.5 text-xs text-muted-foreground"
                  >
                    <RotateCcw className="size-3" />
                    <Trans>Reset to template</Trans>
                  </Button>
                ) : null}

                {isDocPresent ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    disabled={busy}
                    onClick={handleDelete}
                    className={`ml-auto text-[13px] ${
                      confirmingDelete ? "bg-destructive/10 text-destructive" : "text-destructive"
                    }`}
                  >
                    {confirmingDelete ? <Trans>Confirm delete</Trans> : <Trans>Delete</Trans>}
                  </Button>
                ) : null}
              </>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                onClick={onToggleExpand}
                className="text-muted-foreground"
              >
                <Trans>Close</Trans>
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PendingKnowledgeProposals({
  docs,
  onChange,
  rpc,
  t,
  locale,
  viewerRole,
}: {
  docs: MemoryDocument[];
  onChange: (update: (current: MemoryDocument[]) => MemoryDocument[]) => void;
  rpc: ReturnType<typeof useSpaceRpc>;
  t: (parts: TemplateStringsArray) => string;
  locale: string;
  viewerRole: "owner" | "admin" | "member" | "viewer";
}) {
  const proposals = docs.filter(
    (doc) => isKnowledgeProposalPath(doc.path) && canEditSpaceMemoryPath(doc.path, viewerRole),
  );
  if (proposals.length === 0) return null;

  return (
    <div className="mt-4 space-y-2" data-testid="knowledge-proposals">
      <p className="text-[13px] font-medium text-foreground">
        <Trans>Pending suggestions</Trans>
      </p>
      <p className="text-[12.5px] text-muted-foreground">
        <Trans>
          The bot proposed these updates. Approve to write them into the vault, or dismiss.
        </Trans>
      </p>
      {proposals.map((doc) => (
        <PendingProposalCard
          key={doc.id}
          doc={doc}
          locale={locale}
          onChange={onChange}
          rpc={rpc}
          t={t}
        />
      ))}
    </div>
  );
}

function PendingProposalCard({
  doc,
  locale,
  onChange,
  rpc,
  t,
}: {
  doc: MemoryDocument;
  locale: string;
  onChange: (update: (current: MemoryDocument[]) => MemoryDocument[]) => void;
  rpc: ReturnType<typeof useSpaceRpc>;
  t: (parts: TemplateStringsArray) => string;
}) {
  const def = findKnowledgeProposalDef(doc.path);
  const decoded = decodeKnowledgeProposal(doc.content);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const isPt = locale.toLowerCase().startsWith("pt");
  const title = def ? (isPt ? def.defaultTitlePt : def.defaultTitle) : doc.path;

  async function approve() {
    if (!def || busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await rpc.memory.save({
        scope: "user",
        path: def.vaultPath,
        content: decoded.content,
      });
      await rpc.memory.remove({ documentId: doc.id });
      onChange((current) => {
        const withoutProposal = current.filter((item) => item.id !== doc.id);
        const withoutTarget = withoutProposal.filter(
          (item) => item.path !== def.vaultPath && item.path !== def.unvaultPath,
        );
        return [...withoutTarget, saved];
      });
    } catch {
      setError(t`Could not apply suggestion`);
    } finally {
      setBusy(false);
    }
  }

  async function dismiss() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await rpc.memory.remove({ documentId: doc.id });
      onChange((current) => current.filter((item) => item.id !== doc.id));
    } catch {
      setError(t`Could not dismiss`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="rounded-lg border border-border bg-muted/30 px-3 py-3"
      data-testid={`knowledge-proposal-${def?.id ?? "unknown"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[14px] font-medium text-foreground">{title}</p>
          {decoded.reason ? (
            <p className="mt-1 text-[12.5px] text-muted-foreground">{decoded.reason}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || !def}
            onClick={() => void approve()}
          >
            <Trans>Approve</Trans>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void dismiss()}
            className="text-muted-foreground"
          >
            <Trans>Dismiss</Trans>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <Trans>Hide</Trans> : <Trans>Preview</Trans>}
          </Button>
        </div>
      </div>
      {error ? <p className="mt-2 text-[13px] text-destructive">{error}</p> : null}
      {open ? (
        <pre className="mt-3 max-h-64 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap">
          {decoded.content}
        </pre>
      ) : null}
    </div>
  );
}
