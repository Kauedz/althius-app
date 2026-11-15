import { t } from "@lingui/core/macro";

const LANGUAGES: Record<string, () => string> = {
  "American English": () => t`American English`,
  "British English": () => t`British English`,
  Spanish: () => t`Spanish`,
  French: () => t`French`,
  Hindi: () => t`Hindi`,
  Italian: () => t`Italian`,
  Japanese: () => t`Japanese`,
  "Brazilian Portuguese": () => t`Brazilian Portuguese`,
  "Mandarin Chinese": () => t`Mandarin Chinese`,
};
const GENDERS: Record<string, () => string> = {
  female: () => t`female`,
  male: () => t`male`,
};

/** A voice's description as the server words it ("Brazilian Portuguese, female"), in the person's language. */
export function voiceDescriptionLabel(description: string): string {
  const [language, gender, ...rest] = description.split(", ");
  const translatedLanguage = language ? LANGUAGES[language] : undefined;
  const translatedGender = gender ? GENDERS[gender] : undefined;
  if (!translatedLanguage || !translatedGender || rest.length > 0) return description;
  return `${translatedLanguage()}, ${translatedGender()}`;
}
