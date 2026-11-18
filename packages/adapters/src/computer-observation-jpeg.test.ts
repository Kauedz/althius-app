import { createLogger, createTestSink, installLogger } from "@althius/logging";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import {
  isComputerObservationJpegEnabled,
  MAX_OBSERVATION_FRAME_BYTES,
  prepareModelObservation,
  resolveComputerJpegQuality,
  resolveComputerMaxWidth,
  scaleActionsToNativeScreen,
} from "./computer-observation-jpeg.js";
import { computerObservation } from "./computer-support.js";

afterEach(() => {
  delete process.env.COMPUTER_OBSERVATION_JPEG_ENABLED;
  delete process.env.COMPUTER_OBSERVATION_JPEG_QUALITY;
  delete process.env.COMPUTER_OBSERVATION_MAX_WIDTH;
  installLogger(createLogger({ service: "test", level: "off", sinks: [] }));
});

async function makeSyntheticPng(width: number, height: number, smallText = false) {
  const textOverlay = smallText
    ? `<text x="20" y="40" font-family="DejaVu Sans, sans-serif" font-size="10" fill="#111111">Invoice #4821 — Q3 Total: $12,450.00</text>`
    : `<rect x="400" y="200" width="600" height="400" fill="#2563eb"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="#f8fafc"/>
    ${textOverlay}
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

describe("computer-observation-jpeg (F2)", () => {
  it("defaults env flags off and parses quality and max width safely", () => {
    expect(isComputerObservationJpegEnabled()).toBe(false);
    expect(resolveComputerJpegQuality()).toBe(85);
    expect(resolveComputerMaxWidth()).toBe(1280);

    process.env.COMPUTER_OBSERVATION_JPEG_ENABLED = "true";
    process.env.COMPUTER_OBSERVATION_JPEG_QUALITY = "90";
    process.env.COMPUTER_OBSERVATION_MAX_WIDTH = "1024";
    expect(isComputerObservationJpegEnabled()).toBe(true);
    expect(resolveComputerJpegQuality()).toBe(90);
    expect(resolveComputerMaxWidth()).toBe(1024);
  });

  it("returns original observation byte-for-byte when flag is off", async () => {
    const png = await makeSyntheticPng(1920, 1080);
    const original = computerObservation(new Uint8Array(png), {
      mimeType: "image/png",
      width: 1920,
      height: 1080,
      cursor: { x: 960, y: 540 },
    });
    const prepared = await prepareModelObservation(original, { enabled: false });
    expect(prepared.observation).toBe(original);
    expect(prepared.observation.mimeType).toBe("image/png");
    expect(prepared.scale).toBeUndefined();
  });

  it("converts wide PNG to JPEG q85, resizes proportionally to maxWidth, preserves original frameId, and logs byte reduction", async () => {
    const sink = createTestSink();
    installLogger(createLogger({ service: "test", level: "info", sinks: [sink] }));

    const png = await makeSyntheticPng(1920, 1080, true);
    const original = computerObservation(new Uint8Array(png), {
      mimeType: "image/png",
      width: 1920,
      height: 1080,
      cursor: { x: 960, y: 540 },
    });

    const prepared = await prepareModelObservation(original, {
      enabled: true,
      quality: 85,
      maxWidth: 1280,
    });
    expect(prepared.observation.mimeType).toBe("image/jpeg");
    expect(prepared.observation.frameId).toBe(original.frameId);
    expect(prepared.observation.width).toBe(1280);
    expect(prepared.observation.height).toBe(720);
    expect(prepared.observation.cursor).toEqual({ x: 640, y: 360 });
    expect(prepared.afterBytes).toBeLessThanOrEqual(prepared.beforeBytes);
    expect(prepared.afterBytes).toBeLessThan(MAX_OBSERVATION_FRAME_BYTES);
    expect(prepared.scale).toEqual({
      nativeWidth: 1920,
      nativeHeight: 1080,
      modelWidth: 1280,
      modelHeight: 720,
    });

    // Reverse-map pointer click from scaled 1280x720 back to native 1920x1080
    const mapped = scaleActionsToNativeScreen(
      [
        { kind: "pointer", type: "click", button: "left", x: 640, y: 360 },
        { kind: "scroll", direction: "down", x: 320, y: 180 },
      ],
      prepared.scale,
    );
    expect(mapped[0]).toMatchObject({ x: 960, y: 540 });
    expect(mapped[1]).toMatchObject({ x: 480, y: 270 });

    const metric = sink.events.find((e) => e.message === "computer.frame_bytes");
    expect(metric).toBeDefined();
  });

  it("keeps PNG when preservePng (crop/zoom) is true and falls back cleanly on corrupt image bytes", async () => {
    const png = await makeSyntheticPng(800, 600);
    const cropObs = computerObservation(new Uint8Array(png), {
      mimeType: "image/png",
      width: 800,
      height: 600,
    });
    const kept = await prepareModelObservation(cropObs, { enabled: true, preservePng: true });
    expect(kept.observation.mimeType).toBe("image/png");
    expect(kept.observation).toBe(cropObs);

    const corruptObs = computerObservation(new Uint8Array([1, 2, 3, 4]), {
      mimeType: "image/png",
      width: 800,
      height: 600,
    });
    const fallback = await prepareModelObservation(corruptObs, { enabled: true });
    expect(fallback.observation).toBe(corruptObs);
    expect(fallback.observation.mimeType).toBe("image/png");
  });
});
