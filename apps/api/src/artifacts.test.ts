import { deflateSync } from "node:zlib";
import type { ArtifactStore } from "@althius/adapter-kit";
import type { Actor } from "@althius/contracts";
import { signArtifactDownloadUrl } from "@althius/core/node/artifact-url";
import type { PrismaClient } from "@althius/db";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import {
  ArtifactListCursorError,
  createOwnedArtifact,
  deleteArtifactFamily,
  listSpaceArtifacts,
  mountArtifactDownloadRoute,
  previewSpaceArtifactTable,
  resolveGroupSendAttachments,
  resolveSendAttachments,
  storeInboundAttachment,
} from "./artifacts.js";

const actor: Actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "owner@example.com",
  isDeploymentOwner: false,
};

function listRow(id: string, familyId: string, createdAt = "2026-09-01T00:00:00.000Z") {
  return {
    id,
    familyId,
    botId: "bot-1",
    groupId: null,
    runId: null,
    name: familyId,
    description: null,
    mimeType: "text/markdown",
    size: 12,
    version: 1,
    createdAt: new Date(createdAt),
    versionCount: 1,
  };
}

function cursor(input: { createdAt: string; id: string; botId: string | null; asOf?: string }) {
  return `v1.${Buffer.from(
    JSON.stringify({
      createdAt: input.createdAt,
      id: input.id,
      botId: input.botId,
      asOf: input.asOf ?? "2026-09-20T00:00:00.000Z",
    }),
    "utf8",
  ).toString("base64url")}`;
}

function statement(query: { strings: string[] }) {
  return query.strings.join(" ");
}

function scopedClause(query: { strings: string[] }) {
  const text = statement(query);
  return text.slice(text.indexOf("WITH scoped"), text.indexOf("latest AS"));
}

