import type { MarketingMediaUploadResult, MarketingPostPlatform } from "@althius/contracts";
import { MARKETING_MEDIA_UPLOAD_PATH, MarketingMediaUploadResultSchema } from "@althius/contracts";
import { recheckSessionOnUnauthorized, withSpaceHeaders } from "../rpc";

export class MediaUploadError extends Error {}

/**
 * Upload one file as a raw request body (not base64 in JSON) so the browser can report progress
 * and videos fit. XHR rather than fetch because fetch has no upload progress events.
 */
export function uploadMarketingMedia(input: {
  file: File;
  mimeType: string;
  platform: MarketingPostPlatform;
  onProgress(fraction: number): void;
  signal?: AbortSignal;
}): Promise<MarketingMediaUploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", MARKETING_MEDIA_UPLOAD_PATH);
    xhr.withCredentials = true;
    xhr.responseType = "json";
    const headers = withSpaceHeaders({
      "content-type": input.mimeType,
      "x-file-name": encodeURIComponent(input.file.name),
      "x-marketing-platform": input.platform,
    });
    headers.forEach((value, key) => {
      xhr.setRequestHeader(key, value);
    });
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) input.onProgress(event.loaded / event.total);
    };
    xhr.onerror = () => reject(new MediaUploadError("network"));
    xhr.onabort = () => reject(new DOMException("Upload canceled", "AbortError"));
    xhr.onload = () => {
      if (xhr.status === 401) recheckSessionOnUnauthorized(401);
      if (xhr.status >= 200 && xhr.status < 300) {
        const parsed = MarketingMediaUploadResultSchema.safeParse(xhr.response);
        if (parsed.success) {
          input.onProgress(1);
          resolve(parsed.data);
          return;
        }
        reject(new MediaUploadError("bad-response"));
        return;
      }
      const body = xhr.response as { error?: unknown } | null;
      reject(
        new MediaUploadError(typeof body?.error === "string" ? body.error : `http-${xhr.status}`),
      );
    };
    if (input.signal) {
      if (input.signal.aborted) {
        reject(new DOMException("Upload canceled", "AbortError"));
        return;
      }
      input.signal.addEventListener("abort", () => xhr.abort(), { once: true });
    }
    xhr.send(input.file);
  });
}
