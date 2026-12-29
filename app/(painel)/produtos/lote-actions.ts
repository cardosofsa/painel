"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { lancarErroSupabase } from "@/lib/erros";
import { validar } from "@/lib/validacao";
import { comResultado } from "@/lib/acao";
import { chaveVinculoAnuncio } from "@/lib/marketplace/anuncios-mapeamento";
import { lerLoteCadastro, nomeVariacao, precoBase, saldoPelaShopee, skuDaVariacao, type LinhaLote } from "@/lib/marketplace/cadastro-lote";

type Cliente = Awaited<ReturnType<typeof createClient>>;

interface AnuncioLote {
  id: string;
  loja_id: string;
  sku: string | null;
  nome: string | null;
  sku_modelo: string | null;
  sku_principal: string | null;
  nome_item: string | null;
  variacao: string | null;
  produto_id: string | null;
  preco_atual: number | null;
  estoque_shopee: number | null;
  imagem_url: string | null;
}

interface ProdutoLote {
  id: string;
  sku: string;
  nome: string;
  produto_pai_id: string | null;
  quantidade_por_unidade: number | null;
  variante_nome: string | null;
  custo_manual: number | null;
  preco_venda: number;
}

export interface ResultadoLote {
  simulado: boolean;
  produtosNovos: string[];
  variacoesNovas: number;
  anunciosVinculados: number;
  pedidosRecalculados: number;
  avisos: string[];
  erros: string[];
}

const entradaSchema = z.object({ texto: z.string().max(200_000, "Texto grande demais"), simular: z.boolean() });

/**
 * Cadastra os produtos que faltam a partir dos anúncios sem vínculo e já vincula cada anúncio
 * à variação certa (produto base + variações por quantidade, 0084). Tudo pela sessão do
 * usuário: a trava é o RLS de `produtos`/`marketplace_anuncios` e as RPCs que já existem.
 *
 * Ordem por produto: cria o base com estoque 0 → grava as variações → vincula os anúncios
 * (`revincular_itens_marketplace`, que também recalcula os pedidos antigos e baixa o que
 * eles já tinham vendido, travando em 0) → registra uma ENTRADA com o saldo que a Shopee
 * mostra hoje. Assim o saldo final é o da loja, sem descontar duas vezes a venda antiga.
 *
 * Não envia nada para a Shopee: o envio de estoque só sai com o envio automático ligado.
 */
