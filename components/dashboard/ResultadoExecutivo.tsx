"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Card, CardHeader, CardSubtitle, CardTitle } from "@/components/ui/Card";
import { FaturamentoLucroChart } from "@/components/charts/dinamicos";
import { classeValor, formatBRL } from "@/lib/format";
import { META_ANUAL, type ResumoExecutivo } from "@/lib/painel-lucro";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const nomeMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
const pct = (n: number | null) => (n === null ? "—" : `${(n * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
const diaCurto = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const milhar = (n: number) => (n >= 1000 ? `R$ ${(n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : formatBRL(n));

/** Um indicador no padrão de relatório de resultados: rótulo, número grande e a régua embaixo. */
function Indicador({ rotulo, valor, classe = "text-text-primary", nota }: { rotulo: string; valor: string; classe?: string; nota?: React.ReactNode }) {
  return (
    <div className="min-w-0 px-5 py-4 border-border [&:not(:first-child)]:border-t sm:[&:not(:first-child)]:border-t-0 sm:[&:nth-child(even)]:border-l lg:[&:not(:first-child)]:border-l">
      <div className="text-xs font-medium uppercase tracking-wider text-text-tertiary">{rotulo}</div>
      <div className={`mt-1.5 font-mono text-2xl font-semibold tracking-tight ${classe}`}>{valor}</div>
      {nota && <div className="mt-1 text-xs text-text-secondary">{nota}</div>}
    </div>
  );
}

/**
 * Topo da Visão geral: o resultado oficial do fechamento (o mesmo da tela Resultado), com a
 * régua das metas da empresa — margem líquida mínima e R$ 1 milhão de faturamento no ano.
 */
export function ResultadoExecutivo({ resumo }: { resumo: ResumoExecutivo | null }) {
  if (!resumo) {
    return (
      <Card className="mb-6">
        <CardTitle>Resultado do mês</CardTitle>
        <CardSubtitle>
          Nenhum fechamento importado ainda. Importe o arquivo do fechamento em{" "}
          <Link href="/lucro" className="text-accent hover:underline">
            Resultado (DRE)
          </Link>
          .
        </CardSubtitle>
      </Card>
    );
  }

  const { dre } = resumo;
  const abaixoMeta = resumo.margemLiquida !== null && resumo.margemLiquida < resumo.meta;
  const progresso = Math.min(1, Math.max(0, resumo.progressoMeta));
  const ritmoOk = resumo.projecaoAnual >= META_ANUAL;

  return (
    <section className="mb-6 space-y-5" aria-labelledby="resultado-titulo">
      <Card padding="nenhum" className="overflow-hidden">
        <CardHeader
          className="border-b border-border pb-4"
          acoes={
            <Link href="/lucro" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
              DRE completa <ArrowUpRight size={14} aria-hidden />
            </Link>
          }
        >
          <h2 id="resultado-titulo" className="text-base font-semibold tracking-tight text-text-primary first-letter:uppercase">
            Resultado de {nomeMes(resumo.mes)}
          </h2>
          <CardSubtitle>
            Fechamento oficial até {diaCurto(resumo.ultimoDia)} · {resumo.diasFechados} {resumo.diasFechados === 1 ? "dia fechado" : "dias fechados"}
            {!resumo.despesasConfirmadas && " · despesas do mês a confirmar"}
            {dre.cmvPendente && " · há venda sem custo (lucro provisório)"}
          </CardSubtitle>
        </CardHeader>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          <Indicador rotulo="Faturamento" valor={formatBRL(dre.faturamento)} nota={`${dre.pedidos.toLocaleString("pt-BR")} pedidos pagos`} />
          <Indicador rotulo="Lucro pré-Ads" valor={formatBRL(dre.preAds)} classe={classeValor(dre.preAds)} nota={`Margem ${pct(resumo.margemPreAds)} · Ads ${formatBRL(dre.ads)}`} />
          <Indicador rotulo="Lucro líquido" valor={formatBRL(dre.liquido)} classe={classeValor(dre.liquido)} nota={`Depois de Ads e ${formatBRL(dre.despesas)} de despesas`} />
          <Indicador
            rotulo="Margem líquida"
            valor={pct(resumo.margemLiquida)}
            classe={abaixoMeta ? "text-negative" : "text-text-primary"}
            nota={
              <span className={abaixoMeta ? "text-negative font-medium" : ""}>
                {abaixoMeta ? "Abaixo" : "Acima"} da meta de {pct(resumo.meta)}
              </span>
            }
          />
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2">
          <CardTitle>Faturamento e lucro por dia</CardTitle>
          <CardSubtitle className="mb-3">Lucro depois de Ads, sem as despesas do mês.</CardSubtitle>
          <FaturamentoLucroChart data={resumo.serie.map((d) => ({ dia: diaCurto(d.data), faturamento: d.faturamento, lucro: d.lucro }))} />
        </Card>

        <Card>
          <CardTitle>Meta {resumo.ano.ano}: R$ 1 milhão</CardTitle>
          <CardSubtitle>Faturamento acumulado no ano nas lojas.</CardSubtitle>
          <div className="mt-4 font-mono text-2xl font-semibold tracking-tight text-text-primary">{formatBRL(resumo.ano.faturamento)}</div>
          <div
            className="mt-3 h-2 rounded-full bg-surface-3 overflow-hidden"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progresso * 100)}
            aria-label="Progresso da meta anual"
          >
            <div className="h-full rounded-full bg-accent" style={{ width: `${progresso * 100}%` }} />
          </div>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-text-secondary">Atingido</dt>
              <dd className="font-mono text-text-primary">{pct(resumo.progressoMeta)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-text-secondary">Ritmo anual atual</dt>
              <dd className={`font-mono ${ritmoOk ? "text-positive" : "text-text-primary"}`}>{milhar(resumo.projecaoAnual)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-text-secondary">Necessário por mês</dt>
              <dd className="font-mono text-text-primary">{milhar(META_ANUAL / 12)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-text-secondary">Lucro líquido no ano</dt>
              <dd className={`font-mono ${classeValor(resumo.ano.liquido)}`}>{formatBRL(resumo.ano.liquido)}</dd>
            </div>
          </dl>
        </Card>
      </div>
    </section>
  );
}
