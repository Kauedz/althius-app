/** Finds the picture of the person behind a LinkedIn profile. */
export interface ProfilePhotoProvider {
  /** The picture as a data URL, or null when the profile has none or it cannot be kept. Failures throw. */
  lookup(linkedinUrl: string): Promise<string | null>;
}

const PICTURE_ENDPOINT = "enrichlayer.person.profile-picture";
const MAX_PHOTO_BYTES = 200_000;
const KEPT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/jpg"]);

/**
 * Normalizes any LinkedIn profile URL, handle, or path to a canonical https://www.linkedin.com/in/... address.
 */
export function normalizeLinkedinUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return "";
  const inMatch = trimmed.match(
    /(?:linkedin\.com\/(?:in|pub)\/|^(?:in|pub)\/)([a-zA-Z0-9_\-\u00C0-\u017F%]+)/i,
  );
  if (inMatch?.[1]) {
    return `https://www.linkedin.com/in/${decodeURIComponent(inMatch[1])}`;
  }
  let clean = trimmed.replace(/^https?:\/\//i, "");
  clean = clean.replace(/^[a-z0-9-]+\.linkedin\.com/i, "www.linkedin.com");
  clean = clean.replace(/[?#].*$/, "").replace(/\/+$/, "");
  if (!clean.includes("/")) {
    return `https://www.linkedin.com/in/${clean}`;
  }
  return clean.startsWith("http") ? clean : `https://${clean}`;
}

/**
 * The profile picture from the operator's enrichment service. The service hands back a short-lived link, so
 * the picture is downloaded here and kept as a data URL rather than the link.
 */
export class EnrichmentProfilePhoto implements ProfilePhotoProvider {
  private readonly fetcher: typeof fetch;
  private readonly credentials: () => Promise<{ baseUrl: string; token: string } | undefined>;

  /** `credentials` is asked on every lookup, so a key saved or changed in the app is used at once. */
  constructor(options: {
    credentials: () => Promise<{ baseUrl: string; token: string } | undefined>;
    fetcher?: typeof fetch;
  }) {
    this.credentials = options.credentials;
    this.fetcher = options.fetcher ?? fetch;
  }

  async lookup(linkedinUrl: string): Promise<string | null> {
    const credentials = await this.credentials();
    if (!credentials) return null;
    const targetUrl = normalizeLinkedinUrl(linkedinUrl);
    if (!targetUrl) return null;
    const response = await this.fetcher(
      `${credentials.baseUrl.replace(/\/+$/, "")}/call/${PICTURE_ENDPOINT}?person_profile_url=${encodeURIComponent(targetUrl)}`,
      { headers: { accept: "application/json", "X-Treg-Token": credentials.token } },
    );
    if (response.status === 404) return null;
    // `status` is what the shared retry policy reads: 5xx and 429 are worth asking again.
    if (!response.ok) {
      throw Object.assign(new Error(`The enrichment service answered ${response.status}.`), {
        status: response.status,
      });
    }
    const body = (await response.json()) as { tmp_profile_pic_url?: unknown };
    const link = typeof body.tmp_profile_pic_url === "string" ? body.tmp_profile_pic_url : "";
    return link.startsWith("https://") ? this.download(link) : null;
  }

  /** Never sends the token along: the picture's host is not the enrichment service. */
  private async download(link: string): Promise<string | null> {
    const response = await this.fetcher(link, { headers: { accept: "image/*" } });
    if (!response.ok) return null;
    let type =
      (response.headers.get("content-type") ?? "").toLowerCase().split(";")[0]?.trim() ?? "";
    if (type === "image/jpg") type = "image/jpeg";
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0) return null;
    if (!KEPT_TYPES.has(type)) {
      if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) type = "image/jpeg";
      else if (bytes.length >= 8 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
        type = "image/png";
      else if (
        bytes.toString("ascii", 0, 4) === "RIFF" &&
        bytes.toString("ascii", 8, 12) === "WEBP"
      )
        type = "image/webp";
      else return null;
    }
    if (bytes.length <= MAX_PHOTO_BYTES) {
      return `data:${type};base64,${bytes.toString("base64")}`;
    }
    try {
      const { default: sharp } = await import("sharp");
      const resized = await sharp(bytes)
        .resize(256, 256, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer();
      if (resized.length <= MAX_PHOTO_BYTES) {
        return `data:image/jpeg;base64,${resized.toString("base64")}`;
      }
    } catch {
      // Invalid image or sharp unable to decode
    }
    return null;
  }
}
