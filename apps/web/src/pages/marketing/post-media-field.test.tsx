// @vitest-environment jsdom

import type { MarketingChannel, MarketingMediaUploadResult } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

type Pending = {
  file: File;
  platform: string;
  onProgress(fraction: number): void;
  resolve(result: MarketingMediaUploadResult): void;
  reject(error: Error): void;
  signal?: AbortSignal;
};
const uploads: Pending[] = [];

vi.mock("../../lib/marketing/upload-media", () => ({
  MediaUploadError: class MediaUploadError extends Error {},
  uploadMarketingMedia: (input: {
    file: File;
    platform: string;
    onProgress(fraction: number): void;
    signal?: AbortSignal;
  }) =>
    new Promise<MarketingMediaUploadResult>((resolve, reject) => {
      uploads.push({ ...input, resolve, reject });
      input.signal?.addEventListener("abort", () =>
        reject(new DOMException("Upload canceled", "AbortError")),
      );
    }),
}));

import { PostComposerSheet } from "./post-composer-sheet";

const channel: MarketingChannel = {
  id: "cmwmf7x4a000307tfjmb86585",
  spaceId: "space-1",
  platform: "instagram",
  accountLabel: "@althius",
  externalAccountId: "instagram:default",
  connectionId: "conn-1",
  status: "connected",
  dailyLimit: 5,
  lastError: null,
  lastVerifiedAt: null,
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T00:00:00.000Z",
};

let container: HTMLDivElement;
let root: Root;
const onCreate = vi.fn();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  uploads.length = 0;
  onCreate.mockReset().mockResolvedValue({ id: "post-1" });
  Object.assign(URL, {
    createObjectURL: vi.fn(() => "blob:preview"),
    revokeObjectURL: vi.fn(),
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function renderSheet() {
  const unused = vi.fn(async () => {
    throw new Error("unused");
  });
  await act(async () =>
    root.render(
      <PostComposerSheet
        open
        post={null}
        defaultDateKey="2027-01-10"
        channels={[channel]}
        busy={false}
        onOpenChange={() => undefined}
        onCreate={onCreate}
        onUpdate={unused}
        onApprove={unused}
        onReject={unused}
        onDuplicate={unused}
        onVerify={unused}
        onDelete={unused}
        onAskBot={() => undefined}
      />,
    ),
  );
}

async function pickFiles(files: File[]) {
  const input = document.querySelector<HTMLInputElement>('[data-testid="post-media-input"]')!;
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function dropFiles(files: File[]) {
  const zone = document.querySelector('[data-testid="post-media-dropzone"]')!;
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { files } });
  await act(async () => {
    zone.dispatchEvent(event);
  });
}

function file(name: string, type: string, size = 1024) {
  return new File([new Uint8Array(size)], name, { type });
}

const result = (over: Partial<MarketingMediaUploadResult> = {}): MarketingMediaUploadResult => ({
  artifactId: "cmartifact000000000000001",
  name: "foto.png",
  mimeType: "image/png",
  size: 1024,
  kind: "image",
  ...over,
});

function button(label: string) {
  return [...document.querySelectorAll("button")].find(
    (el) => el.textContent === label || el.getAttribute("aria-label") === label,
  );
}

async function typeCaption(value: string) {
  const area = document.getElementById("post-caption") as HTMLTextAreaElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(area, value);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("PostMediaField", () => {
  it("uploads a picked image, shows preview and progress, and saves its artifact", async () => {
    await renderSheet();
    await pickFiles([file("foto.png", "image/png")]);

    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.platform).toBe("instagram");
    expect(document.querySelector("li img")?.getAttribute("src")).toBe("blob:preview");

    await act(async () => uploads[0]?.onProgress(0.4));
    expect(document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe(
      "40",
    );

    await typeCaption("legenda");
    await act(async () => button("Approve")?.click());
    expect(document.body.textContent).toContain("Wait for the uploads to finish.");
    expect(onCreate).not.toHaveBeenCalled();

    await act(async () => uploads[0]?.resolve(result()));
    expect(document.querySelector('[role="progressbar"]')).toBeNull();

    await act(async () => button("Save")?.click());
    expect(onCreate).toHaveBeenCalledOnce();
    expect(onCreate.mock.calls[0]?.[0].assets).toEqual([
      { artifactId: "cmartifact000000000000001", mimeType: "image/png", order: 0 },
    ]);
  });

  it("accepts files dropped on the zone, including a video", async () => {
    await renderSheet();
    await dropFiles([file("clip.mp4", "video/mp4", 5 * 1024 * 1024)]);
    expect(uploads).toHaveLength(1);
    await act(async () =>
      uploads[0]?.resolve(result({ kind: "video", mimeType: "video/mp4", name: "clip.mp4" })),
    );
    await typeCaption("legenda");
    await act(async () => button("Save")?.click());
    expect(onCreate.mock.calls[0]?.[0].assets[0]).toMatchObject({ mimeType: "video/mp4" });
  });

  it("rejects wrong types and oversized files before uploading", async () => {
    await renderSheet();
    await pickFiles([file("doc.pdf", "application/pdf")]);
    expect(uploads).toHaveLength(0);
    expect(document.body.textContent).toContain("doc.pdf: use a JPEG or PNG image");

    await pickFiles([file("big.png", "image/png", 8 * 1024 * 1024 + 1)]);
    expect(uploads).toHaveLength(0);
    expect(document.body.textContent).toContain("big.png: images can be at most 8 MB.");

    await pickFiles([file("huge.mp4", "video/mp4", 100 * 1024 * 1024 + 1)]);
    expect(uploads).toHaveLength(0);
    expect(document.body.textContent).toContain("huge.mp4: videos can be at most 100 MB.");
  });

  it("keeps a video as the only media item", async () => {
    await renderSheet();
    await pickFiles([file("a.png", "image/png")]);
    await pickFiles([file("b.mp4", "video/mp4")]);
    expect(uploads).toHaveLength(1);
    expect(document.body.textContent).toContain("A video has to be the only media in a post.");
  });

  it("cancels an in-flight upload and removes finished files", async () => {
    await renderSheet();
    await pickFiles([file("a.png", "image/png"), file("b.jpg", "image/jpeg")]);
    expect(uploads).toHaveLength(2);

    await act(async () => button("Cancel upload of a.png")?.click());
    expect(uploads[0]?.signal?.aborted).toBe(true);
    expect(document.querySelectorAll("li")).toHaveLength(1);

    await act(async () => uploads[1]?.resolve(result({ name: "b.jpg" })));
    await act(async () => button("Remove b.jpg")?.click());
    expect(document.querySelectorAll("li")).toHaveLength(0);
  });

  it("shows a failed upload with its reason and does not save it", async () => {
    await renderSheet();
    await pickFiles([file("a.png", "image/png")]);
    await act(async () => uploads[0]?.reject(new Error("http-500")));
    expect(document.body.textContent).toContain("Upload failed. Try again.");

    await typeCaption("legenda");
    await act(async () => button("Save")?.click());
    expect(onCreate.mock.calls[0]?.[0].assets).toEqual([]);
  });

  it("keeps the pasted link as a fallback", async () => {
    await renderSheet();
    const input = document.getElementById("post-asset-url") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "https://cdn.example.com/a.png");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Add media")?.click());
    await typeCaption("legenda");
    await act(async () => button("Save")?.click());
    expect(onCreate.mock.calls[0]?.[0].assets).toEqual([
      { url: "https://cdn.example.com/a.png", mimeType: "image/png", order: 0 },
    ]);
  });
});
