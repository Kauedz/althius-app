import { setTimeout as delay } from "node:timers/promises";
import type {
  AdapterContext,
  GeneratedMedia,
  MediaAspectRatio,
  MediaGenerationInput,
  MediaGenerationProvider,
  MediaVideoJob,
} from "@althius/adapter-kit";
import {
  MEDIA_ASPECT_RATIOS,
  MEDIA_IMAGE_FORMATS,
  MediaGenerationError,
} from "@althius/adapter-kit";
import { ATTACHMENT_MAX_BYTES } from "@althius/contracts";
import { z } from "zod";
import { FAKE_VIDEO_BASE64 } from "./fake-media-assets.js";
import type { ResolveHostname } from "./web-ssrf.js";
import { fetchSafeWebBytes } from "./web-ssrf.js";

export const mediaPromptSchema = z
  .object({
    prompt: z.string().trim().min(1).max(4000),
    aspectRatio: z.enum(MEDIA_ASPECT_RATIOS).optional(),
    aspect_ratio: z.enum(MEDIA_ASPECT_RATIOS).optional(),
    format: z.enum(MEDIA_IMAGE_FORMATS).optional(),
  })
  .transform((value) => {
    const aspectRatio = value.aspectRatio ?? value.aspect_ratio;
    return {
      prompt: value.prompt,
      ...(aspectRatio ? { aspectRatio } : {}),
      ...(value.format ? { format: value.format } : {}),
    };
  });

export function falImageSizeForAspectRatio(
  aspectRatio?: MediaAspectRatio,
): string | { width: number; height: number } {
  switch (aspectRatio) {
    case "4:5":
      return { width: 1080, height: 1350 };
    case "9:16":
      return "portrait_16_9";
    case "16:9":
      return "landscape_16_9";
    default:
      return "square";
  }
}

export function validateGeneratedMedia(
  output: GeneratedMedia,
  expected: "image" | GeneratedMedia["mimeType"],
) {
  const mimeValid =
    expected === "image"
      ? output.mimeType === "image/png" || output.mimeType === "image/jpeg"
      : output.mimeType === expected;
  if (!mimeValid || !output.bytes.byteLength) {
    throw new MediaGenerationError("provider_failure");
  }
  if (output.bytes.byteLength > ATTACHMENT_MAX_BYTES) {
    throw new MediaGenerationError("output_limit");
  }
}

async function boundedBytes(response: Response, limit: number): Promise<Uint8Array> {
  if (Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel();
    throw new MediaGenerationError("output_limit");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new MediaGenerationError("provider_failure");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) throw new MediaGenerationError("output_limit");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return Buffer.concat(chunks, length);
}

const queueJob = z.object({
  request_id: z.string().min(1),
  status_url: z.string(),
  response_url: z.string(),
});
const savedQueueJob = z.object({ status: z.string(), response: z.string() });
const queueStatus = z.object({
  status: z.enum(["IN_QUEUE", "IN_PROGRESS", "COMPLETED"]),
  error: z.unknown().optional(),
});
const fileResult = z.object({ url: z.string().url() });

