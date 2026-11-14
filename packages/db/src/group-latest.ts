import type { GroupLatest, GroupPerson } from "@althius/contracts";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function textOf(blocks: unknown): string {
  const rows = Array.isArray(blocks) ? blocks : [];
  return rows
    .flatMap((block) =>
      block && typeof block === "object" && typeof (block as { text?: unknown }).text === "string"
        ? [(block as { text: string }).text]
        : [],
    )
    .join("\n");
}

/**
 * Who wrote the newest message of a group shared by people, and whether it names the viewer (`@name` or `@everyone`).
 * A message with no author was written before the group was shared, so it is the creator's. Null when the group is
 * only its creator's, or the newest message is a bot's.
 */
export function latestOfGroup(
  message: { role?: string; authorUserId?: string | null; blocks: unknown } | undefined,
  people: readonly GroupPerson[],
  viewerUserId: string | undefined,
): GroupLatest | null {
  if (!message || message.role !== "user" || people.length === 0 || !viewerUserId) return null;
  const authorId = message.authorUserId ?? people[0]?.userId ?? null;
  const author = people.find((person) => person.userId === authorId);
  const byYou = authorId === viewerUserId;
  const viewerName = people.find((person) => person.userId === viewerUserId)?.name.trim();
  const names = ["everyone", ...(viewerName ? [viewerName] : [])].map(escapeRegExp);
  const mention = new RegExp(
    `(?<![\\p{L}\\p{N}_-])@(${names.join("|")})(?![\\p{L}\\p{N}_-])`,
    "iu",
  );
  return {
    authorName: author?.name.trim() || null,
    byYou,
    mentionsYou: !byYou && mention.test(textOf(message.blocks)),
  };
}
