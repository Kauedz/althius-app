import type {
  ContentPost,
  CreateContentPostInput,
  MarketingChannel,
  MarketingPostFormat,
  MarketingPostPlatform,
  UpdateContentPostInput,
} from "@althius/contracts";
import { MARKETING_POST_FORMATS } from "@althius/contracts";
import {
  Button,
  cn,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Textarea,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { ExternalLink, MessageSquare, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { isoToLocalDateTimeInput, localDateTimeInputToIso } from "../../lib/calendar/date-grid";
import { channelDisplayName } from "./channel-label";
import { PostStatusBadge } from "./post-status-badge";

const PLATFORM_LIMITS: Record<MarketingPostPlatform, { chars: number; hashtags: number }> = {
  instagram: { chars: 2200, hashtags: 30 },
  linkedin: { chars: 3000, hashtags: 5 },
};

function parseHashtags(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((tag) => (tag.startsWith("#") ? tag : `#${tag}`))
    .slice(0, 30);
}

export function PostComposerSheet({
  open,
  post,
  defaultDateKey,
  channels,
  busy,
  onOpenChange,
  onCreate,
  onUpdate,
  onApprove,
  onReject,
  onDuplicate,
  onVerify,
  onAskBot,
}: {
  open: boolean;
  post: ContentPost | null;
  defaultDateKey: string | null;
  channels: readonly MarketingChannel[];
  busy: boolean;
  onOpenChange(open: boolean): void;
  onCreate(input: CreateContentPostInput): Promise<ContentPost>;
  onUpdate(input: UpdateContentPostInput): Promise<ContentPost>;
  onApprove(id: string): Promise<ContentPost>;
  onReject(id: string, reason?: string): Promise<ContentPost>;
  onDuplicate(id: string): Promise<ContentPost>;
  onVerify(id: string): Promise<ContentPost>;
  onAskBot(prompt: string): void;
}) {
  const { t } = useLingui();
  const [platform, setPlatform] = useState<MarketingPostPlatform>("instagram");
  const [format, setFormat] = useState<MarketingPostFormat>("post");
  const [channelId, setChannelId] = useState<string>("");
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [hashtagsRaw, setHashtagsRaw] = useState("");
  const [scheduledLocal, setScheduledLocal] = useState("");
  const [assetUrls, setAssetUrls] = useState<string[]>([]);
  const [newAssetUrl, setNewAssetUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    if (post) {
      setPlatform(post.platform);
      setFormat(post.format);
      setChannelId(post.channelId ?? "");
      setTitle(post.title ?? "");
      setCaption(post.caption);
      setHashtagsRaw(post.hashtags.join(" "));
      setScheduledLocal(isoToLocalDateTimeInput(post.scheduledAt));
      setAssetUrls(
        post.assets.flatMap((asset) =>
          asset.url ? [asset.url] : asset.artifactId ? [`artifact://${asset.artifactId}`] : [],
        ),
      );
      setNewAssetUrl("");
      return;
    }
    setPlatform("instagram");
    setFormat("post");
    setChannelId(channels.find((c) => c.platform === "instagram")?.id ?? "");
    setTitle("");
    setCaption("");
    setHashtagsRaw("");
    setScheduledLocal(defaultDateKey ? `${defaultDateKey}T09:00` : "");
    setAssetUrls([]);
    setNewAssetUrl("");
  }, [post, defaultDateKey, channels, open]);

  const readOnly =
    post?.status === "published" ||
    post?.status === "publishing" ||
    post?.status === "uncertain" ||
    post?.status === "missed";

  const hashtags = parseHashtags(hashtagsRaw);
  const limits = PLATFORM_LIMITS[platform];
  const platformChannels = channels.filter((c) => c.platform === platform);
  const effectiveChannelId =
    channelId && platformChannels.some((c) => c.id === channelId)
      ? channelId
      : (platformChannels[0]?.id ?? "");
  // Base UI Select.Value only resolves labels when Root gets `items`; without them the
  // trigger shows the raw item value (the channel cuid).
  const channelItems = platformChannels.map((channel) => ({
    value: channel.id,
    label: channelDisplayName(channel, (platformLabel) => t`${platformLabel} (no name)`),
  }));
  const platformItems = [
    { value: "instagram", label: "Instagram" },
    { value: "linkedin", label: "LinkedIn" },
  ];

  function buildAssetsPayload() {
    return assetUrls.map((entry, index) => {
      if (entry.startsWith("artifact://")) {
        return {
          artifactId: entry.slice("artifact://".length),
          mimeType: "image/png",
          order: index,
        };
      }
      return {
        url: entry,
        mimeType: entry.toLowerCase().endsWith(".mp4") ? "video/mp4" : "image/jpeg",
        order: index,
      };
    });
  }

  async function saveChanges(andApprove = false) {
    setError(null);
    const trimmedCaption = caption.trim();
    if (!trimmedCaption) {
      setError(t`Caption is required.`);
      return;
    }
    const scheduledAt = localDateTimeInputToIso(scheduledLocal);
    const assets = buildAssetsPayload();
    try {
      let saved: ContentPost;
      if (post) {
        saved = await onUpdate({
          id: post.id,
          channelId: effectiveChannelId || null,
          platform,
          format,
          title: title.trim() || null,
          caption: trimmedCaption,
          hashtags,
          scheduledAt,
          assets,
        });
      } else {
        saved = await onCreate({
          channelId: effectiveChannelId || null,
          platform,
          format,
          title: title.trim() || null,
          caption: trimmedCaption,
          hashtags,
          status: "draft",
          scheduledAt,
          assets,
        });
      }
      if (andApprove) {
        await onApprove(saved.id);
      }
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t`Could not save post.`);
    }
  }

  function addAssetUrl() {
    const trimmed = newAssetUrl.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith("https://") && !trimmed.startsWith("artifact://")) {
      setError(t`Media URLs must start with https:// or artifact://.`);
      return;
    }
    setError(null);
    setAssetUrls((prev) => [...prev.slice(0, 9), trimmed]);
    setNewAssetUrl("");
  }

  const formatLabels: Record<MarketingPostFormat, string> = {
    post: t`Post`,
    carousel: t`Carousel`,
    story: t`Story`,
    article: t`Article`,
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-x-hidden overflow-y-auto sm:max-w-lg"
      >
        <SheetHeader className="border-b border-border pb-4">
          <div className="flex items-center justify-between gap-2 pe-6">
            <SheetTitle>{post ? post.title || t`Post details` : t`New post`}</SheetTitle>
            {post ? <PostStatusBadge status={post.status} /> : null}
          </div>
          <SheetDescription>
            {readOnly
              ? t`Published or finalized posts stay read-only; duplicate to reuse.`
              : t`Only approved posts with a date are eligible for scheduled publishing.`}
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-w-0 flex-1 flex-col gap-4 px-4 py-4">
          {post?.lastError ? (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {post.lastError}
            </div>
          ) : null}

          {post?.externalUrl ? (
            <a
              href={post.externalUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-primary underline underline-offset-2"
            >
              <ExternalLink aria-hidden="true" className="size-3.5" />
              <span>{t`View published post`}</span>
            </a>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="post-platform">{t`Platform`}</Label>
              <Select
                value={platform}
                items={platformItems}
                disabled={readOnly}
                onValueChange={(val) => {
                  const next = val as MarketingPostPlatform;
                  setPlatform(next);
                  setChannelId(channels.find((c) => c.platform === next)?.id ?? "");
                }}
              >
                <SelectTrigger id="post-platform" className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="instagram">Instagram</SelectItem>
                  <SelectItem value="linkedin">LinkedIn</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="post-format">{t`Format`}</Label>
              <Select
                value={format}
                items={MARKETING_POST_FORMATS.map((fmt) => ({
                  value: fmt,
                  label: formatLabels[fmt],
                }))}
                disabled={readOnly}
                onValueChange={(val) => setFormat(val as MarketingPostFormat)}
              >
                <SelectTrigger id="post-format" className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MARKETING_POST_FORMATS.map((fmt) => (
                    <SelectItem key={fmt} value={fmt}>
                      {formatLabels[fmt]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="post-channel">{t`Channel`}</Label>
              <Select
                value={effectiveChannelId}
                items={channelItems}
                disabled={readOnly || platformChannels.length === 0}
                onValueChange={(val) => setChannelId(val ?? "")}
              >
                <SelectTrigger id="post-channel" className="w-full min-w-0">
                  <SelectValue placeholder={t`No channel connected`} />
                </SelectTrigger>
                <SelectContent>
                  {channelItems.map((channel) => (
                    <SelectItem key={channel.value} value={channel.value}>
                      {channel.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="post-scheduled">{t`Scheduled time`}</Label>
              <Input
                id="post-scheduled"
                type="datetime-local"
                className="w-full min-w-0"
                disabled={readOnly}
                value={scheduledLocal}
                onChange={(event) => setScheduledLocal(event.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="post-title">{t`Title (optional)`}</Label>
            <Input
              id="post-title"
              className="w-full min-w-0"
              disabled={readOnly}
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t`Short reference for the calendar`}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="post-caption">{t`Caption`}</Label>
              <span
                className={cn(
                  "shrink-0 text-xs tabular-nums",
                  caption.length > limits.chars ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {caption.length}/{limits.chars}
              </span>
            </div>
            <Textarea
              id="post-caption"
              className="min-w-0"
              rows={6}
              disabled={readOnly}
              value={caption}
              onChange={(event) => setCaption(event.target.value)}
              placeholder={t`Write the post copy...`}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="post-hashtags">{t`Hashtags`}</Label>
              <span
                className={cn(
                  "shrink-0 text-xs tabular-nums",
                  hashtags.length > limits.hashtags ? "text-warning" : "text-muted-foreground",
                )}
              >
                {hashtags.length}/{limits.hashtags}
              </span>
            </div>
            <Input
              id="post-hashtags"
              className="w-full min-w-0"
              disabled={readOnly}
              value={hashtagsRaw}
              onChange={(event) => setHashtagsRaw(event.target.value)}
              placeholder="#b2b #vendas"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="post-asset-url">{t`Media`}</Label>
            {!readOnly ? (
              <div className="flex gap-2">
                <Input
                  id="post-asset-url"
                  className="min-w-0 flex-1"
                  value={newAssetUrl}
                  onChange={(event) => setNewAssetUrl(event.target.value)}
                  placeholder="https://..."
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="shrink-0"
                  aria-label={t`Add media`}
                  onClick={addAssetUrl}
                >
                  <Plus aria-hidden="true" className="size-4" />
                </Button>
              </div>
            ) : null}
            {assetUrls.length > 0 ? (
              <ul className="flex min-w-0 flex-col gap-1.5">
                {assetUrls.map((url, idx) => (
                  <li
                    key={`${url}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs"
                  >
                    <span className="min-w-0 truncate font-mono">{url}</span>
                    {!readOnly ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-5 px-1"
                        onClick={() =>
                          setAssetUrls((prev) => prev.filter((_, itemIndex) => itemIndex !== idx))
                        }
                      >
                        <Trash2 aria-hidden="true" className="size-3" />
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {error ? <p className="text-xs text-destructive">{error}</p> : null}
        </div>

        <Separator />

        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const context = post
                ? t`Refine this ${platform} post ("${post.title || post.caption.slice(0, 40)}").`
                : t`Draft an editorial ${platform} ${format} post for our brand voice.`;
              onAskBot(context);
              onOpenChange(false);
            }}
          >
            <MessageSquare aria-hidden="true" className="size-3.5" />
            <span>{t`Ask bot`}</span>
          </Button>

          <div className="flex flex-wrap items-center gap-2">
            {post ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void onDuplicate(post.id).then(() => onOpenChange(false))}
              >
                {t`Duplicate`}
              </Button>
            ) : null}

            {post?.status === "uncertain" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void onVerify(post.id)}
              >
                {t`Verify status`}
              </Button>
            ) : null}

            {post?.status === "proposed" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void onReject(post.id).then(() => onOpenChange(false))}
              >
                {t`Reject`}
              </Button>
            ) : null}

            {!readOnly ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void saveChanges(false)}
                >
                  {t`Save`}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => void saveChanges(true)}
                >
                  {t`Approve`}
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
