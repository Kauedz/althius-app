import { speakable } from "./speech-text.js";

/**
 * Known abbreviations whose trailing period does not end a spoken sentence.
 * Kept lowercase for case-insensitive matching against the word just before `.`.
 */
const ABBREVIATIONS = new Set([
  "e.g",
  "i.e",
  "etc",
  "vs",
  "dr",
  "dra",
  "sr",
  "sra",
  "srta",
  "mr",
  "mrs",
  "ms",
  "prof",
  "profa",
  "no",
  "nr",
  "approx",
  "aprox",
  "fig",
  "inc",
  "ltda",
  "s.a",
  "av",
  "tel",
  "pag",
]);

/** Closing quotes or brackets that belong to the sentence just ended. */
const CLOSING_PUNCT = /^["'”’)\]]+/;

function normalizeForMatch(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function endsWithAbbreviation(prefix: string): boolean {
  const match = /([A-Za-zÀ-ÿ.]+)$/.exec(prefix);
  if (!match) return false;
  const token = match[1]?.toLowerCase() ?? "";
  if (ABBREVIATIONS.has(token)) return true;
  // Single initial like "A." or "J."
  return /^[a-zà-ÿ]$/i.test(token);
}

function insideUnfinishedCodeFence(text: string): boolean {
  const fences = text.match(/```|~~~/g);
  return Boolean(fences && fences.length % 2 === 1);
}

function endsWithUrlFragment(prefix: string): boolean {
  return /(?:https?:\/\/|www\.)\S*$/i.test(prefix);
}

/**
 * Finds the end index (exclusive) of the last complete spoken sentence in `raw` while
 * a response is still streaming. Returns 0 when no complete sentence is ready yet.
 */
function findCompleteSentenceEnd(raw: string): number {
  if (!raw || insideUnfinishedCodeFence(raw)) return 0;

  let lastEnd = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== "." && ch !== "!" && ch !== "?") continue;

    // Ellipsis ("..." or "..") is not a clean sentence cut while streaming.
    if (ch === "." && (raw[i - 1] === "." || raw[i + 1] === ".")) continue;

    // Decimal or numbered list ("3.14", "1. ").
    if (ch === "." && i > 0 && /\d/.test(raw[i - 1] ?? "")) {
      if (i + 1 >= raw.length || /\d|\s/.test(raw[i + 1] ?? "")) continue;
    }

    // Consume any closing quote/bracket attached to the punctuation.
    let end = i + 1;
    const rest = raw.slice(end);
    const closing = CLOSING_PUNCT.exec(rest);
    if (closing) end += closing[0].length;

    const after = raw[end];
    const atEnd = end >= raw.length;
    const followedBySpace = after !== undefined && /\s/.test(after);
    if (!atEnd && !followedBySpace) continue;

    const beforeDot = raw.slice(0, i);
    if (ch === ".") {
      if (endsWithAbbreviation(beforeDot)) continue;
      if (endsWithUrlFragment(beforeDot)) continue;
      // If the period is at the very end of the streamed chunk, require at least two words
      // so a bare domain prefix or single-word token does not split prematurely.
      if (atEnd && !/\S\s+\S/.test(beforeDot.trim())) continue;
    }

    lastEnd = end;
  }

  return lastEnd;
}

/**
 * Splits a complete chunk into speakable sentences while keeping short trailing clauses
 * attached to avoid choppy single-word TTS requests.
 */
function splitReadySentences(chunk: string): string[] {
  const cleaned = speakable(chunk);
  if (!cleaned) return [];
  const sentences: string[] = [];
  let start = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch !== "." && ch !== "!" && ch !== "?") continue;
    if (ch === "." && (cleaned[i - 1] === "." || cleaned[i + 1] === ".")) continue;
    if (ch === "." && i > 0 && /\d/.test(cleaned[i - 1] ?? "")) continue;

    let end = i + 1;
    const closing = CLOSING_PUNCT.exec(cleaned.slice(end));
    if (closing) end += closing[0].length;

    const after = cleaned[end];
    if (after !== undefined && !/\s/.test(after)) continue;

    const beforeDot = cleaned.slice(start, i);
    if (ch === "." && endsWithAbbreviation(beforeDot)) continue;

    const piece = cleaned.slice(start, end).trim();
    if (piece) sentences.push(piece);
    start = end;
    while (start < cleaned.length && /\s/.test(cleaned[start] ?? "")) start += 1;
  }
  const tail = cleaned.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

/**
 * Tracks streamed assistant text for one voice-call reply and emits complete sentences
 * as soon as they arrive, without repeating anything already spoken when deltas grow or
 * when the final durable message replaces the live progress bubble.
 */
export interface CallSpeechStream {
  /** Feed cumulative streamed text (from `thread.progress`) while the run is active. */
  pushDelta(runKey: string, cumulativeText: string): string[];
  /** Flush any unspoken tail once the run completes and the final message text is known. */
  finish(runKey: string, finalText: string): string[];
  /** Whether any sentence has already been emitted for this run. */
  hasEmitted(runKey: string): boolean;
  /** Drop state for a run (or all runs when omitted). */
  reset(runKey?: string): void;
}

interface StreamEntry {
  /** Number of characters in the cumulative raw stream already processed into `emitted`. */
  consumedRawLength: number;
  /** Speakable text already emitted, normalized with single spaces, to deduplicate final text. */
  emittedJoined: string;
  emittedCount: number;
}

export function createCallSpeechStream(): CallSpeechStream {
  const entries = new Map<string, StreamEntry>();

  const getOrCreate = (runKey: string): StreamEntry => {
    let entry = entries.get(runKey);
    if (!entry) {
      entry = { consumedRawLength: 0, emittedJoined: "", emittedCount: 0 };
      entries.set(runKey, entry);
    }
    return entry;
  };

  const recordEmitted = (entry: StreamEntry, sentences: string[]) => {
    for (const sentence of sentences) {
      const normalized = normalizeForMatch(sentence);
      if (!normalized) continue;
      entry.emittedJoined = entry.emittedJoined
        ? `${entry.emittedJoined} ${normalized}`
        : normalized;
      entry.emittedCount += 1;
    }
  };

  return {
    pushDelta(runKey, cumulativeText) {
      if (!cumulativeText) return [];
      const entry = getOrCreate(runKey);
      // If the stream shrank (e.g. a reset after mid-turn narration), clamp cursor safely.
      if (cumulativeText.length < entry.consumedRawLength) {
        entry.consumedRawLength = 0;
      }
      const pending = cumulativeText.slice(entry.consumedRawLength);
      const cut = findCompleteSentenceEnd(pending);
      if (cut <= 0) return [];

      const readyRaw = pending.slice(0, cut);
      entry.consumedRawLength += cut;
      while (
        entry.consumedRawLength < cumulativeText.length &&
        /\s/.test(cumulativeText[entry.consumedRawLength] ?? "")
      ) {
        entry.consumedRawLength += 1;
      }

      const sentences = splitReadySentences(readyRaw);
      if (sentences.length === 0) return [];
      recordEmitted(entry, sentences);
      return sentences;
    },

    finish(runKey, finalText) {
      const cleaned = speakable(finalText);
      const entry = entries.get(runKey);
      entries.delete(runKey);
      if (!cleaned) return [];
      if (!entry || entry.emittedCount === 0) {
        return [cleaned];
      }
      const fullNormalized = normalizeForMatch(cleaned);
      const spokenPrefix = entry.emittedJoined;
      if (!spokenPrefix) return [cleaned];

      if (fullNormalized === spokenPrefix) return [];
      if (fullNormalized.startsWith(spokenPrefix)) {
        const tail = fullNormalized.slice(spokenPrefix.length).trim();
        return tail ? [tail] : [];
      }
      // Case- or punctuation-tolerant prefix strip if minor formatting changed on finalization.
      if (fullNormalized.toLowerCase().startsWith(spokenPrefix.toLowerCase())) {
        const tail = fullNormalized.slice(spokenPrefix.length).trim();
        return tail ? [tail] : [];
      }
      // If the final reply completely replaced earlier streamed text (e.g. after tool calls),
      // avoid dropping the final answer: speak the new final text.
      return [cleaned];
    },

    hasEmitted(runKey) {
      return (entries.get(runKey)?.emittedCount ?? 0) > 0;
    },

    reset(runKey) {
      if (runKey === undefined) entries.clear();
      else entries.delete(runKey);
    },
  };
}
