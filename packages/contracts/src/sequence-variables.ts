/**
 * The variables a step's text can carry, `{{primeiro_nome}}` and the like. The editor's preview and the send both
 * read them here, so what the person sees is what goes out, and a variable without a value never goes out as braces.
 */

export type VariableGroup = "contact" | "account" | "sender";

/** The variables the editor offers, with the token that goes into the text. */
export const SEQUENCE_VARIABLES = [
  { name: "primeiro_nome", group: "contact", token: "{{primeiro_nome}}" },
  { name: "nome", group: "contact", token: "{{nome}}" },
  { name: "cargo", group: "contact", token: "{{cargo}}" },
  { name: "empresa", group: "account", token: "{{empresa}}" },
  { name: "conta.nome", group: "account", token: "{{conta.nome}}" },
  { name: "conta.segmento", group: "account", token: "{{conta.segmento}}" },
  { name: "contato.primeiro_nome", group: "contact", token: "{{contato.primeiro_nome}}" },
  { name: "contato.cargo", group: "contact", token: "{{contato.cargo}}" },
  { name: "remetente.nome", group: "sender", token: "{{remetente.nome}}" },
] as const satisfies readonly { name: string; group: VariableGroup; token: string }[];

type Maybe = string | null | undefined;

/** What the variables read: the account, the contact the step goes to and whoever sends it. */
export interface VariableData {
  account?: { name?: Maybe; segment?: Maybe; domain?: Maybe } | undefined;
  contact?: { name?: Maybe; role?: Maybe; email?: Maybe } | undefined;
  sender?: { name?: Maybe } | undefined;
}

const VARIABLE = /\{\{\s*([\w.]+)\s*\}\}/g;

/** The value of one variable, or null when the name is unknown or its data is missing or blank. */
export function variableValue(name: string, data: VariableData): string | null {
  const fullName = (data.contact?.name ?? "").trim();
  const space = fullName.search(/\s/);
  const first = space === -1 ? fullName : fullName.slice(0, space);
  const last = space === -1 ? "" : fullName.slice(space).trim();
  const values: Record<string, Maybe> = {
    primeiro_nome: first,
    "contato.primeiro_nome": first,
    nome: fullName,
    "contato.nome": fullName,
    sobrenome: last,
    "contato.sobrenome": last,
    cargo: data.contact?.role,
    "contato.cargo": data.contact?.role,
    email: data.contact?.email,
    "contato.email": data.contact?.email,
    empresa: data.account?.name,
    "conta.nome": data.account?.name,
    segmento: data.account?.segment,
    "conta.segmento": data.account?.segment,
    dominio: data.account?.domain,
    "conta.dominio": data.account?.domain,
    remetente: data.sender?.name,
    "remetente.nome": data.sender?.name,
  };
  const key = name.toLowerCase();
  const value = Object.hasOwn(values, key) ? values[key]?.trim() : undefined;
  return value ? value : null;
}

/** The text with each variable filled; one without a value stays as written, so check `missingVariables` first. */
export function renderSequenceText(text: string, data: VariableData): string {
  return text.replace(VARIABLE, (whole, name: string) => variableValue(name, data) ?? whole);
}

/** The variables of the text that would have no value, lowercase, once each, in the order they appear. */
export function missingVariables(text: string, data: VariableData): string[] {
  const missing: string[] = [];
  for (const match of text.matchAll(VARIABLE)) {
    const name = (match[1] ?? "").toLowerCase();
    if (!variableValue(name, data) && !missing.includes(name)) missing.push(name);
  }
  return missing;
}

export interface TextSegment {
  kind: "text" | "value" | "missing";
  text: string;
}

/** The text in pieces, for a preview that marks what was filled and what is still missing without building HTML. */
export function segmentSequenceText(text: string, data: VariableData): TextSegment[] {
  const segments: TextSegment[] = [];
  let end = 0;
  for (const match of text.matchAll(VARIABLE)) {
    const start = match.index ?? 0;
    if (start > end) segments.push({ kind: "text", text: text.slice(end, start) });
    const value = variableValue(match[1] ?? "", data);
    segments.push(value ? { kind: "value", text: value } : { kind: "missing", text: match[0] });
    end = start + match[0].length;
  }
  if (end < text.length) segments.push({ kind: "text", text: text.slice(end) });
  return segments;
}
