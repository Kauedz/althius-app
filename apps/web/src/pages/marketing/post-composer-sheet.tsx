import type {
  ContentPost,
  CreateContentPostInput,
  MarketingChannel,
  MarketingPostFormat,
  MarketingPostPlatform,
  UpdateContentPostInput,
} from "@althius/contracts";
import { MARKETING_MEDIA_VIDEO_TYPES, MARKETING_POST_FORMATS } from "@althius/contracts";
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
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  toast,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { ExternalLink, MessageSquare, Trash2 } from "lucide-react";
import type { PointerEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { isoToLocalDateTimeInput, localDateTimeInputToIso } from "../../lib/calendar/date-grid";
import { channelDisplayName } from "./channel-label";
import { DeletePostDialog } from "./delete-post-dialog";
import { friendlyPostError } from "./post-errors";
import { type MediaItem, newStoredItem, PostMediaField } from "./post-media-field";
import { PostStatusBadge } from "./post-status-badge";

const PLATFORM_LIMITS: Record<MarketingPostPlatform, { chars: number; hashtags: number }> = {
  instagram: { chars: 2200, hashtags: 30 },
  linkedin: { chars: 3000, hashtags: 5 },
};

const DRAWER_WIDTH_KEY = "althius:marketing-post-drawer-width";
const DRAWER_MIN_WIDTH = 420;
const DRAWER_DEFAULT_WIDTH = 520;
const DRAWER_MAX_WIDTH = 1100;
const DRAWER_STEP = 24;

export function clampPostDrawerWidth(requested: number, viewportWidth = window.innerWidth) {
  const max = Math.max(DRAWER_MIN_WIDTH, Math.min(DRAWER_MAX_WIDTH, viewportWidth * 0.92));
  return Math.max(DRAWER_MIN_WIDTH, Math.min(max, requested));
}

export function readPostDrawerWidth(viewportWidth = window.innerWidth) {
  try {
    const stored = Number(localStorage.getItem(DRAWER_WIDTH_KEY));
    if (Number.isFinite(stored) && stored > 0) return clampPostDrawerWidth(stored, viewportWidth);
  } catch {
    /* Storage may be disabled. */
  }
  return clampPostDrawerWidth(DRAWER_DEFAULT_WIDTH, viewportWidth);
}

function usePostDrawerWidth() {
  const [preferredWidth, setPreferredWidth] = useState(() => readPostDrawerWidth());
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const width = clampPostDrawerWidth(preferredWidth, viewportWidth);

  useEffect(() => {
    try {
      localStorage.setItem(DRAWER_WIDTH_KEY, String(preferredWidth));
    } catch {
      /* Storage may be disabled. */
    }
  }, [preferredWidth]);

  useEffect(() => {
    const syncViewport = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);

  return {
    width,
    viewportWidth,
    setWidth: (next: number) => setPreferredWidth(clampPostDrawerWidth(next)),
  };
}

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
  onDelete,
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
  onDelete(id: string): Promise<unknown>;
  onAskBot(prompt: string): void;
}) {
  const { t } = useLingui();
  const { width: drawerWidth, viewportWidth, setWidth: setDrawerWidth } = usePostDrawerWidth();
  const maxDrawerWidth = Math.max(
    DRAWER_MIN_WIDTH,
    Math.min(DRAWER_MAX_WIDTH, viewportWidth * 0.92),
  );
  const resizable = viewportWidth >= 640;
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; width: number; direction: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [platform, setPlatform] = useState<MarketingPostPlatform>("instagram");
  const [format, setFormat] = useState<MarketingPostFormat>("post");
  const [channelId, setChannelId] = useState<string>("");
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [hashtagsRaw, setHashtagsRaw] = useState("");
  const [scheduledLocal, setScheduledLocal] = useState("");
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setConfirmDelete(false);
  }, [post, open]);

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
      setMediaItems(
        post.assets.flatMap((asset) =>
          asset.url
            ? [newStoredItem(asset.url, asset.mimeType)]
            : asset.artifactId
              ? [newStoredItem(`artifact://${asset.artifactId}`, asset.mimeType)]
              : [],
        ),
      );
      return;
    }
    setPlatform("instagram");
    setFormat("post");
    setChannelId(channels.find((c) => c.platform === "instagram")?.id ?? "");
    setTitle("");
    setCaption("");
    setHashtagsRaw("");
    setScheduledLocal(defaultDateKey ? `${defaultDateKey}T09:00` : "");
    setMediaItems([]);
  }, [post, defaultDateKey, channels, open]);

  const readOnly =
    post?.status === "published" ||
    post?.status === "publishing" ||
    post?.status === "uncertain" ||
    post?.status === "missed";
  const isPublishing = post?.status === "publishing";

  function resizeDirection() {
    return document.documentElement.dir === "rtl" ? -1 : 1;
  }

  function stopDrawerDrag(event: PointerEvent<HTMLDivElement>) {
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }

  async function deleteCurrentPost() {
    if (!post) return;
    try {
      await onDelete(post.id);
      toast.success(t`Post deleted`);
      onOpenChange(false);
    } catch (error) {
      toast.error(friendlyPostError(error));
    }
  }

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
    return mediaItems
      .filter((item) => item.status === "done" && item.ref)
      .map((item, index) =>
        item.ref.startsWith("artifact://")
          ? {
              artifactId: item.ref.slice("artifact://".length),
              mimeType: item.mimeType,
              order: index,
            }
          : { url: item.ref, mimeType: item.mimeType, order: index },
      );
  }

  async function saveChanges(andApprove = false) {
    setError(null);
    const trimmedCaption = caption.trim();
    if (!trimmedCaption) {
      setError(t`Caption is required.`);
      return;
    }
    if (mediaItems.some((item) => item.status === "uploading")) {
      setError(t`Wait for the uploads to finish.`);
      return;
    }
    const unsupported = mediaItems.find(
      (item) =>
        item.status === "done" &&
        item.mimeType === "video/quicktime" &&
        !MARKETING_MEDIA_VIDEO_TYPES[platform].includes(item.mimeType),
    );
    if (unsupported) {
      setError(t`LinkedIn accepts MP4 videos only. Remove the MOV file or switch to Instagram.`);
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
        data-testid="post-drawer"
        style={resizable ? { width: drawerWidth, maxWidth: drawerWidth } : undefined}
        className={`flex w-full flex-col gap-0 overflow-x-hidden overflow-y-auto sm:max-w-lg ${dragging ? "transition-none" : ""}`}
      >
        {resizable ? (
          // biome-ignore lint/a11y/useSemanticElements: a focusable, draggable resize handle, not a static rule
          <div
            role="separator"
            tabIndex={0}
            data-testid="post-drawer-resize-handle"
            aria-label={t`Resize post drawer`}
            aria-orientation="vertical"
            aria-valuemin={DRAWER_MIN_WIDTH}
            aria-valuemax={Math.round(maxDrawerWidth)}
            aria-valuenow={Math.round(drawerWidth)}
            className={`group absolute inset-y-0 start-0 z-30 flex w-2 cursor-col-resize touch-none items-center justify-center hover:bg-border/50 focus-visible:bg-border/50 focus-visible:outline-none ${dragging ? "" : "transition-colors duration-150"}`}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = {
                x: event.clientX,
                width: drawerWidth,
                direction: resizeDirection(),
              };
              setDragging(true);
            }}
            onPointerMove={(event) => {
              if (drag.current)
                setDrawerWidth(
                  drag.current.width + (drag.current.x - event.clientX) * drag.current.direction,
                );
            }}
            onPointerUp={stopDrawerDrag}
            onPointerCancel={stopDrawerDrag}
            onLostPointerCapture={() => {
              drag.current = null;
              setDragging(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                setDrawerWidth(
                  drawerWidth +
                    (event.key === "ArrowLeft" ? DRAWER_STEP : -DRAWER_STEP) * resizeDirection(),
                );
              } else if (event.key === "Home") {
                event.preventDefault();
                setDrawerWidth(DRAWER_MIN_WIDTH);
              } else if (event.key === "End") {
                event.preventDefault();
                setDrawerWidth(maxDrawerWidth);
              }
            }}
          >
            <span
              aria-hidden="true"
              className="h-10 w-0.5 rounded-full bg-border opacity-60 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
            />
          </div>
        ) : null}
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

          <PostMediaField
            platform={platform}
            readOnly={readOnly}
            items={mediaItems}
            setItems={setMediaItems}
            onError={setError}
          />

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
              <Tooltip>
                <TooltipTrigger
                  render={<span className="inline-flex" tabIndex={isPublishing ? 0 : undefined} />}
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy || isPublishing}
                    data-testid="post-drawer-delete"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                    <span>{t`Delete`}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {isPublishing
                    ? t`A post that is being published can't be deleted right now.`
                    : t`Delete post`}
                </TooltipContent>
              </Tooltip>
            ) : null}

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

      {post ? (
        <DeletePostDialog
          open={confirmDelete}
          title={post.title || post.caption || t`Post`}
          onOpenChange={setConfirmDelete}
          onConfirm={deleteCurrentPost}
        />
      ) : null}
    </Sheet>
  );
}
