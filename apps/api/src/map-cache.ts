import { createHash } from "node:crypto";

/** A map answer is reused this long: the base changes by imports, not by the minute. */
const MAP_CACHE_TTL_MS = 2 * 60_000;
/** Most answers kept per instance, oldest out first, so memory stays bounded. */
const MAP_CACHE_MAX_ENTRIES = 300;

const entries = new Map<string, { at: number; value: Promise<unknown> }>();

/**
 * The answer of one map question, kept for a short while and shared by whoever asks the same thing meanwhile: a pan
 * back to a box just seen, or two people on the same filters, cost the database one query. A question that fails is
 * forgotten at once, so the next ask tries again. Each instance keeps its own: it only ever saves work.
 */
export function cachedMapQuery<T>(
  key: unknown,
  load: () => Promise<T>,
  now: number = Date.now(),
): Promise<T> {
  const id = createHash("sha1").update(JSON.stringify(key)).digest("hex");
  const hit = entries.get(id);
  if (hit && now - hit.at < MAP_CACHE_TTL_MS) return hit.value as Promise<T>;
  const value = load();
  entries.delete(id);
  entries.set(id, { at: now, value });
  value.catch(() => {
    if (entries.get(id)?.value === value) entries.delete(id);
  });
  while (entries.size > MAP_CACHE_MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
  return value;
}

/** Forgets every kept answer, for tests and after an import changes the base. */
export function clearMapCache() {
  entries.clear();
}
