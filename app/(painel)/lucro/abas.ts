export const ABAS_LUCRO = [
  { value: "dia", label: "Dia" },
  { value: "produtos", label: "Produtos" },
  { value: "dre", label: "DRE" },
  { value: "alertas", label: "Alertas" },
] as const;

export type AbaLucro = (typeof ABAS_LUCRO)[number]["value"];
