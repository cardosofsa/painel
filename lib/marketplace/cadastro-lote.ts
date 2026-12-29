/**
 * "Cadastrar pelos anúncios" (Mapeamento de Anúncio). PURO, coberto por `cadastro-lote.test.ts`.
 *
 * Uma linha por SKU de anúncio: `sku_anuncio;sku_base;quantidade;nome;custo;categoria`.
 * Cada SKU base vira UM produto (o estoque físico) e cada quantidade vira uma variação dele
 * (0084: vender 1 un. da variação baixa N do produto). Não cria kit de itens diferentes: um
 * anúncio que junta produtos distintos fica de fora e é mapeado à mão.
 */

export interface LinhaLote {
  /** Número da linha no texto colado (para a mensagem de erro). */
  linha: number;
  skuAnuncio: string;
  skuBase: string;
  quantidade: number;
  nome: string;
  /** Custo de UMA unidade do produto base. */
  custo: number;
  categoria: string | null;
}

export interface LeituraLote {
  linhas: LinhaLote[];
  erros: string[];
}

const MAX_LINHAS = 600;

function numeroBr(v: string): number {
  const limpo = v.trim().replace(/^R\$\s*/i, "");
  // "1.234,56" → 1234.56; "12,5" → 12.5; "12.5" → 12.5
  const normal = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo;
  return normal === "" ? Number.NaN : Number(normal);
}

/** Lê o texto colado. Aceita `;` ou tab, ignora linha vazia, `#` comentário e o cabeçalho. */
export function lerLoteCadastro(texto: string): LeituraLote {
  const linhas: LinhaLote[] = [];
  const erros: string[] = [];
  const bases = new Map<string, { nome: string; custo: number }>();
  const vistos = new Set<string>();
  const brutas = texto.split(/\r?\n/);
  for (let i = 0; i < brutas.length; i++) {
    const bruta = brutas[i].trim();
    const n = i + 1;
    if (!bruta || bruta.startsWith("#")) continue;
    const partes = bruta.split(bruta.includes("\t") ? "\t" : ";").map((p) => p.trim());
    if (/^sku[_ ]?an/i.test(partes[0] ?? "")) continue;
    if (partes.length < 5) {
      erros.push(`Linha ${n}: faltam colunas (sku_anuncio;sku_base;quantidade;nome;custo).`);
      continue;
    }
    const [skuAnuncio, skuBase, qtd, nome, custoTxt, categoria] = partes;
    const quantidade = Number(qtd);
    const custo = numeroBr(custoTxt);
    if (!skuAnuncio || !skuBase) {
      erros.push(`Linha ${n}: informe o SKU do anúncio e o SKU base.`);
      continue;
    }
    if (skuAnuncio.length > 300 || skuBase.length > 80) {
      erros.push(`Linha ${n}: SKU longo demais.`);
      continue;
    }
    if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 1000) {
      erros.push(`Linha ${n}: quantidade precisa ser um número inteiro de 1 a 1000.`);
      continue;
    }
    if (!nome || nome.length > 200) {
      erros.push(`Linha ${n}: informe o nome do produto (até 200 letras).`);
      continue;
    }
    if (!Number.isFinite(custo) || custo <= 0 || custo > 100_000) {
      erros.push(`Linha ${n}: custo inválido. Produto sem custo confirmado fica de fora (desconhecido não vira zero).`);
      continue;
    }
    const chaveAnuncio = skuAnuncio.toLowerCase();
    if (vistos.has(chaveAnuncio)) {
      erros.push(`Linha ${n}: o SKU de anúncio ${skuAnuncio} aparece duas vezes.`);
      continue;
    }
    const chaveBase = skuBase.toLowerCase();
    const anterior = bases.get(chaveBase);
    if (anterior && Math.abs(anterior.custo - custo) > 0.0001) {
      erros.push(`Linha ${n}: o SKU base ${skuBase} já veio com outro custo (${anterior.custo}).`);
      continue;
    }
    if (!anterior) bases.set(chaveBase, { nome, custo });
    vistos.add(chaveAnuncio);
    linhas.push({ linha: n, skuAnuncio, skuBase, quantidade, nome: anterior?.nome ?? nome, custo, categoria: categoria ? categoria.slice(0, 80) : null });
    if (linhas.length > MAX_LINHAS) {
      erros.push(`No máximo ${MAX_LINHAS} linhas por vez.`);
      return { linhas: [], erros };
    }
  }
  return { linhas, erros };
}

/** Nome da variação por quantidade. */
export function nomeVariacao(quantidade: number): string {
  return quantidade === 1 ? "Unidade" : `Kit ${quantidade}`;
}

/**
 * SKU da variação nova: o do próprio anúncio quando está livre (a próxima detecção casa sozinha),
 * senão `BASE-UN`/`BASE-KITn`, senão `BASE-Qn`. `usados` em minúsculas e é atualizado.
 */
export function skuDaVariacao(base: string, quantidade: number, skuAnuncio: string | null, usados: Set<string>): string {
  const candidatos = [skuAnuncio, quantidade === 1 ? `${base}-UN` : `${base}-KIT${quantidade}`, `${base}-Q${quantidade}`].filter((s): s is string => !!s && s.length <= 80);
  for (const c of candidatos) {
    if (c.toLowerCase() === base.toLowerCase()) continue;
    if (!usados.has(c.toLowerCase())) {
      usados.add(c.toLowerCase());
      return c;
    }
  }
  let i = 2;
  while (usados.has(`${base}-Q${quantidade}-${i}`.toLowerCase())) i++;
  const sku = `${base}-Q${quantidade}-${i}`;
  usados.add(sku.toLowerCase());
  return sku;
}

/**
 * Saldo inicial do produto base a partir do estoque que a Shopee mostra hoje (o UpSeller manda
 * nele): o anúncio de 1 un. diz o saldo direto; sem ele, o maior `estoque × N` dos kits.
 * `null` quando nenhum anúncio informa estoque.
 */
export function saldoPelaShopee(anuncios: readonly { quantidade: number; estoque: number | null }[]): number | null {
  const unidade = anuncios.filter((a) => a.quantidade === 1 && a.estoque != null).map((a) => a.estoque as number);
  if (unidade.length) return Math.max(...unidade);
  const kits = anuncios.filter((a) => a.estoque != null).map((a) => (a.estoque as number) * a.quantidade);
  return kits.length ? Math.max(...kits) : null;
}

/** Preço do produto base: o do anúncio de 1 un.; sem ele, o menor preço por unidade dos kits. */
export function precoBase(anuncios: readonly { quantidade: number; preco: number | null }[]): number {
  const unidade = anuncios.filter((a) => a.quantidade === 1 && a.preco != null && a.preco > 0).map((a) => a.preco as number);
  if (unidade.length) return Math.min(...unidade);
  const kits = anuncios.filter((a) => a.preco != null && a.preco > 0).map((a) => Math.round(((a.preco as number) / a.quantidade) * 100) / 100);
  return kits.length ? Math.min(...kits) : 0;
}