describe("listSpaceArtifacts", () => {
  it("pages families in the database instead of slicing a fixed newest-row snapshot", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-20T12:00:00.000Z"));
    try {
      const queryRaw = vi
        .fn()
        .mockResolvedValue([
          listRow("version-a", "family-a"),
          listRow("version-b", "family-b"),
          listRow("version-c", "family-c"),
        ]);
      const page = await listSpaceArtifacts(
        {
          prisma: { artifact: { findFirst: vi.fn() }, $queryRaw: queryRaw } as unknown as Pick<
            PrismaClient,
            "artifact" | "$queryRaw"
          >,
        },
        actor,
        { limit: 2 },
      );

      const sql = queryRaw.mock.calls[0]?.[0] as { strings: string[]; values: unknown[] };
      const text = statement(sql);
      expect(text).toContain("DISTINCT ON");
      expect(text).toContain("LIMIT");
      expect(text).not.toMatch(/\b500\b/);
      expect(scopedClause(sql)).toContain('"createdAt" <=');
      expect(sql.values).toContain(3);
      expect(sql.values).toContainEqual(new Date("2026-09-20T12:00:00.000Z"));
      expect(page.items.map((item) => item.id)).toEqual(["family-a", "family-b"]);
      expect(page.nextCursor).toBe(
        cursor({
          createdAt: "2026-09-01T00:00:00.000Z",
          id: "version-b",
          botId: null,
          asOf: "2026-09-20T12:00:00.000Z",
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps an unseen family on a later page when it gains a version after page one", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-20T12:00:00.000Z"));
    try {
      const queryRaw = vi
        .fn()
        .mockResolvedValueOnce([
          listRow("version-a", "family-a", "2026-09-03T00:00:00.000Z"),
          listRow("version-b", "family-b", "2026-09-02T00:00:00.000Z"),
          listRow("version-c", "family-c", "2026-09-01T00:00:00.000Z"),
        ])
        .mockResolvedValueOnce([listRow("version-c", "family-c", "2026-09-01T00:00:00.000Z")]);
      const deps = {
        prisma: { artifact: { findFirst: vi.fn() }, $queryRaw: queryRaw } as unknown as Pick<
          PrismaClient,
          "artifact" | "$queryRaw"
        >,
      };
      const first = await listSpaceArtifacts(deps, actor, { limit: 2 });
      vi.setSystemTime(new Date("2026-09-21T12:00:00.000Z"));
      const second = await listSpaceArtifacts(deps, actor, {
        cursor: first.nextCursor ?? undefined,
        limit: 2,
      });

      const continuation = queryRaw.mock.calls[1]?.[0] as { strings: string[]; values: unknown[] };
      expect(scopedClause(continuation)).toContain('"createdAt" <=');
      expect(continuation.values).toContainEqual(new Date("2026-09-20T12:00:00.000Z"));
      expect(continuation.values).not.toContainEqual(new Date("2026-09-21T12:00:00.000Z"));
      expect(continuation.values).toContain("version-b");
      expect(second.items.map((item) => item.id)).toEqual(["family-c"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects a cursor that has no version snapshot", async () => {
    const legacy = `v1.${Buffer.from(
      JSON.stringify({
        createdAt: "2026-08-01T00:00:00.000Z",
        id: "version-b",
        botId: null,
      }),
      "utf8",
    ).toString("base64url")}`;
    const queryRaw = vi.fn();
    await expect(
      listSpaceArtifacts(
        {
          prisma: { artifact: { findFirst: vi.fn() }, $queryRaw: queryRaw } as unknown as Pick<
            PrismaClient,
            "artifact" | "$queryRaw"
          >,
        },
        actor,
        { cursor: legacy, limit: 2 },
      ),
    ).rejects.toBeInstanceOf(ArtifactListCursorError);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("keeps paging from a cursor whose row was deleted", async () => {
    const pageCursor = cursor({
      createdAt: "2026-08-01T00:00:00.000Z",
      id: "version-b",
      botId: null,
    });
    const findFirst = vi.fn();
    const queryRaw = vi.fn().mockResolvedValue([]);
    await listSpaceArtifacts(
      {
        prisma: { artifact: { findFirst }, $queryRaw: queryRaw } as unknown as Pick<
          PrismaClient,
          "artifact" | "$queryRaw"
        >,
      },
      actor,
      { cursor: pageCursor, limit: 2 },
    );

    expect(findFirst).not.toHaveBeenCalled();
    const sql = queryRaw.mock.calls[0]?.[0] as { strings: string[]; values: unknown[] };
    expect(statement(sql)).toContain('latest."createdAt", latest.id');
    expect(scopedClause(sql)).toContain('"createdAt" <=');
    expect(sql.values).toContainEqual(new Date("2026-08-01T00:00:00.000Z"));
    expect(sql.values).toContainEqual(new Date("2026-09-20T00:00:00.000Z"));
    expect(sql.values).toContain("version-b");
  });

  it("rejects a cursor from a different bot filter instead of replaying the first page", async () => {
    const queryRaw = vi.fn();
    await expect(
      listSpaceArtifacts(
        {
          prisma: { artifact: { findFirst: vi.fn() }, $queryRaw: queryRaw } as unknown as Pick<
            PrismaClient,
            "artifact" | "$queryRaw"
          >,
        },
        actor,
        {
          botId: "bot-2",
          cursor: cursor({
            createdAt: "2026-08-01T00:00:00.000Z",
            id: "version-b",
            botId: "bot-1",
          }),
        },
      ),
    ).rejects.toBeInstanceOf(ArtifactListCursorError);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("applies a bot-scoped cursor with that bot filter", async () => {
    const queryRaw = vi.fn().mockResolvedValue([]);
    const pageCursor = cursor({
      createdAt: "2026-08-01T00:00:00.000Z",
      id: "version-b",
      botId: "bot-1",
    });
    await listSpaceArtifacts(
      {
        prisma: { artifact: { findFirst: vi.fn() }, $queryRaw: queryRaw } as unknown as Pick<
          PrismaClient,
          "artifact" | "$queryRaw"
        >,
      },
      actor,
      { botId: "bot-1", cursor: pageCursor, limit: 2 },
    );

    const sql = queryRaw.mock.calls[0]?.[0] as { strings: string[]; values: unknown[] };
    const text = sql.strings.join(" ");
    expect(text).toContain('"botId"');
    expect(text).not.toContain('"botId" IS NULL');
    expect(sql.values).toContain("bot-1");
    expect(sql.values).toContain("version-b");
  });
});

describe("deleteArtifactFamily", () => {
  function familyClient(listings: Array<Array<{ id: string; storageKey: string; botId: string }>>) {
    const calls: string[] = [];
    let read = 0;
    let rootChecks = 0;
    const deferRootDeletes = { count: 0 };
    const prisma = {
      artifact: {
        findFirst: vi.fn(async () => ({ id: "root", rootArtifactId: null, botId: "bot-1" })),
        findMany: vi.fn(async () => {
          const page = listings[Math.min(read, listings.length - 1)] ?? [];
          read += 1;
          return page;
        }),
        delete: vi.fn(async ({ where }: { where: { id: string } }) => {
          calls.push(`delete:${where.id}`);
        }),
      },
      $transaction: vi.fn(async (run: (tx: unknown) => Promise<void>) => {
        await run({
          $queryRaw: vi.fn(async () => [{ id: "root" }]),
          artifact: {
            findFirst: vi.fn(async () => {
              rootChecks += 1;
              return rootChecks <= deferRootDeletes.count ? { id: "v2" } : null;
            }),
            delete: vi.fn(async ({ where }: { where: { id: string } }) => {
              calls.push(`delete:${where.id}`);
            }),
          },
        });
      }),
    };
    return { calls, deferRootDeletes, prisma: prisma as unknown as PrismaClient };
  }

  it("removes each blob before its row and versions before the root", async () => {
    const client = familyClient([
      [
        { id: "root", storageKey: "blob-root", botId: "bot-1" },
        { id: "v2", storageKey: "blob-v2", botId: "bot-1" },
      ],
      [{ id: "root", storageKey: "blob-root", botId: "bot-1" }],
      [],
    ]);
    const remove = vi.fn(async (id: string) => {
      client.calls.push(`remove:${id}`);
    });

    await expect(
      deleteArtifactFamily(
        {
          prisma: client.prisma,
          artifacts: { remove } as unknown as ArtifactStore,
        },
        actor,
        { familyId: "root" },
      ),
    ).resolves.toEqual({ ok: true });

    expect(client.calls).toEqual([
      "remove:blob-v2",
      "delete:v2",
      "remove:blob-root",
      "delete:root",
    ]);
  });

  it("leaves the row in place when blob removal fails", async () => {
    const client = familyClient([[{ id: "root", storageKey: "blob-root", botId: "bot-1" }]]);
    const remove = vi.fn(async () => {
      throw new Error("storage down");
    });

    await expect(
      deleteArtifactFamily(
        {
          prisma: client.prisma,
          artifacts: { remove } as unknown as ArtifactStore,
        },
        actor,
        { familyId: "root" },
      ),
    ).rejects.toThrow("storage down");
    expect(client.calls).toEqual([]);
  });

  it("does not remove the root blob when a version appears before the root is deleted", async () => {
    const client = familyClient([
      [{ id: "root", storageKey: "blob-root", botId: "bot-1" }],
      [
        { id: "root", storageKey: "blob-root", botId: "bot-1" },
        { id: "v2", storageKey: "blob-v2", botId: "bot-1" },
      ],
      [{ id: "root", storageKey: "blob-root", botId: "bot-1" }],
      [],
    ]);
    client.deferRootDeletes.count = 1;
    const remove = vi.fn(async (id: string) => {
      client.calls.push(`remove:${id}`);
    });

    await deleteArtifactFamily(
      {
        prisma: client.prisma,
        artifacts: { remove } as unknown as ArtifactStore,
      },
      actor,
      { familyId: "root" },
    );

    expect(client.calls).toEqual([
      "remove:blob-v2",
      "delete:v2",
      "remove:blob-root",
      "delete:root",
    ]);
  });

  it("finishes a retry when the blob was already removed", async () => {
    const client = familyClient([[{ id: "root", storageKey: "blob-root", botId: "bot-1" }]]);
    const remove = vi.fn(async (id: string) => {
      client.calls.push(`remove:${id}`);
      const missing = new Error("missing");
      Object.assign(missing, { code: "ENOENT" });
      throw missing;
    });

    await expect(
      deleteArtifactFamily(
        {
          prisma: client.prisma,
          artifacts: { remove } as unknown as ArtifactStore,
        },
        actor,
        { familyId: "root" },
      ),
    ).resolves.toEqual({ ok: true });
    expect(client.calls).toEqual(["remove:blob-root", "delete:root"]);
  });
});

describe("configured artifact upload limit", () => {
  it.each([
    ["song.mp3", "audio/mp3", "audio/mpeg"],
    ["song.wav", "audio/x-wav", "audio/wav"],
    ["song.ogg", "", "audio/ogg"],
    ["song.m4a", "audio/x-m4a", "audio/mp4"],
    ["song.m4a", "audio/aac", "audio/mp4"],
    [
      "proposal.docx",
      "application/octet-stream",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    [
      "slides.pptx",
      "application/zip",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ],
    ["logo.svg", "text/xml", "image/svg+xml"],
  ])("normalizes %s uploads before validation/storage", async (name, mimeType, expected) => {
    const reachedStorage = new Error("reached storage");
    const put = vi.fn().mockRejectedValue(reachedStorage);
    const deps = { prisma: {} as PrismaClient, artifacts: { put } as unknown as ArtifactStore };
    await expect(
      createOwnedArtifact(deps, actor, {
        botId: "bot-1",
        name,
        mimeType,
        contentBase64:
          expected === "image/svg+xml"
            ? Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>').toString(
                "base64",
              )
            : "YXVkaW8=",
      }),
    ).rejects.toBe(reachedStorage);
    expect(put).toHaveBeenCalledWith(
      expect.objectContaining({ mimeType: expected }),
      expect.anything(),
    );
    put.mockClear();
    await expect(
      createOwnedArtifact(deps, actor, {
        botId: "bot-1",
        name: "song.flac",
        mimeType: "audio/flac",
        contentBase64: "YXVkaW8=",
      }),
    ).rejects.toThrow("Unsupported attachment type");
    expect(put).not.toHaveBeenCalled();
  });

  it("sanitizes malicious SVG uploads before persisting bytes to artifact storage", async () => {
    const reachedStorage = new Error("reached storage");
    const put = vi.fn().mockRejectedValue(reachedStorage);
    const deps = { prisma: {} as PrismaClient, artifacts: { put } as unknown as ArtifactStore };
    const maliciousSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" onload="evil()"><script>alert(1)</script><foreignObject><div/></foreignObject><image href="https://evil.test/x.png"/><rect width="10" height="10"/></svg>';

    await expect(
      createOwnedArtifact(deps, actor, {
        botId: "bot-1",
        name: "bad.svg",
        mimeType: "image/svg+xml",
        contentBase64: Buffer.from(maliciousSvg, "utf8").toString("base64"),
      }),
    ).rejects.toBe(reachedStorage);

    const storedArg = put.mock.calls[0]?.[0] as { bytes: Uint8Array } | undefined;
    expect(storedArg).toBeDefined();
    const saved = new TextDecoder().decode(storedArg?.bytes ?? new Uint8Array());
    expect(saved).not.toMatch(/<script/i);
    expect(saved).not.toMatch(/<foreignObject/i);
    expect(saved).not.toMatch(/onload/i);
    expect(saved).not.toContain("evil.test");
    expect(saved).toContain("<rect");
  });
  it("rejects oversized attachments before storage and accepts uploads above the old cap", async () => {
    const stored = new Error("reached storage");
    const put = vi.fn().mockRejectedValue(stored);
    const deps = {
      prisma: {} as PrismaClient,
      artifacts: { put } as unknown as ArtifactStore,
      maxUploadSizeBytes: 12 * 1024 * 1024,
    };
    const upload = (size: number) =>
      createOwnedArtifact(deps, actor, {
        botId: "bot-1",
        name: "notes.txt",
        mimeType: "text/plain",
        contentBase64: Buffer.alloc(size).toString("base64"),
      });
    await expect(upload(deps.maxUploadSizeBytes + 1)).rejects.toThrow("12 MiB limit");
    expect(put).not.toHaveBeenCalled();
    await expect(upload(deps.maxUploadSizeBytes)).rejects.toBe(stored);
    expect(put).toHaveBeenCalledOnce();
  });
});

describe("storeInboundAttachment", () => {
  const reachedStorage = new Error("reached storage");
  function setup(existing: unknown = null) {
    const put = vi.fn().mockRejectedValue(reachedStorage);
    const findFirst = vi.fn(async () => existing);
    const deps = {
      prisma: { artifact: { findFirst } } as unknown as PrismaClient,
      artifacts: { put } as unknown as ArtifactStore,
      maxUploadSizeBytes: 8,
    };
    const store = (
      attachment: Parameters<typeof storeInboundAttachment>[2]["attachment"],
      downloadDeadline?: number,
    ) =>
      storeInboundAttachment(deps, actor, {
        botId: "bot-1",
        attachment,
        clientNonce: "nonce-1",
        downloadDeadline,
      });
    return { put, store, findFirst };
  }

  it("bounds a stalled download and does not store its late result", async () => {
    vi.useFakeTimers();
    try {
      const { put, store } = setup();
      let finish!: (bytes: Uint8Array) => void;
      const download = new Promise<Uint8Array>((resolve) => {
        finish = resolve;
      });
      const result = store({ name: "a.png", mimeType: "image/png", fetch: () => download });
      const rejected = expect(result).rejects.toThrow("Attachment download timed out");
      await vi.advanceTimersByTimeAsync(2_000);
      await rejected;
      finish(new Uint8Array(3));
      await Promise.resolve();
      expect(put).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not start another download after the shared deadline", async () => {
    const { put, store } = setup();
    const fetch = vi.fn(async () => new Uint8Array(3));
    await expect(
      store({ name: "a.png", mimeType: "image/png", fetch }, Date.now() - 1),
    ).rejects.toThrow("Attachment download timed out");
    expect(fetch).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it("skips the download when the platform reports an oversize file", async () => {
    const { put, store } = setup();
    const fetch = vi.fn(async () => new Uint8Array(4));
    await expect(store({ name: "a.png", mimeType: "image/png", size: 9, fetch })).rejects.toThrow(
      "limit",
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it("rejects unsupported types and oversize downloads before storage", async () => {
    const { put, store } = setup();
    const fetch = vi.fn(async () => new Uint8Array(9));
    await expect(
      store({ name: "a.exe", mimeType: "application/x-msdownload", fetch }),
    ).rejects.toThrow("Unsupported");
    await expect(store({ name: "a.png", mimeType: "image/png", fetch })).rejects.toThrow("limit");
    expect(put).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce(new Uint8Array(8));
    await expect(store({ name: "a.png", mimeType: "image/png", fetch })).rejects.toBe(
      reachedStorage,
    );
  });

  it("reuses the artifact an earlier delivery of the same file stored", async () => {
    const { put, store, findFirst } = setup({
      id: "artifact-1",
      botId: "bot-1",
      groupId: null,
      runId: null,
      name: "a.png",
      description: null,
      mimeType: "image/png",
      size: 3,
      version: 1,
      createdAt: new Date("2026-10-01T00:00:00.000Z"),
    });
    const fetch = vi.fn(async () => new Uint8Array(3));
    await expect(
      store({ name: "a.png", mimeType: "image/png", fetch }, Date.now() - 1),
    ).resolves.toMatchObject({
      id: "artifact-1",
    });
    expect(findFirst).toHaveBeenCalledWith({
      where: { spaceId: actor.spaceId, userId: actor.userId, clientNonce: "nonce-1" },
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });
});

describe("send attachment count", () => {
  it.each(["bot", "group"])("enforces the deployment limit for %s attachments", async (target) => {
    const findMany = vi.fn().mockImplementation(async ({ where }) =>
      where.id.in.map((id: string) => ({
        id,
        name: `${id}.txt`,
        mimeType: "text/plain",
        size: 1,
        storageKey: id,
      })),
    );
    const prisma = { artifact: { findMany } } as unknown as PrismaClient;
    const send = (maxAttachmentsPerMessage: number | undefined, count: number) => {
      const deps = { prisma, maxAttachmentsPerMessage };
      const ids = Array.from({ length: count }, (_, i) => `artifact-${i}`);
      return target === "bot"
        ? resolveSendAttachments(deps, actor, "bot-1", ids)
        : resolveGroupSendAttachments(deps, actor, "group-1", ["bot-1"], ids);
    };
    for (const limit of [undefined, 1, 8, 100]) {
      findMany.mockClear();
      const effective = limit ?? 4;
      await expect(send(limit, effective + 1)).rejects.toThrow(
        `At most ${effective} attachments per message`,
      );
      expect(findMany).not.toHaveBeenCalled();
      await expect(send(limit, effective)).resolves.toMatchObject({ blocks: expect.any(Array) });
      expect(findMany).toHaveBeenCalledOnce();
    }
  });
});

describe("signed artifact download HTTP route", () => {
  it("enforces HMAC validity, handles missing artifacts, and serves GET/HEAD safely", async () => {
    const app = new Hono();
    const signingSecret = "test-signing-secret";
    const row = {
      id: "artifact-1",
      spaceId: "space-1",
      userId: "user-1",
      botId: "bot-1",
      groupId: null,
      storageKey: "spaces/space-1/artifact-1",
      mimeType: "application/pdf",
    };
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      $executeRaw: vi.fn().mockResolvedValue(0),
      artifact: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === "artifact-1" ? row : null,
        ),
      },
    } as unknown as PrismaClient;
    const artifacts = {
      get: vi.fn().mockResolvedValue(new Uint8Array([37, 80, 68, 70])),
    } as unknown as ArtifactStore;

    mountArtifactDownloadRoute(app, { prisma, artifacts, signingSecret });

    expect((await app.request("http://api.example.test/api/artifacts/artifact-1")).status).toBe(
      403,
    );
    expect(
      (await app.request("http://api.example.test/api/artifacts/artifact-1?exp=9999999999&sig=bad"))
        .status,
    ).toBe(403);

    const signedUrl = signArtifactDownloadUrl({
      baseUrl: "http://api.example.test",
      secret: signingSecret,
      artifactId: "artifact-1",
    })!;
    expect(signedUrl).toBeDefined();
    const okGet = await app.request(signedUrl);
    expect(okGet.status).toBe(200);
    expect(okGet.headers.get("content-type")).toBe("application/pdf");
    expect(okGet.headers.get("content-security-policy")).toBe("sandbox");
    expect(okGet.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await okGet.arrayBuffer())).toEqual(new Uint8Array([37, 80, 68, 70]));

    const okHead = await app.request(signedUrl, { method: "HEAD" });
    expect(okHead.status).toBe(200);
    expect(okHead.headers.get("content-length")).toBe("4");
    expect(await okHead.text()).toBe("");

    const missingUrl = signArtifactDownloadUrl({
      baseUrl: "http://api.example.test",
      secret: signingSecret,
      artifactId: "artifact-missing",
    })!;
    expect(missingUrl).toBeDefined();
    expect((await app.request(missingUrl)).status).toBe(404);
  });

  it("converts PNG artifacts to social JPEG on signed ?fmt=jpeg requests and rejects invalid ratios or tampered tokens", async () => {
    function crc32(buf: Uint8Array): number {
      let crc = 0xffffffff;
      for (const byte of buf) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) {
          crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
        }
      }
      return (crc ^ 0xffffffff) >>> 0;
    }
    function chunk(type: string, data: Uint8Array): Buffer {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length, 0);
      const t = Buffer.from(type, "ascii");
      const crcBuf = Buffer.alloc(4);
      crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
      return Buffer.concat([len, t, data, crcBuf]);
    }
    function solidPng(width: number, height: number): Uint8Array {
      const ihdr = Buffer.alloc(13);
      ihdr.writeUInt32BE(width, 0);
      ihdr.writeUInt32BE(height, 4);
      ihdr[8] = 8; // bit depth
      ihdr[9] = 2; // RGB
      const rawRow = Buffer.alloc(1 + width * 3, 200);
      rawRow[0] = 0; // filter None
      const raw = Buffer.concat(Array.from({ length: height }, () => rawRow));
      return new Uint8Array(
        Buffer.concat([
          Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
          chunk("IHDR", ihdr),
          chunk("IDAT", deflateSync(raw)),
          chunk("IEND", Buffer.alloc(0)),
        ]),
      );
    }

    const validPng = solidPng(400, 500); // 4:5 exact
    const badRatioPng = solidPng(600, 800); // 3:4 = 0.75 < 4:5

    const app = new Hono();
    const signingSecret = "test-signing-secret";
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      $executeRaw: vi.fn().mockResolvedValue(0),
      artifact: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
          if (where.id === "artifact-png-1") {
            return {
              id: "artifact-png-1",
              spaceId: "space-1",
              userId: "user-1",
              botId: "bot-1",
              groupId: null,
              storageKey: "spaces/space-1/artifact-png-1",
              mimeType: "image/png",
            };
          }
          if (where.id === "artifact-bad-ratio") {
            return {
              id: "artifact-bad-ratio",
              spaceId: "space-1",
              userId: "user-1",
              botId: "bot-1",
              groupId: null,
              storageKey: "spaces/space-1/artifact-bad-ratio",
              mimeType: "image/png",
            };
          }
          return null;
        }),
      },
    } as unknown as PrismaClient;
    const artifacts = {
      get: vi.fn(async (key: string) =>
        key.endsWith("artifact-bad-ratio") ? badRatioPng : validPng,
      ),
    } as unknown as ArtifactStore;

    mountArtifactDownloadRoute(app, { prisma, artifacts, signingSecret });

    // Unsigned ?fmt=jpeg appended to a plain URL is rejected with 403.
    const plainSigned = signArtifactDownloadUrl({
      baseUrl: "http://api.example.test",
      secret: signingSecret,
      artifactId: "artifact-png-1",
    })!;
    expect((await app.request(`${plainSigned}&fmt=jpeg`)).status).toBe(403);

    // Valid ?fmt=jpeg signed URL converts PNG to JPEG.
    const jpegSigned = signArtifactDownloadUrl({
      baseUrl: "http://api.example.test",
      secret: signingSecret,
      artifactId: "artifact-png-1",
      format: "jpeg",
    })!;
    const res = await app.request(jpegSigned);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    const outBytes = new Uint8Array(await res.arrayBuffer());
    expect(outBytes[0]).toBe(0xff);
    expect(outBytes[1]).toBe(0xd8);

    // Out-of-range aspect ratio returns 422 with clear error instead of cropping.
    const badSigned = signArtifactDownloadUrl({
      baseUrl: "http://api.example.test",
      secret: signingSecret,
      artifactId: "artifact-bad-ratio",
      format: "jpeg",
    })!;
    const badRes = await app.request(badSigned);
    expect(badRes.status).toBe(422);
    expect(await badRes.text()).toContain("4:5 to 1.91:1");
  });

  it("forces safe attachment download headers for image/svg+xml artifacts", async () => {
    const app = new Hono();
    const signingSecret = "test-signing-secret";
    const row = {
      id: "artifact-svg-1",
      spaceId: "space-1",
      userId: "user-1",
      botId: "bot-1",
      groupId: null,
      storageKey: "spaces/space-1/artifact-svg-1",
      mimeType: "image/svg+xml",
    };
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      $executeRaw: vi.fn().mockResolvedValue(0),
      artifact: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === "artifact-svg-1" ? row : null,
        ),
      },
    } as unknown as PrismaClient;
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" onload="alert(1)"><script>alert(1)</script><foreignObject width="10" height="10"><div/></foreignObject><image href="http://127.0.0.1:9/ssrf.png" width="10" height="10"/><circle cx="5" cy="5" r="4"/></svg>';
    const artifacts = {
      get: vi.fn().mockResolvedValue(new TextEncoder().encode(svg)),
    } as unknown as ArtifactStore;

    mountArtifactDownloadRoute(app, { prisma, artifacts, signingSecret });

    const signedUrl = signArtifactDownloadUrl({
      baseUrl: "http://api.example.test",
      secret: signingSecret,
      artifactId: "artifact-svg-1",
    })!;
    const res = await app.request(signedUrl);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(res.headers.get("content-disposition")).toBe("attachment");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toBe("sandbox");
    const served = await res.text();
    expect(served).not.toMatch(/<script/i);
    expect(served).not.toMatch(/<foreignObject/i);
    expect(served).not.toMatch(/onload/i);
    expect(served).not.toContain("127.0.0.1");

    const jpegUrl = signArtifactDownloadUrl({
      baseUrl: "http://api.example.test",
      secret: signingSecret,
      artifactId: "artifact-svg-1",
      format: "jpeg",
    })!;
    const jpegRes = await app.request(jpegUrl);
    expect(jpegRes.status).toBe(200);
    expect(jpegRes.headers.get("content-type")).toBe("image/jpeg");
  });

  it("previews CSV artifacts with a 200-row cap and enforces ownership", async () => {
    const csv = [
      "Company,Stage",
      ...Array.from({ length: 205 }, (_, index) => `Co ${index + 1},discovery`),
    ].join("\n");
    const prisma = {
      artifact: {
        findFirst: vi.fn(async ({ where }: { where: { id: string; spaceId: string } }) =>
          where.id === "art-csv-1" && where.spaceId === actor.spaceId
            ? {
                id: "art-csv-1",
                botId: "bot-1",
                groupId: null,
                storageKey: "spaces/space-1/csv-1",
                mimeType: "text/csv",
                name: "accounts.csv",
              }
            : null,
        ),
      },
    } as unknown as PrismaClient;
    const artifacts = {
      get: vi.fn().mockResolvedValue(new TextEncoder().encode(csv)),
    } as unknown as ArtifactStore;

    const preview = await previewSpaceArtifactTable({ prisma, artifacts }, actor, {
      artifactId: "art-csv-1",
    });
    expect(preview.headers).toEqual(["Company", "Stage"]);
    expect(preview.rows).toHaveLength(200);
    expect(preview.totalRows).toBe(205);
    expect(preview.truncated).toBe(true);

    await expect(
      previewSpaceArtifactTable({ prisma, artifacts }, actor, { artifactId: "missing" }),
    ).rejects.toThrow();
  });
});
