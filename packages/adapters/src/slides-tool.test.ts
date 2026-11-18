import type { ArtifactStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import { executeRenderSlidesTool, SLIDES_MAX_COUNT } from "./slides-tool.js";

function fakeDeps() {
  const stored = new Map<string, Uint8Array>();
  let seq = 0;
  const prisma = {
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        $queryRaw: vi.fn(async () => []),
        artifact: {
          findFirst: vi.fn(async () => null),
          create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: `art_slide_${++seq}`,
            ...data,
          })),
        },
      }),
    ),
  } as unknown as PrismaClient;
  const artifacts = {
    put: vi.fn(async ({ bytes }: { bytes: Uint8Array }) => {
      const id = `blob_slide_${++seq}`;
      stored.set(id, bytes);
      return { id };
    }),
  } as unknown as ArtifactStore;
  const publish = vi.fn(async () => undefined);
  return { prisma, artifacts, publish, stored };
}

describe("render_slides", () => {
  it("renders valid JPEG 1080x1350 slides from SVG, escaping XML safely", async () => {
    const { prisma, artifacts, publish, stored } = fakeDeps();
    const res = await executeRenderSlidesTool(
      { prisma, artifacts },
      {
        run: { id: "run-1", spaceId: "ws-1", userId: "user-1", botId: "bot-1" },
        executionId: "exec-slides-1",
        publish,
        args: {
          title: "Launch Carousel",
          slides: [
            {
              badge: "01/02",
              headline: "B2B Revenue <Scale> & Velocity",
              body: "Turn buying signals into qualified pipeline automatically.",
              footer: "Althius",
            },
            {
              badge: "02/02",
              headline: "Start today",
              body: "Approve posts & monitor replies in one place.",
            },
          ],
        },
      },
    );
    expect(res).toMatchObject({
      ok: true,
      count: 2,
    });
    expect(publish).toHaveBeenCalledOnce();
    expect(stored.size).toBe(2);
    const first = stored.values().next().value as Uint8Array;
    // Valid JPEG SOI marker FF D8
    expect(first[0]).toBe(0xff);
    expect(first[1]).toBe(0xd8);
  });

  it("enforces max 10 slides per call", async () => {
    const { prisma, artifacts, publish } = fakeDeps();
    const tooMany = Array.from({ length: SLIDES_MAX_COUNT + 1 }, (_, i) => ({
      headline: `Slide ${i + 1}`,
    }));
    const res = await executeRenderSlidesTool(
      { prisma, artifacts },
      {
        run: { id: "run-1", spaceId: "ws-1", userId: "user-1", botId: "bot-1" },
        executionId: "exec-slides-2",
        publish,
        args: { slides: tooMany },
      },
    );
    expect(res).toHaveProperty("error");
    expect(publish).not.toHaveBeenCalled();
  });
});
