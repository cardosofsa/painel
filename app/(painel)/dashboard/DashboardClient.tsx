"use client";

import { dividaCartao, dividaTotalCartoes, ehCartao, limiteDisponivel, saldoDeCaixa } from "@/lib/cartao";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { useSaldoOculto } from "@/lib/hooks/useSaldoOculto";
import { ResultadoExecutivo, nomeMes } from "@/components/dashboard/ResultadoExecutivo";
import type { ResumoExecutivo } from "@/lib/painel-lucro";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card, CardEyebrow, CardTitle, HeroMetric } from "@/components/ui/Card";
import { StatusChip } from "@/components/ui/Badge";
import { Table, Thead, Th, Tr, Td } from "@/components/ui/Table";
import { formatBRL } from "@/lib/format";
import { PainelVendas } from "@/components/dashboard/PainelVendas";
import { CalendarioDashboard } from "@/components/dashboard/CalendarioDashboard";
import type { VendaRelatorio } from "@/lib/relatorios-vendas";

export interface Conta {
  id: string;
  nome: string;
  saldo: number;
  detalhe: string | null;
  /** 0092: cartão de crédito. `saldo` é a dívida em negativo. */
  tipo?: "conta" | "cartao_credito";
  limite_total?: number | null;
}

export interface ProdutoBaixoEstoque {
  id: string;
  sku: string;
  nome: string;
  estoque: number;
  estoque_minimo: number;
}

export interface PedidoPendente {
  numero: string;
  valor_total: number;
  fornecedor_nome: string;
}

export interface Vencimento {
  status: string;
  tone: "negative" | "positive" | "neutral";
  vencimento: string;
  tipo: string;
  descricao: string;
  valor: number;
}

