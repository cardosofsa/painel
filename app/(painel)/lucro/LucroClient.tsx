"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChartNoAxesCombined, CircleCheck, Upload } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card, CardEyebrow, CardHeader, CardSubtitle, CardTitle, HeroMetric } from "@/components/ui/Card";
import { Chip, ChipRow } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusChip } from "@/components/ui/Badge";
import { Table, Td, Th, Thead, Tr } from "@/components/ui/Table";
import { TabPanel, Tabs } from "@/components/ui/Tabs";
import { FaturamentoLucroChart } from "@/components/charts/dinamicos";
import { executarComToast } from "@/lib/acao-cliente";
import { classeValor, formatBRL, formatarDataHora, formatarDataIso } from "@/lib/format";
import { normalizarBusca } from "@/lib/busca";
import { alertasLucro, datas, dreDoDia, dreDoMes, margem, META_ANUAL, porDia, resultadoSkus, ritmoAnual, vereditoPreco, type Dre, type PainelLucro, type Veredito } from "@/lib/painel-lucro";
import { importarPainelLucro } from "./actions";
import { ABAS_LUCRO, type AbaLucro } from "./abas";

const pct = (n: number | null) => (n === null ? "—" : `${(n * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
const reais = (n: number | null) => (n === null ? "—" : formatBRL(n));
const nomeMes = (mes: string) => new Date(`${mes}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

export function LucroClient({ painel, anterior = null, meses, hoje, semMigracao, abaInicial }: { painel: PainelLucro | null; anterior?: PainelLucro | null; meses: string[]; hoje: string; semMigracao: boolean; abaInicial: AbaLucro }) {
  const router = useRouter();
  const [aba, setAba] = useState<AbaLucro>(abaInicial);
  const [importando, iniciar] = useTransition();
  const arquivo = useRef<HTMLInputElement>(null);
  const alertas = useMemo(() => (painel ? alertasLucro(painel, hoje) : []), [painel, hoje]);

  function importar(file: File) {
    iniciar(async () => {
      let dados: unknown = null;
      try {
        dados = JSON.parse(await file.text());
      } catch {
        // Segue com null: a validação do servidor devolve a mensagem.
      }
      const r = await executarComToast(importarPainelLucro(dados), { sucesso: (d) => `Fechamento de ${nomeMes(d.mes)} importado`, erro: "Não foi possível importar o arquivo" });
      if (r.ok) router.push(`/lucro?mes=${r.dado.mes}&aba=${aba}`);
    });
  }

  const botaoImportar = (
    <>
      <input
        ref={arquivo}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Arquivo do fechamento"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) importar(f);
          e.target.value = "";
        }}
      />
      <Button variant="secondary" loading={importando} disabled={semMigracao} onClick={() => arquivo.current?.click()}>
        <Upload size={14} /> Importar fechamento
      </Button>
    </>
  );

  if (!painel) {
    return (
      <>
        <PageHeader eyebrow="Fechamento oficial" title="Resultado" />
        <Card>
          <EmptyState
            icon={ChartNoAxesCombined}
            title={semMigracao ? "Falta preparar o banco" : "Nenhum fechamento importado"}
            description={semMigracao ? "A tela Lucro precisa da migração 0116 no Supabase." : "Importe o arquivo do fechamento (painel-AAAA-MM.json) para ver lucro, margens e alertas."}
            action={semMigracao ? undefined : botaoImportar}
          />
        </Card>
      </>
    );
  }

  const abas = ABAS_LUCRO.map((a) => (a.value === "alertas" && alertas.length ? { ...a, label: `Alertas (${alertas.length})` } : a));
  return (
    <>
      <PageHeader
        eyebrow="Fechamento oficial"
        title={`Resultado de ${nomeMes(painel.mes)}`}
        descricao={`Arquivo do fechamento gerado em ${formatarDataHora(painel.gerado_em)}.`}
        actions={
          <>
            {meses.length > 1 && (
              <select aria-label="Mês" value={painel.mes} onChange={(e) => router.push(`/lucro?mes=${e.target.value}&aba=${aba}`)} className="h-9 rounded-md border border-border bg-surface-1 px-3 text-sm text-text-primary">
                {meses.map((m) => (
                  <option key={m} value={m}>
                    {nomeMes(m)}
                  </option>
                ))}
              </select>
            )}
            {botaoImportar}
          </>
        }
      />
      <Tabs tabs={abas} value={aba} onChange={setAba} className="mb-5" />
      <TabPanel key={aba} tabValue={aba}>
        {aba === "mes" && <VisaoMes painel={painel} anterior={anterior} onAba={setAba} />}
        {aba === "dia" && <Dia painel={painel} />}
        {aba === "produtos" && <Produtos painel={painel} />}
        {aba === "dre" && <AbaDre painel={painel} />}
        {aba === "alertas" && <Alertas alertas={alertas} />}
      </TabPanel>
    </>
  );
}

