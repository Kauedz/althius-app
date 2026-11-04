import type { PrismaClient } from "@althius/db";

/** How often another instance's change is picked up, so a change reaches every instance within this long. */
const REFRESH_MS = 30_000;

/** An email, or an @domain, in lower case; null for anything else, so a typo can never open the door to everyone. */
export function normalizeAllowlistEntry(raw: string): string | null {
  const entry = raw.trim().toLowerCase();
  if (/\s/.test(entry)) return null;
  const at = entry.indexOf("@");
  if (at === -1 || entry.indexOf("@", at + 1) !== -1) return null;
  const domain = entry.slice(at + 1);
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) return null;
  return entry;
}

function parse(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Who may create an account: the list in the environment plus the one an admin keeps in the app. The auth code
 * reads `value` each time it decides, so a change applies at once in this process and within `REFRESH_MS` in
 * the others, with no restart. An empty list means the deployment's own open or closed setting decides.
 */
export class SignupAllowlist {
  private fromApp: string[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly prisma: Pick<PrismaClient, "signupAllowlistEntry">,
    private readonly fromEnv: string | undefined,
  ) {}

  /** The merged list, comma-separated, or nothing when it is empty. */
  get value(): string | undefined {
    const merged = [...new Set([...parse(this.fromEnv), ...this.fromApp])];
    return merged.length > 0 ? merged.join(",") : undefined;
  }

  /** Reads the app's list again. A failure keeps the last list it knew rather than opening or closing anything. */
  async refresh(): Promise<void> {
    try {
      const rows = await this.prisma.signupAllowlistEntry.findMany({ select: { entry: true } });
      this.fromApp = rows.map((row) => row.entry);
    } catch {
      // The next round tries again.
    }
  }

  /** Keeps the list fresh for as long as the process runs. */
  start(): void {
    this.timer ??= setInterval(() => void this.refresh(), REFRESH_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  async entries(): Promise<string[]> {
    await this.refresh();
    return [...this.fromApp].sort();
  }

  async add(raw: string, createdByUserId?: string): Promise<void> {
    const entry = normalizeAllowlistEntry(raw);
    if (!entry) throw new Error("Not an email or a domain");
    try {
      await this.prisma.signupAllowlistEntry.create({
        data: { entry, createdByUserId: createdByUserId ?? null },
      });
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== "P2002") throw error;
    }
    await this.refresh();
  }

  async remove(raw: string): Promise<void> {
    const entry = normalizeAllowlistEntry(raw);
    if (!entry) return;
    await this.prisma.signupAllowlistEntry.deleteMany({ where: { entry } });
    await this.refresh();
  }
}
