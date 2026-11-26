import type { CompanyBaseFilter } from "@althius/contracts";

export interface DescobertaMapaProps {
  filters?: CompanyBaseFilter;
}

/**
 * Placeholder for the Descoberta interactive map (implemented in Part 2 on its own branch).
 */
export function DescobertaMapa(_props: DescobertaMapaProps) {
  return <div data-testid="descoberta-mapa" className="flex min-h-[24rem] flex-1" />;
}