/** fal queue HTTP protocol; model-specific parameters stay within this adapter. */
export class FalMediaGenerationProvider implements MediaGenerationProvider {
  readonly id = "fal";
  readonly capabilities;
  private readonly baseUrl: string;
  constructor(
    private readonly options: {
      apiKey: string;
      baseUrl?: string;
      imageModel?: string;
      videoModel?: string;
      fetch?: typeof fetch;
      resolveHostname?: ResolveHostname;
    },
  ) {
    const url = new URL(options.baseUrl ?? "https://queue.fal.run");
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error("Invalid media generation base URL");
    this.baseUrl = url.href.replace(/\/$/, "");
    for (const model of [options.imageModel, options.videoModel]) {
      if (model && !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*(?:\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+$/.test(model))
        throw new Error("Invalid media model endpoint");
    }
    this.capabilities = {
      images: Boolean(options.imageModel),
      video: Boolean(options.videoModel),
      offline: false,
    };
  }
  private path(raw: string) {
    const url = new URL(raw, `${this.baseUrl}/`);
    if (
      url.origin !== new URL(this.baseUrl).origin ||
      !url.href.startsWith(`${this.baseUrl}/`) ||
      url.username ||
      url.password ||
      url.hash
    )
      throw new MediaGenerationError("provider_failure");
    return url.href;
  }
  private async request(path: string, context: AdapterContext, body?: unknown): Promise<unknown> {
    context.signal.throwIfAborted();
    try {
      const response = await (this.options.fetch ?? fetch)(this.path(path), {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Key ${this.options.apiKey}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.any([context.signal, AbortSignal.timeout(30_000)]),
        redirect: "error",
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new MediaGenerationError(
          response.status === 429
            ? "rate_limit"
            : [401, 403].includes(response.status)
              ? "authentication"
              : "provider_failure",
        );
      }
      return JSON.parse(new TextDecoder().decode(await boundedBytes(response, 100_000)));
    } catch (error) {
      context.signal.throwIfAborted();
      if (error instanceof MediaGenerationError) throw error;
      throw new MediaGenerationError("provider_failure");
    }
  }
  private async submit(input: MediaGenerationInput, video: boolean, context: AdapterContext) {
    const model = video ? this.options.videoModel : this.options.imageModel;
    if (!model) throw new MediaGenerationError("unsupported");
    const parsed = mediaPromptSchema.safeParse(input);
    if (!parsed.success) throw new MediaGenerationError("invalid_input");
    const job = queueJob.safeParse(
      await this.request(`${this.baseUrl}/${model}`, context, {
        prompt: parsed.data.prompt,
        ...(video
          ? { num_frames: 65, frames_per_second: 16, resolution: "480p" }
          : {
              num_images: 1,
              image_size: falImageSizeForAspectRatio(parsed.data.aspectRatio),
              output_format: parsed.data.format ?? "png",
            }),
      }),
    );
    if (!job.success) throw new MediaGenerationError("provider_failure");
    return JSON.stringify({
      status: this.path(job.data.status_url),
      response: this.path(job.data.response_url),
    });
  }
  private async poll(id: string, context: AdapterContext) {
    let job: z.infer<typeof savedQueueJob>;
    try {
      job = savedQueueJob.parse(JSON.parse(id));
    } catch {
      throw new MediaGenerationError("invalid_input");
    }
    const status = queueStatus.safeParse(await this.request(job.status, context));
    if (!status.success) throw new MediaGenerationError("provider_failure");
    if (status.data.error) return { status: "failed" as const };
    if (status.data.status !== "COMPLETED")
      return {
        status: status.data.status === "IN_QUEUE" ? ("queued" as const) : ("running" as const),
      };
    return { status: "completed" as const, value: await this.request(job.response, context) };
  }
  private async download(
    value: unknown,
    video: boolean,
    context: AdapterContext,
  ): Promise<GeneratedMedia> {
    const parsed = (
      video
        ? z.object({ video: fileResult }).transform((v) => v.video)
        : z.object({ images: z.array(fileResult).length(1) }).transform((v) => v.images[0]!)
    ).safeParse(value);
    if (!parsed.success) throw new MediaGenerationError("provider_failure");
    try {
      // Output URLs are untrusted. Pin public DNS, reject private addresses and redirects;
      // no API credential is ever sent to the output host.
      const result = await fetchSafeWebBytes(parsed.data.url, {
        fetch: this.options.fetch,
        resolveHostname: this.options.resolveHostname,
        signal: context.signal,
        maxBytes: ATTACHMENT_MAX_BYTES,
        maxRedirects: 0,
        timeoutMs: 60_000,
      });
      const rawContentType = result.contentType?.split(";")[0]?.trim().toLowerCase();
      const mimeType: GeneratedMedia["mimeType"] | undefined = video
        ? rawContentType === "video/mp4"
          ? "video/mp4"
          : undefined
        : rawContentType === "image/jpeg" || rawContentType === "image/jpg"
          ? "image/jpeg"
          : rawContentType === "image/png"
            ? "image/png"
            : undefined;
      if (!mimeType) throw new MediaGenerationError("provider_failure");
      const output = { bytes: result.body, mimeType } as GeneratedMedia;
      validateGeneratedMedia(output, mimeType);
      return output;
    } catch (error) {
      context.signal.throwIfAborted();
      if (error instanceof MediaGenerationError) throw error;
      throw new MediaGenerationError(
        error instanceof Error && error.message.includes("too large")
          ? "output_limit"
          : "provider_failure",
      );
    }
  }
  async generateImage(
    input: MediaGenerationInput,
    context: AdapterContext,
  ): Promise<GeneratedMedia> {
    context = {
      ...context,
      signal: AbortSignal.any([context.signal, AbortSignal.timeout(180_000)]),
    };
    const id = await this.submit(input, false, context);
    for (let attempt = 0; attempt < 120; attempt++) {
      const job = await this.poll(id, context);
      if (job.status === "completed") return this.download(job.value, false, context);
      if (job.status === "failed") throw new MediaGenerationError("provider_failure");
      await delay(1000, undefined, { signal: context.signal });
    }
    throw new MediaGenerationError("provider_failure");
  }
  async generateVideo(
    input: MediaGenerationInput,
    context: AdapterContext,
  ): Promise<MediaVideoJob> {
    return { id: await this.submit(input, true, context), status: "queued" };
  }
  async pollVideo(id: string, context: AdapterContext): Promise<MediaVideoJob> {
    const job = await this.poll(id, context);
    return job.status === "completed"
      ? { id, status: "completed", output: await this.download(job.value, true, context) }
      : { id, status: job.status };
  }
}

/** Deterministic provider; no network or billing. */
export class FakeMediaGenerationProvider implements MediaGenerationProvider {
  readonly id = "fake";
  readonly capabilities = { images: true, video: true, offline: true };
  async generateImage(
    input: MediaGenerationInput,
    context: AdapterContext,
  ): Promise<GeneratedMedia> {
    context.signal.throwIfAborted();
    if (input.format === "jpeg") {
      return {
        mimeType: "image/jpeg",
        bytes: Buffer.from(
          "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKpAB//Z",
          "base64",
        ),
      };
    }
    return {
      mimeType: "image/png",
      bytes: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
        "base64",
      ),
    };
  }
  async generateVideo(
    _input: MediaGenerationInput,
    context: AdapterContext,
  ): Promise<MediaVideoJob> {
    context.signal.throwIfAborted();
    return { id: "fake-video", status: "queued", progress: 0 };
  }
  async pollVideo(id: string, context: AdapterContext): Promise<MediaVideoJob> {
    context.signal.throwIfAborted();
    return {
      id,
      status: "completed",
      output: {
        mimeType: "video/mp4",
        bytes: Buffer.from(FAKE_VIDEO_BASE64, "base64"),
      },
    };
  }
}
