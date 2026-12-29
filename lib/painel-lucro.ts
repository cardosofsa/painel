import type { z } from "zod";
import type { painelLucroSchema } from "./validacao";

/**
 * Contas da tela Lucro sobre o arquivo do fechamento (`scripts/painel-lucro/gerar.py`).
 *
 * O fechamento é a fonte da verdade: aqui só se soma e se compara com a meta. Duas regras que
 * parecem detalhe e não são:
 *  - gasto de Ads que a Shopee só informou acumulado entra no MÊS, nunca é dividido por dia;
 *  - venda sem custo conhecido deixa o lucro marcado como incompleto, em vez de custo zero calado.
 */
export type PainelLucro = z.infer<typeof painelLucroSchema>;
export type PrecoCanal = PainelLucro["precos"][number];

export const META_ANUAL = 1_000_000;
/** Abaixo disto não cabe nem o cupom de 5%: a tela diz "não dar desconto". */
export const DESCONTO_SEGURO = 0.05;
/** Com menos vendas que isto a margem de um SKU ainda é ruído. */
const MIN_PEDIDOS_ALERTA = 3;

export interface Dre {
  pedidos: number;
  faturamento: number;
  taxas: number;
  imposto: number;
  cmv: number;
  preAds: number;
  ads: number;
  posAds: number;
  despesas: number;
  liquido: number;
  /** Há venda sem custo: o lucro está maior do que deveria. */
  cmvPendente: boolean;
  /** Há Ads acumulado que não dá para atribuir a este recorte. */
  adsParcial: boolean;
}

export const margem = (lucro: number, faturamento: number): number | null => (faturamento > 0 ? lucro / faturamento : null);

type Totais = Pick<PainelLucro["dias"][number], "pedidos" | "faturamento" | "taxas" | "imposto" | "cmv" | "cmv_pendente">;

function montar(linhas: Totais[], ads: number, despesas: number, adsParcial: boolean): Dre {
  const soma = (k: "pedidos" | "faturamento" | "taxas" | "imposto" | "cmv") => linhas.reduce((t, l) => t + l[k], 0);
  const faturamento = soma("faturamento");
  const taxas = soma("taxas");
  const imposto = soma("imposto");
  const cmv = soma("cmv");
  const preAds = faturamento - taxas - imposto - cmv;
  const posAds = preAds - ads;
  return { pedidos: soma("pedidos"), faturamento, taxas, imposto, cmv, preAds, ads, posAds, despesas, liquido: posAds - despesas, cmvPendente: linhas.some((l) => l.cmv_pendente), adsParcial };
}

const daLoja = (loja: string | null) => (l: { loja: string }) => loja === null || l.loja === loja;

/** Mês inteiro. `loja` nula = consolidado, o único que inclui as despesas compartilhadas. */
export function dreDoMes(p: PainelLucro, loja: string | null = null): Dre {
  const dias = p.dias.filter(daLoja(loja));
  const ads = dias.reduce((t, d) => t + (d.ads ?? 0), 0) + p.ads_acumulado.filter(daLoja(loja)).reduce((t, a) => t + a.gasto, 0);
  return montar(dias, ads, p.despesas.filter(daLoja(loja)).reduce((t, d) => t + d.valor, 0), false);
}

export function dreDoDia(p: PainelLucro, data: string, loja: string | null = null): Dre {
  const dias = p.dias.filter((d) => d.data === data && daLoja(loja)(d));
  return montar(dias, dias.reduce((t, d) => t + (d.ads ?? 0), 0), 0, dias.some((d) => d.ads_parcial));
}

export function datas(p: PainelLucro): string[] {
  return [...new Set(p.dias.map((d) => d.data))].sort();
}

export function porDia(p: PainelLucro, loja: string | null = null) {
  return datas(p).map((data) => ({ data, ...dreDoDia(p, data, loja) }));
}

/** Se o ritmo diário do mês durasse o ano todo. */
export function ritmoAnual(p: PainelLucro): number {
  const n = datas(p).length;
  return n ? (dreDoMes(p).faturamento / n) * 365 : 0;
}

export type Veredito = "pendente" | "abaixo" | "sem_desconto" | "ok";

export function vereditoPreco(x: Pick<PrecoCanal, "margem" | "desconto_max">, meta: number): Veredito {
  if (x.margem === null) return "pendente";
  // Tolerância de arredondamento: 14,996% é 15%.
  if (x.margem < meta - 0.0005 || x.desconto_max === null) return "abaixo";
  return x.desconto_max < DESCONTO_SEGURO - 0.00005 ? "sem_desconto" : "ok";
}

export function resultadoSkus(p: PainelLucro, loja: string | null = null) {
  return p.skus.filter(daLoja(loja)).map((s) => {
    const lucro = s.faturamento - s.taxas - s.imposto - s.cmv;
    return { ...s, lucro, margem: s.cmv_pendente ? null : margem(lucro, s.faturamento) };
  });
}

export interface AlertaLucro {
  id: string;
  gravidade: "critico" | "atencao";
  titulo: string;
  detalhe: string;
}

