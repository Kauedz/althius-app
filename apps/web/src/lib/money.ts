/** An amount in reais, written the way the person's language writes it. */
export function formatBrl(reais: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: "BRL" }).format(reais);
}