export async function cadastrarPelosAnuncios(texto: string, simular: boolean) {
  return comResultado(async (): Promise<ResultadoLote> => {
    const v = validar(entradaSchema, { texto, simular });
    const leitura = lerLoteCadastro(v.texto);
    const r: ResultadoLote = { simulado: v.simular, produtosNovos: [], variacoesNovas: 0, anunciosVinculados: 0, pedidosRecalculados: 0, avisos: [], erros: [...leitura.erros] };
    if (leitura.linhas.length === 0) {
      if (!r.erros.length) r.erros.push("Cole ao menos uma linha.");
      return r;
    }
    const supabase = await createClient();

    const [anunciosRes, produtosRes, categoriasRes, perfilRes] = await Promise.all([
      supabase.from("marketplace_anuncios").select("id, loja_id, sku, nome, sku_modelo, sku_principal, nome_item, variacao, produto_id, preco_atual, estoque_shopee, imagem_url"),
      supabase.from("produtos").select("id, sku, nome, produto_pai_id, quantidade_por_unidade, variante_nome, custo_manual, preco_venda"),
      supabase.from("categorias").select("id, nome"),
      supabase.from("perfil_negocio").select("aliquota_das").maybeSingle(),
    ]);
    if (anunciosRes.error) lancarErroSupabase(anunciosRes.error);
    if (produtosRes.error) lancarErroSupabase(produtosRes.error);
    if (categoriasRes.error) lancarErroSupabase(categoriasRes.error);
    const impostoPct = Number(perfilRes.data?.aliquota_das ?? 0) / 100;

    // Anúncios SEM vínculo, pela mesma chave que o mapeamento manual grava.
    const semVinculo = new Map<string, (AnuncioLote & { chave: string })[]>();
    for (const a of (anunciosRes.data ?? []) as AnuncioLote[]) {
      if (a.produto_id) continue;
      const chave = chaveVinculoAnuncio(a);
      if (!chave) continue;
      const k = chave.toLowerCase();
      semVinculo.set(k, [...(semVinculo.get(k) ?? []), { ...a, chave }]);
    }
    const produtos = (produtosRes.data ?? []) as ProdutoLote[];
    const porSku = new Map(produtos.map((p) => [p.sku.toLowerCase(), p]));
    const usados = new Set(produtos.map((p) => p.sku.toLowerCase()));
    const categorias = new Map(((categoriasRes.data ?? []) as { id: string; nome: string }[]).map((c) => [c.nome.trim().toLowerCase(), c.id]));

    const grupos = new Map<string, LinhaLote[]>();
    for (const l of leitura.linhas) grupos.set(l.skuBase.toLowerCase(), [...(grupos.get(l.skuBase.toLowerCase()) ?? []), l]);

    for (const linhas of grupos.values()) {
      const base = linhas[0];
      try {
        const casados = linhas.map((l) => ({ l, anuncios: semVinculo.get(l.skuAnuncio.toLowerCase()) ?? [] }));
        for (const c of casados) if (!c.anuncios.length) r.avisos.push(`${c.l.skuAnuncio}: nenhum anúncio sem vínculo com esse SKU (já vinculado ou não detectado).`);
        const comAnuncio = casados.filter((c) => c.anuncios.length);
        if (!comAnuncio.length) continue;

        const existente = porSku.get(base.skuBase.toLowerCase()) ?? null;
        if (existente?.produto_pai_id) {
          r.erros.push(`${base.skuBase}: esse SKU já é uma variação de outro produto. Use o SKU do produto principal.`);
          continue;
        }
        const filhos = existente ? produtos.filter((p) => p.produto_pai_id === existente.id) : [];
        if (existente && filhos.length === 0) {
          r.erros.push(`${base.skuBase}: o produto já existe sem variações. Crie as variações na tela do produto e mapeie à mão.`);
          continue;
        }

        const porQtd = new Map<number, { preco: number | null; skuAnuncio: string }>();
        for (const c of comAnuncio) {
          const precos = c.anuncios.map((a) => (a.preco_atual != null ? Number(a.preco_atual) : null)).filter((p): p is number => p != null && p > 0);
          const atual = porQtd.get(c.l.quantidade);
          const menor = precos.length ? Math.min(...precos) : null;
          if (!atual) porQtd.set(c.l.quantidade, { preco: menor, skuAnuncio: c.l.skuAnuncio });
          else if (menor != null && (atual.preco == null || menor < atual.preco)) atual.preco = menor;
        }
        const filhoPorQtd = new Map(filhos.map((f) => [Number(f.quantidade_por_unidade), f]));
        const novas = [...porQtd.entries()]
          .filter(([q]) => !filhoPorQtd.has(q))
          .sort(([a], [b]) => a - b)
          .map(([q, info]) => ({ variante_nome: nomeVariacao(q), quantidade: q, sku: skuDaVariacao(base.skuBase, q, info.skuAnuncio, usados), custo_manual: null, preco_venda: info.preco ?? 0 }));
        const semPreco = novas.filter((n) => n.preco_venda === 0).length;
        if (semPreco) r.avisos.push(`${base.skuBase}: ${semPreco} variação(ões) sem preço lido da Shopee (ficou R$ 0,00).`);
        r.variacoesNovas += novas.length;
        const nAnuncios = comAnuncio.reduce((s, c) => s + c.anuncios.length, 0);
        if (!existente) r.produtosNovos.push(`${base.skuBase} · ${base.nome}`);
        if (v.simular) {
          r.anunciosVinculados += nAnuncios;
          continue;
        }

        // 1) Produto base (estoque 0 até o fim, ver acima).
        let paiId = existente?.id ?? null;
        if (!paiId) {
          let categoriaId: string | null = null;
          if (base.categoria) {
            categoriaId = categorias.get(base.categoria.toLowerCase()) ?? null;
            if (!categoriaId) {
              const { data: cat, error: eCat } = await supabase.from("categorias").insert({ nome: base.categoria }).select("id").single();
              if (eCat) lancarErroSupabase(eCat);
              categoriaId = (cat as { id: string }).id;
              categorias.set(base.categoria.toLowerCase(), categoriaId);
            }
          }
          const imagem = comAnuncio.flatMap((c) => c.anuncios).find((a) => a.imagem_url)?.imagem_url ?? null;
          const precoPai = precoBase(comAnuncio.flatMap((c) => c.anuncios.map((a) => ({ quantidade: c.l.quantidade, preco: a.preco_atual != null ? Number(a.preco_atual) : null }))));
          const { data: novo, error: eNovo } = await supabase
            .from("produtos")
            .insert({ sku: base.skuBase, nome: base.nome, custo_base: base.custo, preco_venda: precoPai, estoque: 0, categoria_id: categoriaId, ativo: true, tipo: "produto", imagem_url: imagem })
            .select("id")
            .single();
          if (eNovo) lancarErroSupabase(eNovo);
          paiId = (novo as { id: string }).id;
          usados.add(base.skuBase.toLowerCase());
        }

        // 2) Variações: a RPC grava a lista inteira (remove o que não vier), então vão as antigas junto.
        if (novas.length) {
          const lista = [
            ...filhos.map((f) => ({ id: f.id, variante_nome: f.variante_nome ?? nomeVariacao(Number(f.quantidade_por_unidade)), quantidade: Number(f.quantidade_por_unidade), sku: f.sku, custo_manual: f.custo_manual, preco_venda: Number(f.preco_venda) })),
            ...novas,
          ];
          const { error: eVar } = await supabase.rpc("salvar_variacoes_produto", { p_pai: paiId, p_variacoes: lista });
          if (eVar) lancarErroSupabase(eVar);
        }
        const { data: filhosAgora, error: eFilhos } = await supabase.from("produtos").select("id, quantidade_por_unidade").eq("produto_pai_id", paiId);
        if (eFilhos) lancarErroSupabase(eFilhos);
        const idPorQtd = new Map(((filhosAgora ?? []) as { id: string; quantidade_por_unidade: number }[]).map((f) => [Number(f.quantidade_por_unidade), f.id]));

        // 3) Vínculos.
        for (const c of comAnuncio) {
          const alvo = idPorQtd.get(c.l.quantidade);
          if (!alvo) {
            r.erros.push(`${c.l.skuAnuncio}: a variação de ${c.l.quantidade} un. não foi criada.`);
            continue;
          }
          for (const a of c.anuncios) {
            const { data: rv, error: eRv } = await supabase.rpc("revincular_itens_marketplace", { p_loja_id: a.loja_id, p_sku: a.chave, p_produto_id: alvo, p_imposto_pct: impostoPct });
            if (eRv) lancarErroSupabase(eRv);
            const { error: eUp } = await supabase.from("marketplace_anuncios").update({ produto_id: alvo, pendente: true, atualizado_em: new Date().toISOString() }).eq("id", a.id);
            if (eUp) lancarErroSupabase(eUp);
            r.anunciosVinculados++;
            r.pedidosRecalculados += Number((rv as { pedidos?: number } | null)?.pedidos ?? 0);
          }
        }

        // 4) Saldo inicial = o que a Shopee mostra hoje (só no produto novo).
        if (!existente) {
          const saldo = saldoPelaShopee(comAnuncio.flatMap((c) => c.anuncios.map((a) => ({ quantidade: c.l.quantidade, estoque: a.estoque_shopee != null ? Number(a.estoque_shopee) : null }))));
          await zerarEEntrar(supabase, paiId, saldo);
          if (saldo == null) r.avisos.push(`${base.skuBase}: a Shopee não informou estoque; ficou 0.`);
        }
      } catch (e) {
        r.erros.push(`${base.skuBase}: ${e instanceof Error ? e.message : "falhou"}`);
      }
    }

    if (!v.simular) {
      for (const p of ["/produtos", "/produtos/mapeamento", "/estoque", "/pdv", "/catalogo", "/vendas", "/precificacao", "/dashboard"]) revalidatePath(p);
    }
    return r;
  });
}

