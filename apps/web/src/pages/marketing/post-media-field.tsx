import type { MarketingPostPlatform } from "@althius/contracts";
import {
  checkMarketingMedia,
  inferMarketingMediaType,
  MARKETING_MEDIA_MAX_IMAGE_BYTES,
  MARKETING_MEDIA_MAX_PER_POST,
  MARKETING_MEDIA_MAX_VIDEO_BYTES,
} from "@althius/contracts";
import { Button, cn, Input, Label } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { FileVideo, ImageIcon, Plus, Trash2, UploadCloud, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MediaUploadError, uploadMarketingMedia } from "../../lib/marketing/upload-media";

export type MediaItem = {
  key: string;
  /** `artifact://<id>` for an uploaded file, or an https URL. */
  ref: string;
  name: string;
  mimeType: string;
  kind: "image" | "video";
  status: "uploading" | "done" | "error";
  progress: number;
  error?: string;
  previewUrl?: string;
};

const MB = 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,video/mp4,video/quicktime,.jpg,.jpeg,.png,.mp4,.mov";

export function mediaKindOf(mimeType: string): "image" | "video" {
  return mimeType.startsWith("video/") ? "video" : "image";
}

export function mimeTypeForUrl(url: string): string {
  const path = url.split(/[?#]/)[0]?.toLowerCase() ?? "";
  if (path.endsWith(".mp4")) return "video/mp4";
  if (path.endsWith(".mov")) return "video/quicktime";
  if (path.endsWith(".png")) return "image/png";
  return "image/jpeg";
}

let counter = 0;
function nextKey() {
  counter += 1;
  return `media-${counter}`;
}

export function newUrlItem(url: string): MediaItem {
  const mimeType = mimeTypeForUrl(url);
  return {
    key: nextKey(),
    ref: url,
    name: url,
    mimeType,
    kind: mediaKindOf(mimeType),
    status: "done",
    progress: 1,
  };
}

export function newStoredItem(ref: string, mimeType: string, name?: string): MediaItem {
  return {
    key: nextKey(),
    ref,
    name: name ?? (ref.startsWith("artifact://") ? "" : ref),
    mimeType,
    kind: mediaKindOf(mimeType),
    status: "done",
    progress: 1,
  };
}

export function PostMediaField({
  platform,
  readOnly,
  items,
  setItems,
  onError,
}: {
  platform: MarketingPostPlatform;
  readOnly: boolean;
  items: MediaItem[];
  setItems(update: (prev: MediaItem[]) => MediaItem[]): void;
  onError(message: string | null): void;
}) {
  const { t } = useLingui();
  const inputRef = useRef<HTMLInputElement>(null);
  const controllers = useRef(new Map<string, AbortController>());
  const previews = useRef(new Set<string>());
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [dragging, setDragging] = useState(false);
  const [urlDraft, setUrlDraft] = useState("");

  useEffect(
    () => () => {
      for (const controller of controllers.current.values()) controller.abort();
      for (const url of previews.current) URL.revokeObjectURL(url);
    },
    [],
  );

  function patch(key: string, change: Partial<MediaItem>) {
    setItems((prev) => prev.map((item) => (item.key === key ? { ...item, ...change } : item)));
  }

  function remove(key: string) {
    controllers.current.get(key)?.abort();
    controllers.current.delete(key);
    setItems((prev) => {
      const gone = prev.find((item) => item.key === key);
      if (gone?.previewUrl) {
        URL.revokeObjectURL(gone.previewUrl);
        previews.current.delete(gone.previewUrl);
      }
      return prev.filter((item) => item.key !== key);
    });
  }

  function validate(file: File, mimeType: string): string | null {
    const check = checkMarketingMedia({ platform, mimeType, size: file.size });
    if (check.ok) return null;
    const name = file.name;
    switch (check.code) {
      case "type":
        return platform === "linkedin"
          ? t`${name}: use a JPEG or PNG image, or an MP4 video.`
          : t`${name}: use a JPEG or PNG image, or an MP4 or MOV video.`;
      case "empty":
        return t`${name}: the file is empty.`;
      case "too_large_image": {
        const mb = MARKETING_MEDIA_MAX_IMAGE_BYTES / MB;
        return t`${name}: images can be at most ${mb} MB.`;
      }
      case "too_large_video": {
        const mb = MARKETING_MEDIA_MAX_VIDEO_BYTES / MB;
        return t`${name}: videos can be at most ${mb} MB.`;
      }
    }
  }

  function startUpload(file: File, mimeType: string) {
    const key = nextKey();
    const controller = new AbortController();
    controllers.current.set(key, controller);
    const previewUrl =
      typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : undefined;
    if (previewUrl) previews.current.add(previewUrl);
    const item: MediaItem = {
      key,
      ref: "",
      name: file.name,
      mimeType,
      kind: mediaKindOf(mimeType),
      status: "uploading",
      progress: 0,
      ...(previewUrl ? { previewUrl } : {}),
    };
    setItems((prev) => [...prev, item]);
    uploadMarketingMedia({
      file,
      mimeType,
      platform,
      signal: controller.signal,
      onProgress: (fraction) => patch(key, { progress: fraction }),
    })
      .then((result) => {
        patch(key, {
          ref: `artifact://${result.artifactId}`,
          mimeType: result.mimeType,
          kind: result.kind,
          status: "done",
          progress: 1,
        });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        const serverMessage =
          error instanceof MediaUploadError &&
          !/^(network|bad-response|http-\d+)$/.test(error.message)
            ? error.message
            : null;
        patch(key, {
          status: "error",
          error: serverMessage ?? t`Upload failed. Try again.`,
        });
      })
      .finally(() => controllers.current.delete(key));
  }

  function addFiles(files: Iterable<File>) {
    onError(null);
    const list = [...files];
    let count = itemsRef.current.length;
    let hasVideo = itemsRef.current.some((item) => item.kind === "video");
    for (const file of list) {
      const mimeType = inferMarketingMediaType(file.name, file.type);
      const problem = validate(file, mimeType);
      if (problem) {
        onError(problem);
        continue;
      }
      const isVideo = mediaKindOf(mimeType) === "video";
      if (count >= MARKETING_MEDIA_MAX_PER_POST) {
        const max = MARKETING_MEDIA_MAX_PER_POST;
        onError(t`A post can have up to ${max} files.`);
        break;
      }
      if (hasVideo || (isVideo && count > 0)) {
        onError(t`A video has to be the only media in a post.`);
        continue;
      }
      if (isVideo) hasVideo = true;
      count += 1;
      startUpload(file, mimeType);
    }
  }

  function addUrl() {
    const trimmed = urlDraft.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith("https://") && !trimmed.startsWith("artifact://")) {
      onError(t`Media URLs must start with https:// or artifact://.`);
      return;
    }
    if (itemsRef.current.length >= MARKETING_MEDIA_MAX_PER_POST) {
      const max = MARKETING_MEDIA_MAX_PER_POST;
      onError(t`A post can have up to ${max} files.`);
      return;
    }
    onError(null);
    setItems((prev) => [...prev, newUrlItem(trimmed)]);
    setUrlDraft("");
  }

  const imageMb = MARKETING_MEDIA_MAX_IMAGE_BYTES / MB;
  const videoMb = MARKETING_MEDIA_MAX_VIDEO_BYTES / MB;

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor="post-asset-url">{t`Media`}</Label>

      {!readOnly ? (
        <>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: drop target; the button inside is the keyboard path */}
          <div
            data-testid="post-media-dropzone"
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              addFiles(event.dataTransfer.files);
            }}
            className={cn(
              "flex min-w-0 flex-col items-center gap-2 rounded-lg border border-dashed border-input px-3 py-4 text-center transition-colors",
              dragging ? "border-primary bg-primary/5" : "bg-muted/30",
            )}
          >
            <UploadCloud aria-hidden="true" className="size-5 text-muted-foreground" />
            <p className="text-xs text-muted-foreground">{t`Drop images or videos here, or`}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => inputRef.current?.click()}
            >
              {t`Choose files`}
            </Button>
            <p className="text-[11px] text-muted-foreground">
              {platform === "linkedin"
                ? t`JPEG or PNG up to ${imageMb} MB · MP4 up to ${videoMb} MB`
                : t`JPEG or PNG up to ${imageMb} MB · MP4 or MOV up to ${videoMb} MB`}
            </p>
            <input
              ref={inputRef}
              type="file"
              multiple
              hidden
              accept={ACCEPT}
              data-testid="post-media-input"
              onChange={(event) => {
                addFiles(event.target.files ?? []);
                event.target.value = "";
              }}
            />
          </div>

          <div className="flex gap-2">
            <Input
              id="post-asset-url"
              className="min-w-0 flex-1"
              value={urlDraft}
              onChange={(event) => setUrlDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addUrl();
                }
              }}
              placeholder={t`Or paste a link: https://...`}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="shrink-0"
              aria-label={t`Add media`}
              onClick={addUrl}
            >
              <Plus aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </>
      ) : null}

      {items.length > 0 ? (
        <ul className="flex min-w-0 flex-col gap-1.5">
          {items.map((item) => {
            const label = item.name || t`Uploaded media`;
            return (
              <li
                key={item.key}
                data-status={item.status}
                className="flex min-w-0 items-center gap-2.5 rounded-md border border-border bg-muted/40 p-1.5 text-xs"
              >
                <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded bg-muted text-muted-foreground">
                  {item.previewUrl && item.kind === "image" ? (
                    <img src={item.previewUrl} alt="" className="size-full object-cover" />
                  ) : item.previewUrl && item.kind === "video" ? (
                    <video
                      src={item.previewUrl}
                      muted
                      preload="metadata"
                      className="size-full object-cover"
                    />
                  ) : item.kind === "video" ? (
                    <FileVideo aria-hidden="true" className="size-5" />
                  ) : (
                    <ImageIcon aria-hidden="true" className="size-5" />
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="truncate font-medium text-foreground">{label}</span>
                  {item.status === "uploading" ? (
                    <div className="flex items-center gap-2">
                      <div
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(item.progress * 100)}
                        aria-label={t`Uploading ${label}`}
                        className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-border"
                      >
                        <div
                          className="h-full bg-primary transition-[width]"
                          style={{ width: `${Math.round(item.progress * 100)}%` }}
                        />
                      </div>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {Math.round(item.progress * 100)}%
                      </span>
                    </div>
                  ) : item.status === "error" ? (
                    <span className="text-destructive">{item.error}</span>
                  ) : (
                    <span className="truncate text-muted-foreground">
                      {item.kind === "video" ? t`Video` : t`Image`}
                    </span>
                  )}
                </div>
                {!readOnly ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0"
                    aria-label={
                      item.status === "uploading"
                        ? t`Cancel upload of ${label}`
                        : t`Remove ${label}`
                    }
                    onClick={() => remove(item.key)}
                  >
                    {item.status === "uploading" ? (
                      <X aria-hidden="true" className="size-3.5" />
                    ) : (
                      <Trash2 aria-hidden="true" className="size-3.5" />
                    )}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
