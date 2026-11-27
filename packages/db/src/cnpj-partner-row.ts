export type CnpjPartnerRow = {
  root: string;
  kind: string;
  name: string;
  nameKey: string;
  qualification: string | null;
  country: string | null;
  foreign: boolean;
  enteredAt: string | null;
  /** CPF/CNPJ as published (CPF masked by the Receita). */
  document: string | null;
  /** Receita age band code, "0" to "9". */
  ageBand: string | null;
};
