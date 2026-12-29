import { semVariacoesFilhas } from "@/lib/variacoes-consulta";
import { createClient } from "@/lib/supabase/server";
import { podeVencer, type ContaTalvezRepasse } from "@/lib/repasse-marketplace";
import { carregarVendasRelatorio } from "@/lib/relatorios-servidor";
import { hojeIsoBrasil, formatarDataIso } from "@/lib/format";
import { carregarFontesPeriodo } from "@/lib/calendario-servidor";
import { CAMADAS_PADRAO, diasAte, type Camada } from "@/lib/calendario-dashboard";
import { buscarEmLotes } from "@/lib/lotes";
import { resumoExecutivo, type PainelLucro } from "@/lib/painel-lucro";
import { painelLucroSchema } from "@/lib/validacao";
import { DashboardClient, type ProdutoBaixoEstoque, type Vencimento } from "./DashboardClient";
import type { Metadata } from "next";
import { carregarCamposCartao, comCamposCartao } from "@/lib/contas-cartao-servidor";

export const metadata: Metadata = { title: "Visão geral" };

function rotuloVencimento(dataVencimento: string): { status: string; tone: "negative" | "positive" | "neutral" } {
  // Hoje no Brasil: o relógio do servidor é UTC e, depois das 21h, "vence amanhã" virava "vence hoje".
  const diffDias = diasAte(hojeIsoBrasil(), dataVencimento.slice(0, 10));

  if (diffDias < 0) return { status: "Atrasado", tone: "negative" };
  if (diffDias === 0) return { status: "Vence hoje", tone: "negative" };
  if (diffDias === 1) return { status: "Vence amanhã", tone: "negative" };
  if (diffDias <= 7) return { status: `Em ${diffDias} dias`, tone: "positive" };
  return { status: "Programado", tone: "neutral" };
}

