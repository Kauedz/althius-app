import { isRetryableError } from "@althius/core";
import { describe, expect, it, vi } from "vitest";
import {
  EnrichmentProfilePhoto,
  normalizeLinkedinUrl,
  type ProfilePhotoProvider,
} from "./profile-photo.js";

const PROFILE = "https://www.linkedin.com/in/ada-example";
const PHOTO_URL = "https://media.example.com/photos/ada.jpg";
const BYTES = new Uint8Array([1, 2, 3, 4]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}
function image(type = "image/jpeg", bytes: Uint8Array = BYTES) {
  return new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: { "content-type": type },
  });
}
function provider(fetcher: typeof fetch): ProfilePhotoProvider {
  return new EnrichmentProfilePhoto({
    credentials: async () => ({ baseUrl: "https://enrich.example", token: "tok" }),
    fetcher,
  });
}

describe("normalizeLinkedinUrl", () => {
  it("normalizes different LinkedIn profile formats into canonical https://www.linkedin.com/in/... addresses", () => {
    expect(normalizeLinkedinUrl("https://www.linkedin.com/in/ada-example")).toBe(
      "https://www.linkedin.com/in/ada-example",
    );
    expect(normalizeLinkedinUrl("linkedin.com/in/ada-example")).toBe(
      "https://www.linkedin.com/in/ada-example",
    );
    expect(normalizeLinkedinUrl("www.linkedin.com/in/ada-example/")).toBe(
      "https://www.linkedin.com/in/ada-example",
    );
    expect(normalizeLinkedinUrl("https://br.linkedin.com/in/ada-example?locale=pt_BR")).toBe(
      "https://www.linkedin.com/in/ada-example",
    );
    expect(normalizeLinkedinUrl("ada-example")).toBe("https://www.linkedin.com/in/ada-example");
  });
});

describe("EnrichmentProfilePhoto", () => {
  it("normalizes the LinkedIn URL before asking the enrichment service", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(json({ tmp_profile_pic_url: PHOTO_URL }))
      .mockResolvedValueOnce(image());

    await provider(fetcher as never).lookup("linkedin.com/in/ada-example/");
    const [url] = fetcher.mock.calls[0] as [string];
    expect(url).toBe(
      `https://enrich.example/call/enrichlayer.person.profile-picture?person_profile_url=${encodeURIComponent(PROFILE)}`,
    );
  });
  it("looks nothing up before an admin has saved a key", async () => {
    const fetcher = vi.fn();
    const none = new EnrichmentProfilePhoto({
      credentials: async () => undefined,
      fetcher: fetcher as never,
    });
    expect(await none.lookup(PROFILE)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("asks for the profile's picture with the operator's token, then returns it as a data URL", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(json({ tmp_profile_pic_url: PHOTO_URL }))
      .mockResolvedValueOnce(image());

    expect(await provider(fetcher as never).lookup(PROFILE)).toBe(
      `data:image/jpeg;base64,${Buffer.from(BYTES).toString("base64")}`,
    );
    const [url, init] = fetcher.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(url).toBe(
      `https://enrich.example/call/enrichlayer.person.profile-picture?person_profile_url=${encodeURIComponent(PROFILE)}`,
    );
    expect(init.headers["X-Treg-Token"]).toBe("tok");
    expect(String((fetcher.mock.calls[1] as [string])[0])).toBe(PHOTO_URL);
  });

  it("sends the token only to the enrichment service, never to the photo's host", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(json({ tmp_profile_pic_url: PHOTO_URL }))
      .mockResolvedValueOnce(image());
    await provider(fetcher as never).lookup(PROFILE);
    const init = (fetcher.mock.calls[1] as [string, { headers?: Record<string, string> }])[1];
    expect(JSON.stringify(init ?? {})).not.toContain("tok");
  });

  it("returns null when the profile has no picture or is unknown", async () => {
    expect(await provider(vi.fn(async () => json({})) as never).lookup(PROFILE)).toBeNull();
    expect(await provider(vi.fn(async () => json({}, 404)) as never).lookup(PROFILE)).toBeNull();
  });

  it("returns null for a picture it should not keep: not https, not an image, too large", async () => {
    const insecure = vi.fn(async () => json({ tmp_profile_pic_url: "http://x.example/a.jpg" }));
    expect(await provider(insecure as never).lookup(PROFILE)).toBeNull();

    const notImage = vi
      .fn()
      .mockResolvedValueOnce(json({ tmp_profile_pic_url: PHOTO_URL }))
      .mockResolvedValueOnce(image("text/html"));
    expect(await provider(notImage as never).lookup(PROFILE)).toBeNull();

    const huge = vi
      .fn()
      .mockResolvedValueOnce(json({ tmp_profile_pic_url: PHOTO_URL }))
      .mockResolvedValueOnce(image("image/png", new Uint8Array(300_000)));
    expect(await provider(huge as never).lookup(PROFILE)).toBeNull();
  });

  it("throws a retryable error when rate limited, broken or offline", async () => {
    await expect(
      provider(vi.fn(async () => json({}, 429)) as never).lookup(PROFILE),
    ).rejects.toSatisfy(isRetryableError);
    await expect(
      provider(vi.fn(async () => json({}, 503)) as never).lookup(PROFILE),
    ).rejects.toSatisfy(isRetryableError);
    const offline = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(provider(offline as never).lookup(PROFILE)).rejects.toSatisfy(isRetryableError);
  });
});
