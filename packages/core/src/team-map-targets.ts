// Adapted from OpenMausBot src/lib/map-composer.ts and packages/phone-protocol/src/mention-boundary.ts (Apache-2.0).

const OPENING_MENTION_BOUNDARY = /[(*_~[{<'"\u2018\u201c\u3008\u300a\u300c\u300e\u3010\uff08]/u;

export const TEAM_MAP_CONFIRM_EVERYONE_THRESHOLD = 10;

export interface TeamMapComposerBot {
  id: string;
  name: string;
  section?: string;
  hidden?: boolean;
  chiefOfStaff?: boolean;
}

export interface TeamMapComposerTeam {
  key: string;
  name: string;
}

export type TeamMapTag = { kind: "bot" | "team" | "everyone"; name: string; botIds: string[] };

/** Return whether an at-sign starts a standalone mention at this offset. */
export function isTeamMapMentionBoundary(text: string, at: number): boolean {
  if (at === 0) return true;
  const before = text[at - 1] ?? "";
  return /\s/u.test(before) || OPENING_MENTION_BOUNDARY.test(before);
}

/** A matched name must not be the prefix of a longer Unicode word. */
export function isTeamMapMentionNameContinuation(value: string | undefined): boolean {
  return value !== undefined && /^[\p{L}\p{N}\p{M}_]/u.test(value);
}

export function isTeamMapStopCommand(words: string): boolean {
  return /^(stop|pare|para|parar)[!.]*$/iu.test(words.trim());
}

/**
 * Resolves @bot, @team, and @everyone tags from a Team Map composer message.
 * Longest known name wins and cannot continue into a longer identifier; hidden bots are never targeted.
 */
export function mapMessageTargets(
  text: string,
  bots: readonly TeamMapComposerBot[],
  teams: readonly TeamMapComposerTeam[],
): {
  botIds: string[];
  tags: TeamMapTag[];
  unknown: string[];
  words: string;
} {
  const visible = bots.filter((bot) => !bot.hidden && bot.name.trim());
  const names = [
    ...visible.map((bot) => ({
      name: bot.name,
      tag: { kind: "bot" as const, name: bot.name, botIds: [bot.id] },
    })),
    ...teams
      .filter((team) => team.name.trim())
      .map((team) => ({
        name: team.name,
        tag: {
          kind: "team" as const,
          name: team.name,
          botIds: visible
            .filter((bot) => (bot.section?.trim() ?? "") === team.key)
            .map((bot) => bot.id),
        },
      })),
    {
      name: "everyone",
      tag: {
        kind: "everyone" as const,
        name: "everyone",
        botIds: visible.map((bot) => bot.id),
      },
    },
  ].sort((a, b) => b.name.length - a.name.length);

  const tags: TeamMapTag[] = [];
  const unknown: string[] = [];
  const spans: Array<[number, number]> = [];

  let at = -1;
  for (;;) {
    at = text.indexOf("@", at + 1);
    if (at === -1) break;
    if (!isTeamMapMentionBoundary(text, at)) continue;
    const rest = text.slice(at + 1);
    const match = names.find(
      ({ name }) =>
        rest.slice(0, name.length).toLowerCase() === name.toLowerCase() &&
        !isTeamMapMentionNameContinuation(rest.slice(name.length)),
    );
    if (match) {
      tags.push(match.tag);
      spans.push([at, at + 1 + match.name.length]);
      at += match.name.length;
      continue;
    }
    const word = /^[\p{L}\p{N}\p{M}_.-]+/u.exec(rest)?.[0];
    if (word) unknown.push(word);
  }

  const words = spans
    .reduceRight((rest, [from, to]) => rest.slice(0, from) + rest.slice(to), text)
    .replace(/\s+/g, " ")
    .trim();

  return {
    botIds: [...new Set(tags.flatMap((tag) => tag.botIds))],
    tags,
    unknown,
    words,
  };
}

/** Prefer the workspace-level Chief of Staff before any section lead. */
export function everyoneChief<T extends TeamMapComposerBot>(bots: readonly T[]): T | undefined {
  const chiefs = bots.filter((bot) => bot.chiefOfStaff && !bot.hidden);
  return chiefs.find((bot) => !bot.section?.trim()) ?? chiefs[0];
}

/**
 * Resolves actual delivery recipients per rule E5:
 * - `@everyone` goes to the Chief alone + directly mentioned bots;
 * - a stop command (`stop`/`pare`) goes to all targeted bots directly;
 * - with no Chief, `@everyone` goes to all visible bots.
 */
export function mapDelivery(
  targets: ReturnType<typeof mapMessageTargets>,
  bots: readonly TeamMapComposerBot[],
  stop: boolean,
): {
  botIds: string[];
  text?: string;
  chief?: TeamMapComposerBot;
} {
  if (!targets.tags.some((tag) => tag.kind === "everyone")) {
    return { botIds: targets.botIds };
  }
  if (stop) {
    return { botIds: targets.botIds, text: targets.words };
  }
  const chief = everyoneChief(bots);
  if (!chief) {
    return { botIds: targets.botIds };
  }
  const named = targets.tags.filter((tag) => tag.kind !== "everyone").flatMap((tag) => tag.botIds);
  return {
    botIds: [...new Set([chief.id, ...named])],
    chief,
  };
}

/** Summarizes recipients as `["Maya", "Theo"]` + overflow count. */
export function sentToSummary(
  names: readonly string[],
  shown = 2,
): { names: string[]; more: number } {
  return names.length <= shown + 1
    ? { names: [...names], more: 0 }
    : { names: names.slice(0, shown), more: names.length - shown };
}