/** Variação contra o mês anterior, como em relatório de resultados: seta, % e a cor do sinal. */
function Variacao({ atual, antes, pontos = false }: { atual: number | null; antes: number | null; pontos?: boolean }) {
  if (atual === null || antes === null || (!pontos && antes === 0)) return <span className="text-text-tertiary">sem comparação</span>;
  const delta = pontos ? (atual - antes) * 100 : (atual - antes) / Math.abs(antes);
  const sobe = delta >= 0;
  const texto = pontos
    ? `${sobe ? "+" : "−"}${Math.abs(delta).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} p.p.`
    : `${sobe ? "+" : "−"}${Math.abs(delta * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
  return (
    <span className={`inline-flex items-center gap-0.5 font-medium ${sobe ? "text-positive" : "text-negative"}`}>
      <span aria-hidden>{sobe ? "▲" : "▼"}</span> {texto}
    </span>
  );
}

/** De cada R$ 100 vendidos, para onde foi: uma barra só, com legenda escrita (a cor nunca é o único sinal). */
function ComposicaoVenda({ d }: { d: Dre }) {
  const f = d.faturamento || 1;
  const partes = [
    { rotulo: "Taxas do canal", valor: d.taxas, cor: "var(--grafico-1)" },
    { rotulo: "Imposto", valor: d.imposto, cor: "var(--grafico-3)" },
    { rotulo: "Custo das mercadorias", valor: d.cmv, cor: "var(--grafico-2)" },
    { rotulo: "Ads", valor: d.ads, cor: "var(--grafico-4)" },
    { rotulo: "Despesas", valor: Math.max(0, d.despesas), cor: "var(--border-forte)" },
    { rotulo: "Lucro líquido", valor: Math.max(0, d.liquido), cor: "var(--positive)" },
  ];
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-2" role="img" aria-label="Composição de cada real vendido">
        {partes.map((p) => (
          <div key={p.rotulo} style={{ width: `${(p.valor / f) * 100}%`, background: p.cor }} />
        ))}
      </div>
      <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
        {partes.map((p) => (
          <div key={p.rotulo} className="flex items-center justify-between gap-3">
            <dt className="flex items-center gap-2 text-text-secondary">
              <span aria-hidden className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: p.cor }} />
              {p.rotulo}
            </dt>
            <dd className="font-mono text-text-primary">
              R$ {((p.valor / f) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function VisaoMes({ painel, anterior, onAba }: { painel: PainelLucro; anterior: PainelLucro | null; onAba: (a: AbaLucro) => void }) {
  const d = dreDoMes(painel);
  const a = anterior ? dreDoMes(anterior) : null;
  const dias = datas(painel).length;
  const diasAnt = anterior ? datas(anterior).length : 0;
  const media = dias ? d.faturamento / dias : 0;
  const mediaAnt = a && diasAnt ? a.faturamento / diasAnt : null;
  const mLiq = margem(d.liquido, d.faturamento);
  const mLiqAnt = a ? margem(a.liquido, a.faturamento) : null;
  const lojas = painel.lojas.map((l) => ({ loja: l, dre: dreDoMes(painel, l) }));
  const skus = resultadoSkus(painel).filter((s) => !s.cmv_pendente);
  const top = [...skus].sort((x, y) => y.lucro - x.lucro).slice(0, 5);
  const piores = [...skus].filter((s) => s.pedidos >= 3 && s.margem !== null).sort((x, y) => (x.margem ?? 0) - (y.margem ?? 0)).slice(0, 5);
  const ritmo = ritmoAnual(painel);

  const indicadores = [
    { rotulo: "Faturamento", valor: formatBRL(d.faturamento), cmp: <Variacao atual={media} antes={mediaAnt} />, nota: `${formatBRL(media)} por dia · ${d.pedidos} pedidos` },
    { rotulo: "Lucro pré-Ads", valor: formatBRL(d.preAds), cls: classeValor(d.preAds), cmp: <Variacao atual={margem(d.preAds, d.faturamento)} antes={a ? margem(a.preAds, a.faturamento) : null} pontos />, nota: `Margem ${pct(margem(d.preAds, d.faturamento))}` },
    { rotulo: "Lucro líquido", valor: formatBRL(d.liquido), cls: classeValor(d.liquido), cmp: <Variacao atual={dias ? d.liquido / dias : null} antes={a && diasAnt ? a.liquido / diasAnt : null} />, nota: `${formatBRL(dias ? d.liquido / dias : 0)} por dia` },
    { rotulo: "Margem líquida", valor: pct(mLiq), cls: mLiq !== null && mLiq < painel.meta ? "text-negative" : "text-text-primary", cmp: <Variacao atual={mLiq} antes={mLiqAnt} pontos />, nota: `Meta ${pct(painel.meta)}` },
  ];

  return (
    <div className="space-y-5">
      <Card padding="nenhum" className="overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 divide-border">
          {indicadores.map((i, n) => (
            <div key={i.rotulo} className={`px-5 py-5 ${n > 0 ? "lg:border-l border-border" : ""} ${n % 2 === 1 ? "sm:border-l" : ""}`}>
              <div className="text-sm text-text-secondary">{i.rotulo}</div>
              <div className={`mt-1.5 font-mono text-[1.75rem] leading-none font-semibold tracking-[-0.02em] ${i.cls ?? "text-text-primary"}`}>{i.valor}</div>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-2 text-xs text-text-tertiary">
                {i.cmp}
                <span>{i.nota}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="border-t border-border bg-surface-2/50 px-5 py-2.5 text-xs text-text-tertiary">
          {anterior ? `Comparação com ${nomeMes(anterior.mes)}, pela média diária (os meses têm números de dias fechados diferentes).` : "Sem mês anterior importado para comparar."}
          {!painel.despesas_confirmadas && " Despesas do mês ainda a confirmar."}
          {d.cmvPendente && " Há venda sem custo: o lucro real é menor."}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <Card className="lg:col-span-3">
          <CardTitle>De cada R$ 100 vendidos</CardTitle>
          <CardSubtitle className="mb-5">Para onde foi o dinheiro do mês, na ordem da DRE.</CardSubtitle>
          <ComposicaoVenda d={d} />
        </Card>
        <Card className="lg:col-span-2">
          <CardTitle>Meta de R$ 1 milhão por ano</CardTitle>
          <CardSubtitle>No ritmo deste mês.</CardSubtitle>
          <div className="mt-4 font-mono text-[1.75rem] leading-none font-semibold tracking-[-0.02em] text-text-primary">{formatBRL(ritmo)}</div>
          <div className="mt-3 h-2 rounded-full bg-surface-3 overflow-hidden" role="progressbar" aria-label="Ritmo anual contra a meta" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((ritmo / META_ANUAL) * 100))}>
            <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (ritmo / META_ANUAL) * 100)}%` }} />
          </div>
          <p className="mt-2 text-sm text-text-secondary">
            {pct(ritmo / META_ANUAL)} da meta. Precisa de {formatBRL(META_ANUAL / 365)} por dia; hoje a média é {formatBRL(media)}.
          </p>
        </Card>
      </div>

      {lojas.length > 1 && (
        <Card padding="nenhum">
          <CardHeader acoes={<Button variant="ghost" size="sm" onClick={() => onAba("dre")}>DRE completa</Button>}>
            <CardTitle>Por loja</CardTitle>
            <CardSubtitle>Despesas compartilhadas ficam só no total da empresa.</CardSubtitle>
          </CardHeader>
          <Table>
            <Thead>
              <tr>
                <Th>Loja</Th>
                <Th align="right">Pedidos</Th>
                <Th align="right">Faturamento</Th>
                <Th align="right">% do total</Th>
                <Th align="right">Lucro após Ads</Th>
                <Th align="right">Margem</Th>
              </tr>
            </Thead>
            <tbody>
              {lojas.map(({ loja, dre }) => (
                <Tr key={loja}>
                  <Td>{loja}</Td>
                  <Td align="right" mono>{dre.pedidos}</Td>
                  <Td align="right" mono>{formatBRL(dre.faturamento)}</Td>
                  <Td align="right" mono>{pct(margem(dre.faturamento, d.faturamento))}</Td>
                  <Td align="right" mono className={classeValor(dre.posAds)}>{formatBRL(dre.posAds)}</Td>
                  <Td align="right" mono className={(margem(dre.posAds, dre.faturamento) ?? 1) < painel.meta ? "text-negative" : ""}>{pct(margem(dre.posAds, dre.faturamento))}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <RankingSkus titulo="Mais lucro no mês" subtitulo="Lucro antes de Ads, por SKU." linhas={top} meta={painel.meta} />
        <RankingSkus titulo="Margens mais apertadas" subtitulo="SKUs com 3 pedidos ou mais, antes de Ads." linhas={piores} meta={painel.meta} />
      </div>
    </div>
  );
}

function RankingSkus({ titulo, subtitulo, linhas, meta }: { titulo: string; subtitulo: string; linhas: ReturnType<typeof resultadoSkus>; meta: number }) {
  return (
    <Card padding="nenhum">
      <CardHeader>
        <CardTitle>{titulo}</CardTitle>
        <CardSubtitle>{subtitulo}</CardSubtitle>
      </CardHeader>
      {linhas.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-text-tertiary">Nada para mostrar ainda.</p>
      ) : (
        <ol className="divide-y divide-border border-t border-border">
          {linhas.map((s, i) => (
            <li key={`${s.loja}-${s.sku}`} className="flex items-center gap-3 px-5 py-3 text-sm">
              <span className="w-5 text-text-tertiary font-mono">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-text-primary">{s.produto}</div>
                <div className="text-xs text-text-tertiary truncate">
                  {s.sku} · {s.loja} · {s.pedidos} pedidos
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className={`font-mono ${classeValor(s.lucro)}`}>{formatBRL(s.lucro)}</div>
                <div className={`text-xs font-mono ${s.margem !== null && s.margem < meta ? "text-negative" : "text-text-tertiary"}`}>{pct(s.margem)}</div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function FiltroLoja({ lojas, loja, onChange }: { lojas: string[]; loja: string | null; onChange: (l: string | null) => void }) {
  return (
    <ChipRow className="mb-4">
      <Chip ativo={loja === null} onClick={() => onChange(null)}>
        Todas as lojas
      </Chip>
      {lojas.map((l) => (
        <Chip key={l} ativo={loja === l} onClick={() => onChange(l)}>
          {l}
        </Chip>
      ))}
    </ChipRow>
  );
}

function Metrica({ rotulo, valor, apoio, numero }: { rotulo: string; valor: string; apoio?: string; numero?: number }) {
  return (
    <Card>
      <CardEyebrow>{rotulo}</CardEyebrow>
      <HeroMetric value={valor} caption={apoio} valorNumerico={numero} />
    </Card>
  );
}

/** O que falta para o número ser definitivo. Vazio quando não falta nada. */
function avisos(d: Dre): string {
  return [d.cmvPendente && "Há venda sem custo: o lucro real é menor.", d.adsParcial && "Parte do gasto de Ads só existe acumulada e entra no mês, não neste dia."].filter(Boolean).join(" ");
}

function Dia({ painel }: { painel: PainelLucro }) {
  const dias = datas(painel);
  const [data, setData] = useState(dias[dias.length - 1]);
  const [loja, setLoja] = useState<string | null>(null);
  const d = dreDoDia(painel, data, loja);
  const m = margem(d.posAds, d.faturamento);
  const mes = dreDoMes(painel, loja);
  const ritmo = ritmoAnual(painel);
  const grafico = porDia(painel, loja).map((x) => ({ dia: x.data.slice(8), faturamento: x.faturamento, lucro: x.posAds }));
  const aviso = avisos(d);

  return (
    <>
      <div className="flex flex-wrap items-start gap-x-4">
        <select aria-label="Dia" value={data} onChange={(e) => setData(e.target.value)} className="h-9 mb-4 rounded-md border border-border bg-surface-1 px-3 text-sm text-text-primary">
          {[...dias].reverse().map((x) => (
            <option key={x} value={x}>
              {formatarDataIso(x)}
            </option>
          ))}
        </select>
        <FiltroLoja lojas={painel.lojas} loja={loja} onChange={setLoja} />
      </div>
      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-4">
        <Metrica rotulo="Lucro do dia" valor={formatBRL(d.posAds)} apoio={`Margem ${pct(m)}`} numero={d.posAds} />
        <Metrica rotulo="Vendas do dia" valor={formatBRL(d.faturamento)} apoio={`${d.pedidos} pedidos`} />
        <Metrica rotulo="Ads do dia" valor={formatBRL(d.ads)} apoio={d.ads > 0 ? `Vendas ÷ Ads: ${(d.faturamento / d.ads).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}x` : "Sem gasto informado"} />
        <Metrica rotulo="Imposto do dia" valor={formatBRL(d.imposto)} apoio={`${formatBRL(mes.imposto)} no mês`} />
      </div>
      {aviso && <p className="text-sm text-text-secondary mb-4">{aviso}</p>}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardTitle className="mb-4">Vendas e lucro por dia, após Ads</CardTitle>
          <FaturamentoLucroChart data={grafico} />
        </Card>
        <Card>
          <CardEyebrow>Lucro do mês</CardEyebrow>
          <HeroMetric value={formatBRL(mes.liquido)} caption={`Margem ${pct(margem(mes.liquido, mes.faturamento))} sobre ${formatBRL(mes.faturamento)}`} valorNumerico={mes.liquido} />
          <div className="mt-6">
            <CardEyebrow>Ritmo de R$ 1 milhão por ano</CardEyebrow>
            <div className="h-2 rounded-full bg-surface-2 overflow-hidden" role="progressbar" aria-label="Ritmo anual" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((ritmo / META_ANUAL) * 100))}>
              <div className="h-full bg-accent" style={{ width: `${Math.min(100, (ritmo / META_ANUAL) * 100)}%` }} />
            </div>
            <p className="text-sm text-text-secondary mt-2">
              No ritmo deste mês, a empresa venderia {formatBRL(ritmo)} em um ano ({pct(ritmo / META_ANUAL)} da meta).
            </p>
          </div>
        </Card>
      </div>
    </>
  );
}

const VEREDITOS: Record<Veredito, { rotulo: string; tone: "positive" | "negative" | "neutral" }> = {
  abaixo: { rotulo: "Abaixo da meta", tone: "negative" },
  sem_desconto: { rotulo: "Não dar desconto", tone: "negative" },
  ok: { rotulo: "Aceita cupom de 5%", tone: "positive" },
  pendente: { rotulo: "Falta custo ou taxa", tone: "neutral" },
};

function Produtos({ painel }: { painel: PainelLucro }) {
  const canais = [...new Set(painel.precos.map((p) => p.canal))];
  const [visao, setVisao] = useState<"precos" | "vendido">(painel.precos.length ? "precos" : "vendido");
  const [canal, setCanal] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Veredito | null>(null);
  const [busca, setBusca] = useState("");
  const termo = normalizarBusca(busca);
  const bate = (...campos: string[]) => !termo || normalizarBusca(campos.join(" ")).includes(termo);

  const precos = painel.precos
    .map((p) => ({ ...p, veredito: vereditoPreco(p, painel.meta) }))
    .filter((p) => (!canal || p.canal === canal) && (!filtro || p.veredito === filtro) && bate(p.anuncio, p.variacao, p.sku))
    .sort((a, b) => (a.margem ?? 9) - (b.margem ?? 9));
  const vendidos = resultadoSkus(painel)
    .filter((s) => bate(s.produto, s.sku, s.loja))
    .sort((a, b) => b.lucro - a.lucro);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar produto ou SKU" aria-label="Buscar produto ou SKU" className="h-9 w-full sm:w-64 rounded-md border border-border bg-surface-1 px-3 text-sm text-text-primary" />
        <Chip ativo={visao === "precos"} onClick={() => setVisao("precos")}>
          Preço mínimo por canal
        </Chip>
        <Chip ativo={visao === "vendido"} onClick={() => setVisao("vendido")}>
          Vendido no mês
        </Chip>
      </div>
      {visao === "precos" ? (
        <Card padding="nenhum">
          <CardHeader>
            <CardTitle>Preço mínimo por canal</CardTitle>
            <CardSubtitle>Mínimo e desconto máximo para manter {pct(painel.meta)} de margem, já com taxas, imposto e reserva de Ads.</CardSubtitle>
            <ChipRow className="mt-3">
              {canais.length > 1 &&
                canais.map((c) => (
                  <Chip key={c} ativo={canal === c} onClick={() => setCanal(canal === c ? null : c)}>
                    {c}
                  </Chip>
                ))}
              {(Object.keys(VEREDITOS) as Veredito[]).map((v) => (
                <Chip key={v} ativo={filtro === v} onClick={() => setFiltro(filtro === v ? null : v)}>
                  {VEREDITOS[v].rotulo}
                </Chip>
              ))}
            </ChipRow>
          </CardHeader>
          {precos.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-text-secondary">Nenhum anúncio com esse filtro.</p>
          ) : (
            <Table>
              <Thead>
                <tr>
                  <Th>Anúncio</Th>
                  <Th>Canal</Th>
                  <Th align="right">Preço</Th>
                  <Th align="right">Mínimo</Th>
                  <Th align="right">Desc. máx.</Th>
                  <Th align="right">Margem</Th>
                  <Th align="right">Lucro/venda</Th>
                  <Th>Situação</Th>
                </tr>
              </Thead>
              <tbody>
                {precos.map((p, i) => (
                  <Tr key={`${p.canal}-${p.anuncio}-${p.variacao}-${p.sku}-${i}`}>
                    <Td className="min-w-56">
                      {p.anuncio}
                      <div className="text-xs text-text-tertiary">{[p.variacao, p.sku].filter(Boolean).join(" · ")}</div>
                    </Td>
                    <Td className="whitespace-nowrap">{p.canal}</Td>
                    <Td align="right" mono>{formatBRL(p.preco)}</Td>
                    <Td align="right" mono>{reais(p.minimo)}</Td>
                    <Td align="right" mono>{pct(p.desconto_max)}</Td>
                    <Td align="right" mono>{pct(p.margem)}</Td>
                    <Td align="right" mono className={p.lucro === null ? "" : classeValor(p.lucro)}>{reais(p.lucro)}</Td>
                    <Td className="whitespace-nowrap">
                      <StatusChip label={VEREDITOS[p.veredito].rotulo} tone={VEREDITOS[p.veredito].tone} />
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      ) : (
        <Card padding="nenhum">
          <CardHeader>
            <CardTitle>Vendido no mês</CardTitle>
            <CardSubtitle>Margem real dos pedidos pagos, antes de Ads.</CardSubtitle>
          </CardHeader>
          <Table>
            <Thead>
              <tr>
                <Th>Produto</Th>
                <Th>Loja</Th>
                <Th align="right">Pedidos</Th>
                <Th align="right">Vendas</Th>
                <Th align="right">Lucro</Th>
                <Th align="right">Margem</Th>
              </tr>
            </Thead>
            <tbody>
              {vendidos.map((s) => (
                <Tr key={`${s.loja}-${s.sku}`}>
                  <Td className="min-w-48">
                    {s.produto}
                    <div className="text-xs text-text-tertiary">{s.sku}</div>
                  </Td>
                  <Td className="whitespace-nowrap">{s.loja}</Td>
                  <Td align="right" mono>{s.pedidos}</Td>
                  <Td align="right" mono>{formatBRL(s.faturamento)}</Td>
                  <Td align="right" mono className={classeValor(s.lucro)}>{formatBRL(s.lucro)}</Td>
                  <Td align="right" mono className={s.margem !== null && s.margem < painel.meta ? "text-negative" : ""}>{s.cmv_pendente ? "Sem custo" : pct(s.margem)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}

const LINHAS_DRE: { rotulo: string; valor: (d: Dre) => number; total?: boolean }[] = [
  { rotulo: "Faturamento", valor: (d) => d.faturamento, total: true },
  { rotulo: "Taxas do canal", valor: (d) => -d.taxas },
  { rotulo: "Imposto", valor: (d) => -d.imposto },
  { rotulo: "Custo das mercadorias", valor: (d) => -d.cmv },
  { rotulo: "Lucro antes de Ads", valor: (d) => d.preAds, total: true },
  { rotulo: "Ads", valor: (d) => -d.ads },
  { rotulo: "Lucro após Ads", valor: (d) => d.posAds, total: true },
  { rotulo: "Despesas (créditos e vendas diretas somam)", valor: (d) => -d.despesas },
  { rotulo: "Lucro líquido", valor: (d) => d.liquido, total: true },
];

function AbaDre({ painel }: { painel: PainelLucro }) {
  const colunas = [...painel.lojas.map((l) => ({ nome: l, dre: dreDoMes(painel, l) })), { nome: "Total", dre: dreDoMes(painel) }];
  const total = colunas[colunas.length - 1].dre;
  return (
    <>
      <Card padding="nenhum" className="mb-4">
        <CardHeader>
          <CardTitle>Resultado do mês</CardTitle>
          <CardSubtitle>
            {painel.despesas_confirmadas ? "Despesas do mês confirmadas." : "Provisório: as despesas do mês ainda não foram confirmadas."} Afiliados entram no fim do mês. Despesas compartilhadas aparecem só no total.
          </CardSubtitle>
        </CardHeader>
        <Table>
          <Thead>
            <tr>
              <Th>Linha</Th>
              {colunas.map((c) => (
                <Th key={c.nome} align="right">
                  {c.nome}
                </Th>
              ))}
              <Th align="right">% das vendas</Th>
            </tr>
          </Thead>
          <tbody>
            {LINHAS_DRE.map((l) => (
              <Tr key={l.rotulo}>
                <Td className={l.total ? "font-semibold" : "text-text-secondary"}>{l.rotulo}</Td>
                {colunas.map((c) => (
                  <Td key={c.nome} align="right" mono className={l.total ? "font-semibold" : ""}>
                    {formatBRL(l.valor(c.dre) || 0)}
                  </Td>
                ))}
                <Td align="right" mono>{pct(margem(l.valor(total), total.faturamento))}</Td>
              </Tr>
            ))}
            <Tr>
              <Td className="font-semibold">Margem líquida</Td>
              {colunas.map((c) => (
                <Td key={c.nome} align="right" mono className="font-semibold">
                  {pct(margem(c.dre.liquido, c.dre.faturamento))}
                </Td>
              ))}
              <Td align="right">{""}</Td>
            </Tr>
          </tbody>
        </Table>
      </Card>
      <Card padding="nenhum">
        <CardHeader>
          <CardTitle>Dia a dia</CardTitle>
          <CardSubtitle>Dia com * tem Ads que a Shopee só informou acumulado. Esse gasto está no mês, não no dia.</CardSubtitle>
        </CardHeader>
        <Table>
          <Thead>
            <tr>
              <Th>Dia</Th>
              <Th align="right">Pedidos</Th>
              <Th align="right">Vendas</Th>
              <Th align="right">Ads</Th>
              <Th align="right">Lucro</Th>
              <Th align="right">Margem</Th>
            </tr>
          </Thead>
          <tbody>
            {porDia(painel)
              .reverse()
              .map((d) => (
                <Tr key={d.data}>
                  <Td className="whitespace-nowrap">
                    {formatarDataIso(d.data)}
                    {d.adsParcial && " *"}
                  </Td>
                  <Td align="right" mono>{d.pedidos}</Td>
                  <Td align="right" mono>{formatBRL(d.faturamento)}</Td>
                  <Td align="right" mono>{formatBRL(d.ads)}</Td>
                  <Td align="right" mono className={classeValor(d.posAds)}>{formatBRL(d.posAds)}</Td>
                  <Td align="right" mono>{pct(margem(d.posAds, d.faturamento))}</Td>
                </Tr>
              ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}

function Alertas({ alertas }: { alertas: ReturnType<typeof alertasLucro> }) {
  if (!alertas.length)
    return (
      <Card>
        <EmptyState icon={CircleCheck} title="Nenhum alerta" description="Margens, preços e custos estão dentro da meta neste fechamento." />
      </Card>
    );
  return (
    <Card padding="nenhum">
      <ul className="divide-y divide-border">
        {alertas.map((a) => (
          <li key={a.id} className="flex items-start justify-between gap-4 px-5 py-3.5">
            <div className="min-w-0">
              <div className="text-sm font-medium text-text-primary">{a.titulo}</div>
              <div className="text-sm text-text-secondary mt-0.5">{a.detalhe}</div>
            </div>
            <StatusChip label={a.gravidade === "critico" ? "Corrigir" : "Atenção"} tone={a.gravidade === "critico" ? "negative" : "neutral"} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
