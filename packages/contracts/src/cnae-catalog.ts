import { formatCnae } from "./accounts.js";
import { CNAE_DIVISION_NAMES, CNAE_SUBCLASS_ROWS } from "./cnae-catalog-data.js";

/** One activity of the CNAE, the Federal Revenue's list of what a company does. */
export type CnaeSubclass = { code: string; description: string; division: string };

export const CNAE_SUBCLASSES: readonly CnaeSubclass[] = CNAE_SUBCLASS_ROWS.map(
  ([code, description, division]) => ({ code, description, division }),
);

const BY_CODE = new Map(CNAE_SUBCLASSES.map((item) => [item.code, item]));

export { CNAE_DIVISION_NAMES, formatCnae };

/** The subclass of a seven-digit code, written any way (0111-3/01, 01.11-3-01, 0111301). */
export function cnaeByCode(code: string): CnaeSubclass | undefined {
  return BY_CODE.get(code.replace(/\D/g, ""));
}

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * The subclasses that match what was typed: digits match the start of the code, words match the description (every
 * word, in any order, ignoring accents). At most `limit`, in code order.
 */
export function searchCnaes(text: string, limit = 50): CnaeSubclass[] {
  const digits = text.replace(/[\s./-]/g, "");
  if (/^\d+$/.test(digits)) {
    return CNAE_SUBCLASSES.filter((item) => item.code.startsWith(digits)).slice(0, limit);
  }
  const words = fold(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return CNAE_SUBCLASSES.filter((item) => {
    const description = fold(item.description);
    return words.every((word) => description.includes(word));
  }).slice(0, limit);
}
