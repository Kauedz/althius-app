/** Finds the picture of the person behind a LinkedIn profile. */
export interface ProfilePhotoProvider {
  /** The picture as a data URL, or null when the profile has none or it cannot be kept. Failures throw. */
  lookup(linkedinUrl: string): Promise<string | null>;
}

const PICTURE_ENDPOINT = "enrichlayer.person.profile-picture";
const MAX_PHOTO_BYTES = 200_000;
const KEPT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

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
    const response = await this.fetcher(
      `${credentials.baseUrl.replace(/\/+$/, "")}/call/${PICTURE_ENDPOINT}?person_profile_url=${encodeURIComponent(linkedinUrl)}`,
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
    const type = (response.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "";
    if (!KEPT_TYPES.has(type)) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES) return null;
    return `data:${type};base64,${bytes.toString("base64")}`;
  }
}
