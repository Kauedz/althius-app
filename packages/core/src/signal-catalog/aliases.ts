/**
 * Where a signal of the old, longer catalog went: the signal that now holds it, and the kind that means the same.
 * Anything saved under an old id (a signal's `typeId`, a Discovery search, a routine's prompt) keeps its meaning
 * through this. A kind that kept its old id needs no entry; an id absent here and from the catalog was dropped.
 */
export const SIGNAL_ALIASES: Record<string, { signal: string; kind?: string }> = {
  // Vagas
  "vagas-no-indeed": { signal: "vagas", kind: "abertura-de-vagas" },
  // Movimentação de pessoas
  "novas-contratacoes": { signal: "movimentacao", kind: "promocoes" },
  "anuncio-de-movimentacao": { signal: "movimentacao", kind: "nova-lideranca" },
  // Notícias
  "novo-escritorio": { signal: "noticias", kind: "terrenos-imoveis" },
  "alvaras-de-obras": { signal: "noticias", kind: "terrenos-imoveis" },
  "mencao-de-parceiro": { signal: "noticias", kind: "parcerias" },
  "situacao-financeira": { signal: "noticias", kind: "noticias-relevantes" },
  "mudanca-regulatoria-e-licenca": { signal: "noticias", kind: "noticias-relevantes" },
  "meta-esg-publicada": { signal: "noticias", kind: "noticias-relevantes" },
  // Publicações e conteúdo
  // Menções e concorrência
  "interesse-em-concorrentes": { signal: "mencoes", kind: "mencoes-a-concorrentes" },
  repositorios: { signal: "mencoes", kind: "discussoes" },
  // Tecnologia
  "tecnologia-identificada": { signal: "tecnologia", kind: "mudanca-de-ferramenta" },
  // Registro na Receita
  "registros-empresariais": { signal: "registro", kind: "nova-empresa-aberta" },
  "nova-cooperativa": { signal: "registro", kind: "nova-empresa-aberta" },
  "entrada-de-socio": { signal: "registro", kind: "nova-empresa-aberta" },
  "mudanca-de-porte-ou-regime": { signal: "registro", kind: "nova-empresa-aberta" },
};