const pct = (n: number) => `${(n * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const nomePreco = (x: PrecoCanal) => [x.anuncio, x.variacao].filter(Boolean).join(" · ");

/** `hoje` vem de fora (`hojeIsoBrasil`): a tela renderiza no servidor e no cliente. */
export function alertasLucro(p: PainelLucro, hoje: string): AlertaLucro[] {
  const saida: AlertaLucro[] = [];
  const ultimo = datas(p).at(-1)!;
  const atraso = Math.round((Date.parse(`${hoje}T12:00:00Z`) - Date.parse(`${ultimo}T12:00:00Z`)) / 86_400_000);
  if (atraso > 2 && hoje.slice(0, 7) === p.mes)
    saida.push({ id: "atraso", gravidade: "atencao", titulo: `Último dia fechado há ${atraso} dias`, detalhe: "Importe o arquivo do fechamento mais recente." });

  for (const loja of p.lojas) {
    const d = dreDoDia(p, ultimo, loja);
    const m = margem(d.posAds, d.faturamento);
    if (m !== null && m < p.meta)
      saida.push({ id: `dia-${loja}`, gravidade: m < 0 ? "critico" : "atencao", titulo: `${loja}: margem de ${pct(m)} no último dia`, detalhe: `Lucro de ${brl(d.posAds)} sobre ${brl(d.faturamento)}. Meta de ${pct(p.meta)}.` });
  }

  for (const s of resultadoSkus(p)) {
    if (s.cmv_pendente) saida.push({ id: `custo-${s.loja}-${s.sku}`, gravidade: "critico", titulo: `${s.sku}: venda sem custo`, detalhe: `${s.loja}. O lucro está maior do que deveria até o custo ser informado.` });
    else if (s.margem !== null && s.margem < p.meta && (s.pedidos >= MIN_PEDIDOS_ALERTA || s.margem < 0))
      saida.push({ id: `sku-${s.loja}-${s.sku}`, gravidade: s.margem < 0 ? "critico" : "atencao", titulo: `${s.produto} (${s.sku}): margem real de ${pct(s.margem)}`, detalhe: `${s.loja}, ${s.pedidos} pedidos no mês, antes de Ads.` });
  }

  p.precos.forEach((x, i) => {
    const v = vereditoPreco(x, p.meta);
    const onde = `${x.canal} · ${x.loja}`;
    if (v === "abaixo")
      saida.push({ id: `preco-${i}`, gravidade: "critico", titulo: `${nomePreco(x)}: preço dá ${pct(x.margem!)}`, detalhe: `${onde}. Está a ${brl(x.preco)}${x.minimo ? `; o mínimo é ${brl(x.minimo)}` : ""}.` });
    if (v === "sem_desconto")
      saida.push({ id: `desc-${i}`, gravidade: "atencao", titulo: `${nomePreco(x)}: não dar cupom de 5%`, detalhe: `${onde}. O desconto máximo é ${pct(x.desconto_max!)} (mínimo ${brl(x.minimo!)}).` });
  });
  return saida.sort((a, b) => Number(b.gravidade === "critico") - Number(a.gravidade === "critico"));
}

export interface ResumoExecutivo {
  /** Mês mais recente importado. */
  mes: string;
  ultimoDia: string;
  diasFechados: number;
  dre: Dre;
  margemLiquida: number | null;
  margemPreAds: number | null;
  meta: number;
  despesasConfirmadas: boolean;
  /** Ano do mês mais recente: soma de todos os meses importados desse ano. */
  ano: { ano: string; meses: number; faturamento: number; liquido: number; diasFechados: number };
  /** Faturamento do ano no ritmo diário atual, contra a meta anual. */
  projecaoAnual: number;
  progressoMeta: number;
  /** Faturamento por dia do mês mais recente, consolidado. */
  serie: { data: string; faturamento: number; lucro: number }[];
}

/**
 * Números do topo da Visão geral, tirados do fechamento (a fonte oficial), não das vendas
 * soltas do sistema. `paineis` pode vir em qualquer ordem; só entram os do ano do mais recente.
 */
export function resumoExecutivo(paineis: PainelLucro[]): ResumoExecutivo | null {
  if (paineis.length === 0) return null;
  const ordenados = [...paineis].sort((a, b) => a.mes.localeCompare(b.mes));
  const atual = ordenados.at(-1)!;
  const ano = atual.mes.slice(0, 4);
  const doAno = ordenados.filter((p) => p.mes.startsWith(ano));
  const dre = dreDoMes(atual);
  const diasAtual = datas(atual);
  const anoTotais = doAno.reduce(
    (t, p) => {
      const d = dreDoMes(p);
      return { faturamento: t.faturamento + d.faturamento, liquido: t.liquido + d.liquido, dias: t.dias + datas(p).length };
    },
    { faturamento: 0, liquido: 0, dias: 0 },
  );
  const projecaoAnual = anoTotais.dias ? (anoTotais.faturamento / anoTotais.dias) * 365 : 0;
  return {
    mes: atual.mes,
    ultimoDia: diasAtual.at(-1)!,
    diasFechados: diasAtual.length,
    dre,
    margemLiquida: margem(dre.liquido, dre.faturamento),
    margemPreAds: margem(dre.preAds, dre.faturamento),
    meta: atual.meta,
    despesasConfirmadas: atual.despesas_confirmadas,
    ano: { ano, meses: doAno.length, faturamento: anoTotais.faturamento, liquido: anoTotais.liquido, diasFechados: anoTotais.dias },
    projecaoAnual,
    progressoMeta: anoTotais.faturamento / META_ANUAL,
    serie: porDia(atual).map((d) => ({ data: d.data, faturamento: d.faturamento, lucro: d.posAds })),
  };
}
