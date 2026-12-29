import { describe, expect, it } from "vitest";
import { lerLoteCadastro, nomeVariacao, precoBase, saldoPelaShopee, skuDaVariacao } from "./cadastro-lote";

describe("lerLoteCadastro", () => {
  it("lê ; e tab, ignora cabeçalho, vazio e comentário", () => {
    const r = lerLoteCadastro(
      ["sku_anuncio;sku_base;quantidade;nome;custo;categoria", "", "# kaol", "KAOL-200-UN;KAOL-200;1;Kaol 200ml;10,80;Limpeza", "KAOL-200-KIT2\tKAOL-200\t2\tKaol 200ml\t10.80"].join("\n"),
    );
    expect(r.erros).toEqual([]);
    expect(r.linhas).toHaveLength(2);
    expect(r.linhas[0]).toMatchObject({ skuAnuncio: "KAOL-200-UN", skuBase: "KAOL-200", quantidade: 1, custo: 10.8, categoria: "Limpeza" });
    expect(r.linhas[1]).toMatchObject({ quantidade: 2, custo: 10.8, categoria: null });
  });

  it("recusa custo vazio ou zero: desconhecido não vira zero", () => {
    const r = lerLoteCadastro("A-UN;A;1;Produto A;0\nB-UN;B;1;Produto B;");
    expect(r.linhas).toEqual([]);
    expect(r.erros).toHaveLength(2);
  });

  it("recusa SKU de anúncio repetido e custo diferente para a mesma base", () => {
    const r = lerLoteCadastro("A-UN;A;1;Produto A;5\na-un;A;1;Produto A;5\nA-KIT2;A;2;Produto A;6");
    expect(r.linhas).toHaveLength(1);
    expect(r.erros).toHaveLength(2);
  });

  it("recusa quantidade inválida e linha curta", () => {
    const r = lerLoteCadastro("A-UN;A;0;Produto A;5\nA-UN;A;1");
    expect(r.linhas).toEqual([]);
    expect(r.erros).toHaveLength(2);
  });

  it("aceita R$ e milhar no custo", () => {
    expect(lerLoteCadastro("C;C;1;Cadeira;R$ 1.199,25").linhas[0].custo).toBe(1199.25);
  });
});

describe("skuDaVariacao", () => {
  it("usa o SKU do anúncio quando livre, senão o padrão, senão Qn", () => {
    const usados = new Set(["kaol-200"]);
    expect(skuDaVariacao("KAOL-200", 1, "KAOL-200-UN", usados)).toBe("KAOL-200-UN");
    expect(skuDaVariacao("KAOL-200", 1, "KAOL-200-UN", usados)).toBe("KAOL-200-Q1");
    expect(skuDaVariacao("KAOL-200", 2, null, usados)).toBe("KAOL-200-KIT2");
    expect(skuDaVariacao("KAOL-200", 1, "KAOL-200", usados)).toBe("KAOL-200-Q1-2");
  });
});

describe("saldo e preço pelos anúncios", () => {
  it("saldo vem do anúncio de 1 un.; sem ele, kit × N", () => {
    expect(saldoPelaShopee([{ quantidade: 1, estoque: 40 }, { quantidade: 2, estoque: 20 }])).toBe(40);
    expect(saldoPelaShopee([{ quantidade: 3, estoque: 10 }, { quantidade: 6, estoque: 5 }])).toBe(30);
    expect(saldoPelaShopee([{ quantidade: 1, estoque: null }])).toBeNull();
  });

  it("preço vem do anúncio de 1 un.; sem ele, menor preço por unidade", () => {
    expect(precoBase([{ quantidade: 1, preco: 29.9 }, { quantidade: 2, preco: 50 }])).toBe(29.9);
    expect(precoBase([{ quantidade: 3, preco: 60 }, { quantidade: 6, preco: 100 }])).toBe(16.67);
    expect(precoBase([])).toBe(0);
  });

  it("nome da variação", () => {
    expect(nomeVariacao(1)).toBe("Unidade");
    expect(nomeVariacao(12)).toBe("Kit 12");
  });
});