export default async function DashboardPage() {
  const supabase = await createClient();

  // Datas pelo calendário de Brasília: o servidor roda em UTC, e depois das 21h o "hoje"
  // dele já é amanhã (as vendas da noite caíam fora de "hoje" e o dia 1º sumia do mês).
  const hojeBr = hojeIsoBrasil();
  const inicioMesIso = `${hojeBr.slice(0, 7)}-01`;

  // Calendário: o mês de hoje (no Brasil) e o seguinte, para "Próximos 30 dias".
  const [anoCal, mesCal] = hojeBr.split("-").map(Number);
  const inicioCalendario = `${hojeBr.slice(0, 7)}-01`;
  const fimSeguinte = new Date(anoCal, mesCal + 1, 0);
  const fimCalendario = `${fimSeguinte.getFullYear()}-${String(fimSeguinte.getMonth() + 1).padStart(2, "0")}-${String(fimSeguinte.getDate()).padStart(2, "0")}`;

  // 0092: campos de cartão em consulta à parte (sem a migração, tudo segue como conta comum).
  const camposCartaoPromessa = carregarCamposCartao(supabase);

  const [
    contasRes,
    produtosRes,
    pedidosRes,
    fornecedoresRes,
    cprRes,
    comprasMesRes,
    fontesCalendario,
    vendasRelatorio,
    perfilRes,
    paineisRes,
  ] = await Promise.all([
      supabase.from("contas").select("id, nome, saldo, detalhe").order("nome"),
      // Só os candidatos a "Estoque baixo" (ativo e com mínimo definido — a comparação
      // `estoque <= estoque_minimo` é entre colunas, fica para depois), em lotes: antes era a
      // tabela inteira, cortada calada em 1000 linhas pelo PostgREST.
      buscarEmLotes<ProdutoBaixoEstoque>(async (de, ate) => {
        // Variação (0084) não entra: o estoque dela é derivado do pai.
        const r = await semVariacoesFilhas((filtrar) => {
          const q = supabase.from("produtos").select("id, sku, nome, estoque, estoque_minimo", { count: "exact" }).eq("ativo", true).gt("estoque_minimo", 0);
          return (filtrar ? q.is("produto_pai_id", null) : q).order("estoque_minimo", { ascending: false }).order("id").range(de, ate);
        });
        return { data: r.data, error: r.error, count: r.count };
      }),
      supabase
        .from("pedidos_compra")
        .select("id, numero, valor_total, status, fornecedor_id")
        // Em aberto = para comprar, em trânsito ou parcial (0042).
        .in("status", ["pendente", "em_transito", "parcial"]),
      supabase.from("fornecedores").select("id, nome"),
      supabase
        .from("contas_a_pagar_receber")
        // `*`: valor_pago (pagamento parcial) só existe a partir da 0064. Folga para tirar os
        // repasses que aguardam a conclusão do pedido (0085) e ainda sobrar 8.
        .select("*")
        .eq("status", "pendente")
        .order("data_vencimento")
        .limit(60),
      buscarEmLotes((de, ate) => supabase.from("pedidos_compra").select("valor_total", { count: "exact" }).gte("data_pedido", inicioMesIso).order("id").range(de, ate)),
      // O resto do calendário (os outros meses) vem sob demanda, ao navegar.
      carregarFontesPeriodo(supabase, inicioCalendario, fimCalendario),
      // Todas as origens (PDV, catálogo, Shopee) para o painel de vendas: este mês + o anterior.
      carregarVendasRelatorio(supabase, 62),
      // Primeiros passos: o que já está configurado. `*`: onboarding_oculto só a partir da 0065.
      supabase.from("perfil_negocio").select("*").maybeSingle(),
      // Resultado oficial (fechamento): os meses do ano corrente e do anterior; o resumo usa
      // o mais recente e soma o ano dele. Sem a 0116, só não aparece.
      supabase.from("paineis_lucro").select("dados").gte("mes", `${Number(hojeBr.slice(0, 4)) - 1}-01`).order("mes", { ascending: false }).limit(24),
    ]);

  const perfil = perfilRes.data as Record<string, unknown> | null;
  const paineis = (paineisRes.data ?? []).flatMap((l) => {
    const r = painelLucroSchema.safeParse(l.dados);
    return r.success ? [r.data as PainelLucro] : [];
  });

  if (contasRes.error) throw new Error(contasRes.error.message);
  if (produtosRes.error) throw new Error(produtosRes.error.message);
  if (pedidosRes.error) throw new Error(pedidosRes.error.message);
  if (fornecedoresRes.error) throw new Error(fornecedoresRes.error.message);
  if (cprRes.error) throw new Error(cprRes.error.message);
  if (comprasMesRes.error) throw new Error(comprasMesRes.error.message);

  const resumoMes = {
    comprasMes: (comprasMesRes.data ?? []).reduce((acc, p) => acc + p.valor_total, 0),
  };

  // Mesma regra do alerta de estoque mínimo (gatilho da 0034): produto ativo, com mínimo
  // definido e no mínimo ou abaixo. Antes entrava produto inativo e mínimo 0 com estoque 0.
  // (ativo e mínimo > 0 já vieram filtrados no banco.)
  const produtosBaixoEstoque = produtosRes.data.filter((p) => p.estoque <= p.estoque_minimo);

  const fornecedoresPorId = new Map((fornecedoresRes.data ?? []).map((f) => [f.id, f.nome]));
  const pedidosPendentes = (pedidosRes.data ?? []).map((p) => ({
    numero: p.numero,
    valor_total: p.valor_total,
    fornecedor_nome: (p.fornecedor_id && fornecedoresPorId.get(p.fornecedor_id)) ?? "—",
  }));

  const vencimentos: Vencimento[] = (cprRes.data ?? [])
    .filter((c) => podeVencer(c as ContaTalvezRepasse))
    .slice(0, 8)
    .map((c) => {
    const { status, tone } = rotuloVencimento(c.data_vencimento);
    return {
      status,
      tone,
      vencimento: formatarDataIso(c.data_vencimento),
      tipo: c.tipo === "pagar" ? "A Pagar" : "A Receber",
      descricao: c.descricao,
      // O que ainda falta (pagamento parcial, 0064/0083), nos dois sentidos.
      valor: (c.tipo === "pagar" ? -1 : 1) * Math.max(0, Number(c.valor) - Number(c.valor_pago ?? 0)),
    };
  });

  const camadasSalvas = Array.isArray(perfil?.calendario_camadas) ? (perfil.calendario_camadas as Camada[]).filter((c) => CAMADAS_PADRAO.includes(c)) : null;
  const calendario = {
    hoje: hojeBr,
    ufInicial: (perfil?.calendario_uf as string | null) ?? null,
    ufEmpresa: ((perfil?.uf as string | null) ?? "").toUpperCase() || null,
    camadasIniciais: camadasSalvas ?? CAMADAS_PADRAO,
    fontesIniciais: fontesCalendario,
  };

  return (
    <DashboardClient
      contas={comCamposCartao(contasRes.data ?? [], await camposCartaoPromessa)}
      produtosBaixoEstoque={produtosBaixoEstoque}
      pedidosPendentes={pedidosPendentes}
      vencimentos={vencimentos}
      resumoMes={resumoMes}
      calendario={calendario}
      vendasRelatorio={vendasRelatorio}
      resumo={resumoExecutivo(paineis)}
      hoje={hojeBr}
    />
  );
}
