import { describe, expect, it } from "vitest";
import { alertasLucro, dreDoDia, dreDoMes, margem, resultadoSkus, resumoExecutivo, vereditoPreco, type PainelLucro } from "./painel-lucro";
import { painelLucroSchema } from "./validacao";

const dia = (o: Partial<PainelLucro["dias"][number]>) => ({ data: "2026-12-01", loja: "A", pedidos: 1, faturamento: 100, taxas: 30, imposto: 5, cmv: 40, cmv_pendente: false, ads: 5 as number | null, ads_parcial: false, ...o });
const base: PainelLucro = {
  versao: 1,
  gerado_em: "2026-12-03T10:00:00-03:00",
  mes: "2026-12",
  aliquota: 0.05,
  meta: 0.15,
  despesas_confirmadas: false,
  lojas: ["A", "B"],
  dias: [dia({}), dia({ data: "2026-12-02", ads: null, ads_parcial: true }), dia({ data: "2026-12-02", loja: "B", ads: null })],
  ads_acumulado: [{ loja: "A", inicio: "2026-12-02", fim: "2026-12-03", gasto: 12 }],
  despesas: [{ loja: "A", valor: 3 }, { loja: "Compartilhada", valor: 7 }],
  skus: [
    { loja: "A", sku: "X", produto: "X", qtd: 5, pedidos: 5, faturamento: 100, taxas: 30, imposto: 5, cmv: 60, cmv_pendente: false },
    { loja: "A", sku: "Y", produto: "Y", qtd: 1, pedidos: 1, faturamento: 50, taxas: 10, imposto: 2, cmv: 0, cmv_pendente: true },
  ],
  precos: [],
};
const preco = { canal: "Shopee", loja: "A", anuncio: "Fita", variacao: "", sku: "F", preco: 30, custo: 10, margem: 0.17, lucro: 5, minimo: 29, desconto_max: 0.033 };

describe("DRE", () => {
  it("segue a ordem do fechamento e o Ads acumulado entra só no mês", () => {
    const m = dreDoMes(base);
    expect(m).toMatchObject({ faturamento: 300, preAds: 75, ads: 17, posAds: 58, despesas: 10, liquido: 48 });
    const d = dreDoDia(base, "2026-12-02", "A");
    expect(d.ads).toBe(0);
    expect(d.adsParcial).toBe(true);
  });

  it("despesa compartilhada fica fora do resultado da loja", () => {
    expect(dreDoMes(base, "A").despesas).toBe(3);
    expect(dreDoMes(base, "B").despesas).toBe(0);
  });

  it("sem faturamento não há margem", () => expect(margem(0, 0)).toBeNull());
});

describe("vereditoPreco", () => {
  it("separa pendente, abaixo da meta, sem desconto e ok", () => {
    expect(vereditoPreco({ margem: null, desconto_max: null }, 0.15)).toBe("pendente");
    expect(vereditoPreco({ margem: 0.12, desconto_max: 0 }, 0.15)).toBe("abaixo");
    expect(vereditoPreco(preco, 0.15)).toBe("sem_desconto");
    expect(vereditoPreco({ margem: 0.2, desconto_max: 0.05 }, 0.15)).toBe("ok");
  });
});

describe("alertasLucro", () => {
  it("custo pendente é crítico e não vira margem", () => {
    expect(resultadoSkus(base).find((s) => s.sku === "Y")!.margem).toBeNull();
    const a = alertasLucro({ ...base, precos: [preco] }, "2026-12-03");
    expect(a[0]).toMatchObject({ id: "custo-A-Y", gravidade: "critico" });
    expect(a.map((x) => x.id)).toEqual(expect.arrayContaining(["sku-A-X", "desc-0"]));
    expect(a.map((x) => x.id)).not.toContain("atraso");
  });

  it("avisa quando o fechamento atrasa, só no mês corrente", () => {
    expect(alertasLucro(base, "2026-12-06").map((x) => x.id)).toContain("atraso");
    expect(alertasLucro(base, "2027-01-20").map((x) => x.id)).not.toContain("atraso");
  });
});

describe("painelLucroSchema", () => {
  it("aceita o arquivo e descarta campo desconhecido", () => {
    const r = painelLucroSchema.parse({ ...base, comprador: "x" });
    expect(r).not.toHaveProperty("comprador");
  });
  it("recusa outra versão e mês inválido", () => {
    expect(painelLucroSchema.safeParse({ ...base, versao: 2 }).success).toBe(false);
    expect(painelLucroSchema.safeParse({ ...base, mes: "2026-13" }).success).toBe(false);
  });
});

describe("resumoExecutivo", () => {
  it("sem fechamento importado não há resumo", () => expect(resumoExecutivo([])).toBeNull());

  it("usa o mês mais recente e soma só os meses do mesmo ano", () => {
    const nov: PainelLucro = { ...base, mes: "2026-11", dias: [dia({ data: "2026-11-30" })], ads_acumulado: [], despesas: [] };
    const jan: PainelLucro = { ...base, mes: "2027-01", dias: [dia({ data: "2027-01-01" })], ads_acumulado: [], despesas: [] };
    const r = resumoExecutivo([base, jan, nov])!;
    expect(r.mes).toBe("2027-01");
    expect(r.ano).toMatchObject({ ano: "2027", meses: 1, faturamento: 100, diasFechados: 1 });
    expect(r.projecaoAnual).toBe(36500);
    expect(r.progressoMeta).toBeCloseTo(0.0001);
  });

  it("série por dia e margem líquida do mês batem com a DRE", () => {
    const r = resumoExecutivo([base])!;
    expect(r.serie.map((d) => d.data)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(r.dre.liquido).toBe(48);
    expect(r.margemLiquida).toBeCloseTo(0.16);
    expect(r.ultimoDia).toBe("2026-12-02");
  });
});
