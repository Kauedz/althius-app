import type { ComputerAction, ComputerObservation } from "@althius/adapter-kit";
import { getLogger } from "@althius/logging";
import { clampRounded } from "./computer-support.js";

export const DEFAULT_COMPUTER_JPEG_QUALITY = 85;
export const DEFAULT_COMPUTER_MAX_WIDTH = 1280;
export const MAX_OBSERVATION_FRAME_BYTES = 8 * 1024 * 1024;

export interface ScreenCoordinateScale {
  nativeWidth: number;
  nativeHeight: number;
  modelWidth: number;
  modelHeight: number;
}

export interface PreparedModelObservation {
  observation: ComputerObservation;
  scale?: ScreenCoordinateScale;
  beforeBytes: number;
  afterBytes: number;
}

export function isComputerObservationJpegEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.COMPUTER_OBSERVATION_JPEG_ENABLED === "true";
}

export function resolveComputerJpegQuality(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.COMPUTER_OBSERVATION_JPEG_QUALITY);
  if (!Number.isFinite(raw) || raw < 1 || raw > 100) {
    return DEFAULT_COMPUTER_JPEG_QUALITY;
  }
  return Math.round(raw);
}

export function resolveComputerMaxWidth(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.COMPUTER_OBSERVATION_MAX_WIDTH);
  if (!Number.isFinite(raw) || raw < 160) {
    return DEFAULT_COMPUTER_MAX_WIDTH;
  }
  return Math.round(raw);
}

/**
 * Converts a raw PNG computer observation to JPEG for model inspection while keeping the
 * original PNG `frameId` hash (dedupe untouched), scaling cursor coordinates proportionally,
 * and falling back cleanly to PNG if conversion fails or exceeds 8 MB.
 */
export async function prepareModelObservation(
  observation: ComputerObservation,
  options?: {
    enabled?: boolean;
    preservePng?: boolean;
    quality?: number;
    maxWidth?: number;
  },
): Promise<PreparedModelObservation> {
  const beforeBytes = observation.image.byteLength;
  const enabled = options?.enabled ?? isComputerObservationJpegEnabled();

  if (!enabled || options?.preservePng || observation.mimeType !== "image/png") {
    return {
      observation,
      scale: undefined,
      beforeBytes,
      afterBytes: beforeBytes,
    };
  }

  const quality = options?.quality ?? resolveComputerJpegQuality();
  const maxWidth = options?.maxWidth ?? resolveComputerMaxWidth();

  try {
    const { default: sharp } = await import("sharp");
    let pipeline = sharp(Buffer.from(observation.image));
    const shouldResize = observation.width > maxWidth && maxWidth > 0;
    if (shouldResize) {
      pipeline = pipeline.resize({ width: maxWidth, withoutEnlargement: true });
    }
    const { data, info } = await pipeline
      .jpeg({ quality, mozjpeg: false })
      .toBuffer({ resolveWithObject: true });

    if (data.byteLength > MAX_OBSERVATION_FRAME_BYTES) {
      getLogger().warn("computer.observation.jpeg_fallback", {
        reason: "converted_exceeds_max_bytes",
        beforeBytes,
        afterBytes: data.byteLength,
        maxBytes: MAX_OBSERVATION_FRAME_BYTES,
      });
      return { observation, scale: undefined, beforeBytes, afterBytes: beforeBytes };
    }

    const modelWidth = info.width || observation.width;
    const modelHeight = info.height || observation.height;
    const resized = modelWidth !== observation.width || modelHeight !== observation.height;
    const scale: ScreenCoordinateScale | undefined = resized
      ? {
          nativeWidth: observation.width,
          nativeHeight: observation.height,
          modelWidth,
          modelHeight,
        }
      : undefined;

    const scaledCursor =
      observation.cursor && scale
        ? {
            x: clampRounded(
              (observation.cursor.x * scale.modelWidth) / scale.nativeWidth,
              0,
              Math.max(0, scale.modelWidth - 1),
            ),
            y: clampRounded(
              (observation.cursor.y * scale.modelHeight) / scale.nativeHeight,
              0,
              Math.max(0, scale.modelHeight - 1),
            ),
          }
        : observation.cursor;

    const converted: ComputerObservation = {
      ...observation,
      image: new Uint8Array(data),
      mimeType: "image/jpeg",
      width: modelWidth,
      height: modelHeight,
      ...(scaledCursor ? { cursor: scaledCursor } : {}),
    };

    getLogger().info("computer.frame_bytes", {
      beforeBytes,
      afterBytes: converted.image.byteLength,
      beforeMime: observation.mimeType,
      afterMime: converted.mimeType,
      nativeWidth: observation.width,
      nativeHeight: observation.height,
      modelWidth,
      modelHeight,
    });

    return {
      observation: converted,
      scale,
      beforeBytes,
      afterBytes: converted.image.byteLength,
    };
  } catch (error) {
    getLogger().warn("computer.observation.jpeg_fallback", {
      reason: error instanceof Error ? error.message : String(error),
      beforeBytes,
    });
    return {
      observation,
      scale: undefined,
      beforeBytes,
      afterBytes: beforeBytes,
    };
  }
}

/** Maps coordinates from the scaled model observation back to the native computer screen. */
export function scaleActionsToNativeScreen(
  actions: readonly ComputerAction[],
  scale?: ScreenCoordinateScale,
): ComputerAction[] {
  if (
    !scale ||
    scale.modelWidth <= 0 ||
    scale.modelHeight <= 0 ||
    (scale.nativeWidth === scale.modelWidth && scale.nativeHeight === scale.modelHeight)
  ) {
    return [...actions];
  }

  const mapX = (x: number) =>
    clampRounded((x * scale.nativeWidth) / scale.modelWidth, 0, Math.max(0, scale.nativeWidth - 1));
  const mapY = (y: number) =>
    clampRounded(
      (y * scale.nativeHeight) / scale.modelHeight,
      0,
      Math.max(0, scale.nativeHeight - 1),
    );

  return actions.map((action) => {
    if (action.kind === "pointer") {
      return { ...action, x: mapX(action.x), y: mapY(action.y) };
    }
    if (action.kind === "scroll" && action.x !== undefined && action.y !== undefined) {
      return { ...action, x: mapX(action.x), y: mapY(action.y) };
    }
    return action;
  });
}