export function DashboardClient({
  contas,
  produtosBaixoEstoque,
  pedidosPendentes,
  vencimentos,
  resumoMes,
  vendasRelatorio,
  calendario,
  resumo,
  hoje,
}: {
  /** Resultado oficial do fechamento (tabela `paineis_lucro`); null = nada importado. */
  resumo: ResumoExecutivo | null;
  hoje: string;
  /** Vendas de todas as origens (PDV, catálogo, Shopee) dos últimos ~2 meses. */
  vendasRelatorio: VendaRelatorio[];
  contas: Conta[];
  produtosBaixoEstoque: ProdutoBaixoEstoque[];
  pedidosPendentes: PedidoPendente[];
  vencimentos: Vencimento[];
  resumoMes: { comprasMes: number };
  calendario: Parameters<typeof CalendarioDashboard>[0];
}) {
  const [oculto, alternarOculto] = useSaldoOculto();
  // Saldo escondido: o valor some, o espaço e o formato continuam (a tela não pula).
  const moeda = (n: number) => (oculto ? "R$ ••••••" : formatBRL(n));
  const saldoTotal = saldoDeCaixa(contas);
  const faturasAbertas = dividaTotalCartoes(contas);
  const capitalComprometido = pedidosPendentes.reduce((acc, p) => acc + p.valor_total, 0);

  const secao = (titulo: string) => <h2 className="mt-8 mb-3 text-xs font-semibold uppercase tracking-wider text-text-tertiary">{titulo}</h2>;

  return (
    <>
      <PageHeader
        eyebrow={`Relatório gerencial · ${nomeMes(hoje.slice(0, 7))}`}
        title="Visão geral"
        descricao="Resultado oficial do fechamento, caixa, compromissos e operação, em uma página."
        actions={
          <>
            <Link href="/financeiro">
              <Button variant="secondary">Nova movimentação</Button>
            </Link>
            <Link href="/pdv">
              <Button variant="primary">Abrir PDV</Button>
            </Link>
          </>
        }
      />

      <ResultadoExecutivo resumo={resumo} />

      {secao("Caixa e compromissos")}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-5">
        <Card className="lg:col-span-3">
          <div className="flex items-start justify-between gap-2">
            <CardEyebrow>Saldo disponível em contas</CardEyebrow>
            <button
              type="button"
              onClick={alternarOculto}
              aria-pressed={oculto}
              aria-label={oculto ? "Mostrar saldo" : "Esconder saldo"}
              title={oculto ? "Mostrar saldo" : "Esconder saldo"}
              className="-mt-1 -mr-1 rounded-md p-1.5 text-text-tertiary hover:bg-surface-2 hover:text-text-primary"
            >
              {oculto ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
            </button>
          </div>
          <HeroMetric value={moeda(saldoTotal)} valorNumerico={oculto ? undefined : saldoTotal} />
          {faturasAbertas > 0 && <p className="mt-1 text-xs text-text-tertiary">Fora deste saldo: {moeda(faturasAbertas)} em faturas de cartão a pagar.</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-5 pt-5 border-t border-border">
            {contas.map((c) => (
              <div key={c.id} className="min-w-0">
                <div className="text-xs text-text-secondary mb-1 truncate">{c.nome}</div>
                {ehCartao(c) ? (
                  <>
                    <div className="font-mono text-lg text-text-primary">{moeda(limiteDisponivel(c))}</div>
                    <div className="text-xs text-text-tertiary">limite disponível · fatura {moeda(dividaCartao(c))}</div>
                  </>
                ) : (
                  <>
                    <div className="font-mono text-lg text-text-primary">{moeda(c.saldo)}</div>
                    <div className="text-xs text-text-tertiary truncate">{c.detalhe}</div>
                  </>
                )}
              </div>
            ))}
            {contas.length === 0 && <p className="text-sm text-text-tertiary">Nenhuma conta cadastrada ainda.</p>}
          </div>
        </Card>

        <Card padding="nenhum" className="lg:col-span-2 overflow-hidden">
          <div className="px-5 pt-5 pb-4 flex items-start justify-between gap-3">
            <div>
              <CardTitle>Próximos vencimentos</CardTitle>
              <p className="text-sm text-text-secondary mt-1">Contas a pagar e repasses a receber</p>
            </div>
            <Link href="/financeiro" className="text-sm text-accent hover:underline shrink-0">
              Financeiro ›
            </Link>
          </div>
          {vencimentos.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-text-tertiary">Nenhum vencimento pendente.</p>
          ) : (
            <Table>
              <Thead>
                <tr>
                  <Th>Status</Th>
                  <Th>Vencimento</Th>
                  <Th>Descrição</Th>
                  <Th align="right">Valor</Th>
                </tr>
              </Thead>
              <tbody>
                {vencimentos.map((v, i) => (
                  <Tr key={i}>
                    <Td>
                      <StatusChip label={v.status} tone={v.tone} />
                    </Td>
                    <Td mono>{v.vencimento}</Td>
                    <Td>
                      <div className="text-text-primary">{v.descricao}</div>
                      <div className="text-xs text-text-tertiary">{v.tipo}</div>
                    </Td>
                    <Td align="right" mono className={v.valor >= 0 ? "text-positive" : "text-negative"}>
                      {v.valor >= 0 ? "+" : "−"} {formatBRL(Math.abs(v.valor))}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card>
          <CardTitle>Compras em aberto</CardTitle>
          <p className="text-sm text-text-secondary mt-1 mb-4">
            {pedidosPendentes.length} {pedidosPendentes.length === 1 ? "pedido" : "pedidos"} a comprar, em trânsito ou parcial
          </p>
          <div className="font-mono text-2xl font-semibold text-text-primary">{formatBRL(capitalComprometido)}</div>
          <div className="text-xs text-text-tertiary mb-4">Compras feitas no mês: {formatBRL(resumoMes.comprasMes)}</div>
          <div className="space-y-2.5 border-t border-border pt-3">
            {pedidosPendentes.slice(0, 4).map((p) => (
              <Link key={p.numero} href="/compras" className="flex items-center justify-between gap-3 text-sm hover:text-accent">
                <span className="text-text-secondary truncate">{p.fornecedor_nome}</span>
                <span className="font-mono text-text-primary">{formatBRL(p.valor_total)}</span>
              </Link>
            ))}
            {pedidosPendentes.length === 0 && <p className="text-sm text-text-tertiary">Nenhum pedido pendente.</p>}
          </div>
        </Card>
      </div>

      {secao("Operação")}
      <PainelVendas vendas={vendasRelatorio} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2">
          <CalendarioDashboard {...calendario} />
        </div>
        <Card padding="nenhum" className="overflow-hidden flex flex-col">
          <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3">
            <div>
              <CardTitle>Estoque baixo</CardTitle>
              <p className="text-sm text-text-secondary mt-1">
                {produtosBaixoEstoque.length} {produtosBaixoEstoque.length === 1 ? "produto precisa" : "produtos precisam"} de reposição
              </p>
            </div>
            <Link href="/estoque" className="text-sm text-accent hover:underline shrink-0">
              Estoque ›
            </Link>
          </div>
          <div className="flex-1 divide-y divide-border overflow-y-auto max-h-96">
            {produtosBaixoEstoque.length === 0 && <p className="px-5 pb-4 text-sm text-text-tertiary">Tudo certo por aqui.</p>}
            {produtosBaixoEstoque.map((p) => (
              <Link
                key={p.id}
                href={`/compras?novo=${p.id}`}
                title="Criar pedido de compra"
                className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm hover:bg-surface-2"
              >
                <div className="min-w-0">
                  <div className="text-text-primary truncate">{p.nome}</div>
                  <div className="text-xs text-text-tertiary font-mono">{p.sku}</div>
                </div>
                <span className="font-mono text-negative shrink-0">
                  {p.estoque} / {p.estoque_minimo}
                </span>
              </Link>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}
