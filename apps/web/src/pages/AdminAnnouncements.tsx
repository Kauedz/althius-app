import type { AnnouncementDto } from "@althius/contracts";
import {
  Badge,
  Button,
  buttonVariants,
  Card,
  Input,
  Label,
  Switch,
  Textarea,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { PageLoading } from "../components/PageLoading";
import { useSpaceQueries } from "../lib/query";
import { rpc } from "../lib/rpc";
import { WindowChrome } from "./WindowChrome";

export function AdminAnnouncementsPage() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const me = useQuery(queries.me.queryOptions());
  const list = useQuery({
    queryKey: ["announcements-admin"],
    queryFn: () => rpc.announcements.admin.list(),
    enabled: Boolean(me.data?.isAdmin),
  });

  const [id, setId] = useState("");
  const [label, setLabel] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [published, setPublished] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (me.isPending) return <PageLoading />;
  if (!me.data?.isAdmin) return <Navigate to="/app" replace />;

  const loadForEdit = (item: AnnouncementDto) => {
    setId(item.id);
    setLabel(item.label);
    setTitle(item.title);
    setBody(item.body);
    setCtaLabel(item.ctaLabel ?? "");
    setCtaUrl(item.ctaUrl ?? "");
    setStartsAt(item.startsAt ?? "");
    setEndsAt(item.endsAt ?? "");
    setPublished(item.published);
    setError(null);
  };

  const resetForm = () => {
    setId("");
    setLabel("");
    setTitle("");
    setBody("");
    setCtaLabel("");
    setCtaUrl("");
    setStartsAt("");
    setEndsAt("");
    setPublished(false);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await rpc.announcements.admin.upsert({
        id: id.trim(),
        label: label.trim(),
        title: title.trim(),
        body: body.trim(),
        ctaLabel: ctaLabel.trim() || null,
        ctaUrl: ctaUrl.trim() || null,
        published,
        startsAt: startsAt.trim() ? new Date(startsAt.trim()).toISOString() : null,
        endsAt: endsAt.trim() ? new Date(endsAt.trim()).toISOString() : null,
      });
      await queryClient.invalidateQueries({ queryKey: ["announcements-admin"] });
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : t`Could not save announcement.`);
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (targetId: string) => {
    await rpc.announcements.admin.remove({ id: targetId });
    await queryClient.invalidateQueries({ queryKey: ["announcements-admin"] });
  };

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden bg-background text-foreground">
      <WindowChrome />
      <header className="flex items-center gap-3 border-b border-border px-4 py-3">
        <Link
          to="/app"
          className={buttonVariants({ variant: "ghost", size: "icon" })}
          aria-label={t`Back`}
        >
          <ChevronLeft />
        </Link>
        <h1 className="flex-1 font-medium">
          <Trans>Announcements</Trans>
        </h1>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-4xl gap-6 px-4 py-6 lg:grid-cols-2">
          <Card className="p-4">
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="ann-id">
                  <Trans>ID</Trans>
                </Label>
                <Input
                  id="ann-id"
                  maxLength={40}
                  required
                  value={id}
                  onChange={(e) => setId(e.target.value)}
                  placeholder="release-2026-11"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="ann-label">
                    <Trans>Label</Trans>
                  </Label>
                  <Input
                    id="ann-label"
                    maxLength={16}
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="New"
                  />
                </div>
                <div className="flex items-center gap-2 pt-6">
                  <Switch id="ann-published" checked={published} onCheckedChange={setPublished} />
                  <Label htmlFor="ann-published">
                    <Trans>Published</Trans>
                  </Label>
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ann-title">
                  <Trans>Title</Trans>
                </Label>
                <Input
                  id="ann-title"
                  maxLength={60}
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ann-body">
                  <Trans>Body</Trans>
                </Label>
                <Textarea
                  id="ann-body"
                  maxLength={240}
                  required
                  rows={3}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="ann-cta-label">
                    <Trans>Button label</Trans>
                  </Label>
                  <Input
                    id="ann-cta-label"
                    maxLength={24}
                    value={ctaLabel}
                    onChange={(e) => setCtaLabel(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ann-cta-url">
                    <Trans>HTTPS link</Trans>
                  </Label>
                  <Input
                    id="ann-cta-url"
                    type="url"
                    value={ctaUrl}
                    onChange={(e) => setCtaUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="ann-start">
                    <Trans>Starts at</Trans>
                  </Label>
                  <Input
                    id="ann-start"
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    placeholder="ISO UTC"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ann-end">
                    <Trans>Ends at</Trans>
                  </Label>
                  <Input
                    id="ann-end"
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                    placeholder="ISO UTC"
                  />
                </div>
              </div>
              {error ? <p className="text-xs text-destructive">{error}</p> : null}
              <div className="flex items-center gap-2 pt-1">
                <Button type="submit" disabled={saving}>
                  <Trans>Save</Trans>
                </Button>
                <Button type="button" variant="ghost" onClick={resetForm}>
                  <Trans>Clear</Trans>
                </Button>
              </div>
            </form>
          </Card>

          <div className="space-y-3">
            {(list.data ?? []).map((item) => (
              <Card key={item.id} className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      {item.label ? <Badge variant="secondary">{item.label}</Badge> : null}
                      <Badge variant={item.published ? "default" : "outline"}>
                        {item.published ? <Trans>Published</Trans> : <Trans>Draft</Trans>}
                      </Badge>
                    </div>
                    <h2 className="mt-1 text-sm font-medium text-foreground">{item.title}</h2>
                    <p className="text-xs text-muted-foreground">{item.body}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => loadForEdit(item)}
                    >
                      <Trans>Edit</Trans>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t`Delete`}
                      onClick={() => void handleRemove(item.id)}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