/** Leva o saldo do produto novo ao valor da Shopee com movimentações registradas (auditáveis). */
async function zerarEEntrar(supabase: Cliente, produtoId: string, saldo: number | null) {
  const { data, error } = await supabase.from("produtos").select("estoque").eq("id", produtoId).single();
  if (error) lancarErroSupabase(error);
  const atual = Number((data as { estoque: number }).estoque ?? 0);
  const alvo = Math.max(0, Math.floor(saldo ?? 0));
  if (atual === alvo) return;
  const tipo = alvo > atual ? "entrada" : "saida";
  const { error: eMov } = await supabase.rpc("registrar_movimentacao_estoque", {
    p_produto_id: produtoId,
    p_tipo: tipo,
    p_quantidade: Math.abs(alvo - atual),
    p_motivo: "Saldo inicial pelo estoque atual da Shopee (cadastro pelos anúncios)",
  });
  if (eMov) lancarErroSupabase(eMov);
}

/**
 * "Usar fotos dos anúncios": produto (sem variação) sem foto ganha a foto de um anúncio vinculado
 * a ele ou a uma variação dele. A vitrine, o PDV e o catálogo leem `produtos.imagem_url`; as
 * variações herdam a do pai (0084). Não troca foto que já existe.
 */
export async function preencherFotosPelosAnuncios() {
  return comResultado(async (): Promise<{ atualizados: number }> => {
    const supabase = await createClient();
    const [prodRes, anRes] = await Promise.all([
      supabase.from("produtos").select("id, produto_pai_id, imagem_url"),
      supabase.from("marketplace_anuncios").select("produto_id, imagem_url").not("produto_id", "is", null).not("imagem_url", "is", null),
    ]);
    if (prodRes.error) lancarErroSupabase(prodRes.error);
    if (anRes.error) lancarErroSupabase(anRes.error);
    const prods = (prodRes.data ?? []) as { id: string; produto_pai_id: string | null; imagem_url: string | null }[];
    const paiDe = new Map(prods.map((p) => [p.id, p.produto_pai_id ?? p.id]));
    const foto = new Map<string, string>();
    for (const a of (anRes.data ?? []) as { produto_id: string; imagem_url: string }[]) {
      const alvo = paiDe.get(a.produto_id);
      if (alvo && !foto.has(alvo) && /^https:\/\/([a-z0-9-]+\.)*(susercontent\.com|shopee\.com\.br|mlstatic\.com)\//i.test(a.imagem_url)) foto.set(alvo, a.imagem_url);
    }
    let atualizados = 0;
    for (const p of prods) {
      if (p.produto_pai_id || p.imagem_url) continue;
      const url = foto.get(p.id);
      if (!url) continue;
      const { error } = await supabase.from("produtos").update({ imagem_url: url }).eq("id", p.id).is("imagem_url", null);
      if (error) lancarErroSupabase(error);
      atualizados++;
    }
    for (const c of ["/produtos", "/pdv", "/catalogo", "/estoque"]) revalidatePath(c);
    return { atualizados };
  });
}
