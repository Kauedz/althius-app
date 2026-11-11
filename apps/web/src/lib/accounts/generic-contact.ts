const GENERIC_NAME_PREFIXES = [
  "contato comercial",
  "atendimento",
  "comercial",
  "suporte",
  "vendas",
  "contato",
  "sac",
] as const;

const GENERIC_EMAIL_PREFIXES = [
  "contato@",
  "vendas@",
  "sac@",
  "comercial@",
  "atendimento@",
  "suporte@",
] as const;

/**
 * Checks whether a contact's name indicates a generic department, mailbox or role
 * rather than an individual person (e.g. "Atendimento", "Contato comercial — Acme", "SAC").
 */
export function isGenericContactName(name: string): boolean {
  const trimmed = name.trim().toLowerCase();
  if (!trimmed) return false;
  return GENERIC_NAME_PREFIXES.some((prefix) => {
    if (trimmed === prefix) return true;
    if (trimmed.startsWith(prefix)) {
      const rest = trimmed.slice(prefix.length);
      // Followed by a separator or space: e.g. " — ...", " - ...", ": ...", " / ...", " ..."
      return /^[\s—\-:–|/]/.test(rest);
    }
    return false;
  });
}

/**
 * Checks whether an email address belongs to a generic organizational mailbox.
 */
export function isGenericContactEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const trimmed = email.trim().toLowerCase();
  return GENERIC_EMAIL_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

/**
 * Determines whether a contact is a generic entity (by name or primary email)
 * rather than a verified individual person.
 */
export function isGenericContact(contact: {
  name?: string | null;
  email?: string | null;
}): boolean {
  if (contact.name && isGenericContactName(contact.name)) return true;
  if (contact.email && isGenericContactEmail(contact.email)) return true;
  return false;
}
