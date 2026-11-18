import type { ConnectorTool } from "@althius/adapter-kit";
import type { MessageBlock } from "@althius/contracts";
import { ATTACHMENT_MAX_BYTES } from "@althius/contracts";
import { sanitizeSvgString } from "@althius/core";
import * as z from "zod";
import type { ExecutorDeps } from "./executor-deps.js";
import { attachWorkspaceFileToThread } from "./thread-artifacts.js";

export const SLIDES_MAX_COUNT = 10;
const SLIDE_ASPECT_DIMENSIONS = {
  "4:5": { width: 1080, height: 1350 },
  "1:1": { width: 1080, height: 1080 },
  "16:9": { width: 1280, height: 720 },
} as const;

const SAFE_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const SlideSchema = z.object({
  headline: z.string().trim().min(1).max(160),
  body: z.string().trim().max(600).optional(),
  badge: z.string().trim().max(48).optional(),
  footer: z.string().trim().max(80).optional(),
  align: z.enum(["left", "center"]).optional(),
  background: z.string().trim().optional(),
  foreground: z.string().trim().optional(),
  accent: z.string().trim().optional(),
});

const RenderSlidesArgsSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  aspectRatio: z.enum(["4:5", "1:1", "16:9"]).optional(),
  slides: z.array(SlideSchema).min(1).max(SLIDES_MAX_COUNT),
});

export const RENDER_SLIDES_TOOL_DEFINITION: ConnectorTool = {
  name: "render_slides",
  description:
    "Render 1 to 10 branded social-ready JPEG slides (default 1080x1350 4:5 portrait) from structured text and palette using SVG -> Sharp without starting a browser, and attach them to the chat.",
  inputSchema: z.toJSONSchema(RenderSlidesArgsSchema, { io: "input" }),
};

export function escapeSvgXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function safeHex(candidate: string | undefined, fallback: string): string {
  return candidate && SAFE_COLOR.test(candidate) ? candidate : fallback;
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.replace(/\r/g, "").split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function renderSlideSvg(
  slide: z.infer<typeof SlideSchema>,
  dims: { width: number; height: number },
  index: number,
  total: number,
): string {
  const bg = safeHex(slide.background, "#111111");
  const fg = safeHex(slide.foreground, "#fafafa");
  const accent = safeHex(slide.accent, "#a3a3a3");
  const centered = slide.align === "center";
  const padX = 96;
  const anchor = centered ? "middle" : "start";
  const textX = centered ? Math.round(dims.width / 2) : padX;

  const badge =
    slide.badge ?? `${String(index + 1).padStart(2, "0")}/${String(total).padStart(2, "0")}`;
  const headlineLines = wrapText(slide.headline, centered ? 22 : 24, 4);
  const bodyLines = slide.body ? wrapText(slide.body, centered ? 34 : 38, 7) : [];

  const headlineFontSize = dims.height >= 1200 ? 64 : 52;
  const headlineLineHeight = Math.round(headlineFontSize * 1.18);
  const bodyFontSize = dims.height >= 1200 ? 34 : 28;
  const bodyLineHeight = Math.round(bodyFontSize * 1.38);

  const headlineStartY = Math.round(dims.height * 0.3);
  const bodyStartY = headlineStartY + headlineLines.length * headlineLineHeight + 48;
  const footerY = dims.height - 88;

  const headlineTspans = headlineLines
    .map(
      (line, lineIdx) =>
        `<tspan x="${textX}" dy="${lineIdx === 0 ? 0 : headlineLineHeight}">${escapeSvgXml(line)}</tspan>`,
    )
    .join("");
  const bodyTspans = bodyLines
    .map(
      (line, lineIdx) =>
        `<tspan x="${textX}" dy="${lineIdx === 0 ? 0 : bodyLineHeight}">${escapeSvgXml(line)}</tspan>`,
    )
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.width}" height="${dims.height}" viewBox="0 0 ${dims.width} ${dims.height}">`,
    `<rect width="100%" height="100%" fill="${bg}" />`,
    `<line x1="${padX}" y1="96" x2="${dims.width - padX}" y2="96" stroke="${accent}" stroke-opacity="0.35" stroke-width="2" />`,
    `<text x="${textX}" y="156" text-anchor="${anchor}" fill="${accent}" font-family="DejaVu Sans, sans-serif" font-size="24" font-weight="600" letter-spacing="2">${escapeSvgXml(badge.toUpperCase())}</text>`,
    `<text x="${textX}" y="${headlineStartY}" text-anchor="${anchor}" fill="${fg}" font-family="DejaVu Sans, sans-serif" font-size="${headlineFontSize}" font-weight="700">${headlineTspans}</text>`,
    bodyTspans
      ? `<text x="${textX}" y="${bodyStartY}" text-anchor="${anchor}" fill="${fg}" fill-opacity="0.86" font-family="DejaVu Sans, sans-serif" font-size="${bodyFontSize}" font-weight="400">${bodyTspans}</text>`
      : "",
    slide.footer
      ? `<text x="${textX}" y="${footerY}" text-anchor="${anchor}" fill="${accent}" font-family="DejaVu Sans, sans-serif" font-size="22" font-weight="500">${escapeSvgXml(slide.footer)}</text>`
      : "",
    `</svg>`,
  ].join("");
}

