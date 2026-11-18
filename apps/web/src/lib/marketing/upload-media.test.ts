// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../rpc", () => ({
  recheckSessionOnUnauthorized: vi.fn(),
  withSpaceHeaders: (init?: HeadersInit) => {
    const headers = new Headers(init);
    headers.set("x-althius-space-id", "space-1");
    return headers;
  },
}));

import { MediaUploadError, uploadMarketingMedia } from "./upload-media";

class FakeXhr {
  static last: FakeXhr;
  headers: Record<string, string> = {};
  upload: { onprogress?: (event: unknown) => void } = {};
  status = 0;
  response: unknown = null;
  responseType = "";
  withCredentials = false;
  method = "";
  url = "";
  body: unknown;
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(key: string, value: string) {
    this.headers[key] = value;
  }
  send(body: unknown) {
    this.body = body;
  }
  abort() {
    this.onabort?.();
  }
}

afterEach(() => vi.unstubAllGlobals());

const file = new File([new Uint8Array(10)], "capa final.png", { type: "image/png" });

describe("uploadMarketingMedia", () => {
  it("posts the raw file with its type and name, reporting progress", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    const progress = vi.fn();
    const promise = uploadMarketingMedia({
      file,
      mimeType: "image/png",
      platform: "linkedin",
      onProgress: progress,
    });
    const xhr = FakeXhr.last;
    expect(xhr.method).toBe("POST");
    expect(xhr.url).toBe("/api/marketing/media");
    expect(xhr.withCredentials).toBe(true);
    expect(xhr.body).toBe(file);
    expect(xhr.headers).toMatchObject({
      "content-type": "image/png",
      "x-file-name": encodeURIComponent("capa final.png"),
      "x-marketing-platform": "linkedin",
      "x-althius-space-id": "space-1",
    });
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 });
    expect(progress).toHaveBeenCalledWith(0.5);
    xhr.status = 200;
    xhr.response = {
      artifactId: "cmartifact000000000000001",
      name: "capa final.png",
      mimeType: "image/png",
      size: 10,
      kind: "image",
    };
    xhr.onload?.();
    await expect(promise).resolves.toMatchObject({ artifactId: "cmartifact000000000000001" });
  });

  it("surfaces the server's error message", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    const promise = uploadMarketingMedia({
      file,
      mimeType: "image/png",
      platform: "instagram",
      onProgress: () => undefined,
    });
    FakeXhr.last.status = 413;
    FakeXhr.last.response = { error: "Images can be at most 8 MB." };
    FakeXhr.last.onload?.();
    await expect(promise).rejects.toThrow("Images can be at most 8 MB.");
    await expect(promise).rejects.toBeInstanceOf(MediaUploadError);
  });

  it("aborts through the signal", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    const controller = new AbortController();
    const promise = uploadMarketingMedia({
      file,
      mimeType: "image/png",
      platform: "instagram",
      onProgress: () => undefined,
      signal: controller.signal,
    });
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  });
});