function slugTitle(raw: string | undefined): string {
  const clean = (raw ?? "slides")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return clean || "slides";
}

export async function executeRenderSlidesTool(
  deps: Pick<ExecutorDeps, "prisma" | "artifacts" | "maxUploadSizeBytes">,
  input: {
    run: { id: string; spaceId: string; userId: string; botId: string };
    groupId?: string | undefined;
    executionId: string;
    args: Record<string, unknown>;
    publish: (blocks: Array<Extract<MessageBlock, { kind: "image" | "file" }>>) => Promise<void>;
  },
) {
  if (!deps.artifacts) return { error: "Artifact storage is unavailable." };
  const validated = RenderSlidesArgsSchema.safeParse(input.args);
  if (!validated.success) {
    return {
      error:
        validated.error.issues.map((issue) => issue.message).join("; ") || "Invalid slides input",
    };
  }
  const sharp = (await import("sharp")).default;
  const dims = SLIDE_ASPECT_DIMENSIONS[validated.data.aspectRatio ?? "4:5"];
  const prefix = slugTitle(validated.data.title);
  const maxBytes = deps.maxUploadSizeBytes ?? ATTACHMENT_MAX_BYTES;
  const blocks: Array<Extract<MessageBlock, { kind: "image" | "file" }>> = [];
  const results: Array<{
    index: number;
    artifactId: string;
    fileName: string;
    width: number;
    height: number;
    bytes: number;
  }> = [];

  for (const [index, slide] of validated.data.slides.entries()) {
    const svg = sanitizeSvgString(renderSlideSvg(slide, dims, index, validated.data.slides.length));
    const jpegBuffer = await sharp(Buffer.from(svg, "utf8"))
      .jpeg({ quality: 90, mozjpeg: false })
      .toBuffer();
    const bytes = new Uint8Array(jpegBuffer);
    if (bytes.byteLength > maxBytes) {
      return { error: `Slide ${index + 1} (${bytes.byteLength} bytes) exceeds size limit.` };
    }
    const fileName = `${prefix}-slide-${String(index + 1).padStart(2, "0")}.jpg`;
    const attached = await attachWorkspaceFileToThread(
      { prisma: deps.prisma, artifacts: deps.artifacts, maxUploadSizeBytes: maxBytes },
      {
        spaceId: input.run.spaceId,
        userId: input.run.userId,
        botId: input.run.botId,
        groupId: input.groupId,
        runId: input.run.id,
        filePath: fileName,
        bytes,
        operationId: `${input.executionId}:${index + 1}`,
        name: fileName,
        description: slide.headline,
      },
    );
    blocks.push(attached.block);
    results.push({
      index: index + 1,
      artifactId: attached.artifactId,
      fileName,
      width: dims.width,
      height: dims.height,
      bytes: bytes.byteLength,
    });
  }

  await input.publish(blocks);
  return {
    ok: true,
    count: results.length,
    aspectRatio: validated.data.aspectRatio ?? "4:5",
    slides: results,
  };
}
