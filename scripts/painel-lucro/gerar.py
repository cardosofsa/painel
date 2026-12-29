"""Gera o arquivo da tela Lucro (/lucro) a partir do estado do fechamento diário.

Uso:
  python3 gerar.py --estado estado.json --editaveis editaveis.json --saida painel-AAAA-MM.json
                   [--mes AAAA-MM] [--tabela-shopee tabela-minimo-desconto-maximo.xlsx] [--precos-ml precos-ml.json]

Só saem totais por dia, loja e SKU: nenhum pedido, comprador, cidade ou descrição de despesa.
O arquivo tem números reais da empresa: nunca o coloque neste repositório.
Regras: gasto de Ads acumulado em vários dias não é dividido entre eles; custo desconhecido fica
PENDENTE (null), nunca zero. As taxas de preço são as calibradas no fechamento.
"""
import argparse
import datetime as dt
import json
from collections import defaultdict
from zoneinfo import ZoneInfo

META_PADRAO = 0.15
ADS_PRECO = 0.02
EMBALAGEM = 0.10
# (de, até, comissão, fixo). A partir de R$ 80 a comissão leva 2 p.p. de folga até calibrar.
FAIXAS_SHOPEE = [(0, 79.99, 0.2215, 5.18), (80, 99.99, 0.16, 16), (100, 199.99, 0.16, 20), (200, 499.99, 0.16, 26), (500, 1e9, 0.16, 28)]


def r2(v):
    return None if v is None else round(v + 0.0, 2)


def r4(v):
    return None if v is None else round(v + 0.0, 4)


def faixa_de(faixas, preco):
    return next((f for f in faixas if f[0] <= preco <= f[1] + 0.004), None)


def resultado_no_preco(faixas, preco, custo, aliquota):
    """(lucro, margem) já descontando imposto e a reserva de Ads."""
    f = faixa_de(faixas, preco)
    if f is None:
        return None, None
    lucro = preco * (1 - f[2] - aliquota - ADS_PRECO) - f[3] - custo
    return lucro, lucro / preco


def preco_minimo(faixas, custo, aliquota, meta, perto_de=None):
    """Menor preço com a margem da meta. Com `perto_de` (o preço atual), desce a partir dele e para
    no primeiro ponto em que a margem quebraria: na virada de faixa a taxa muda e pode existir um
    preço menor que só parece bom, com prejuízo de margem no caminho."""
    achados = []
    for de, ate, com, fixo in faixas:
        base = 1 - com - aliquota - ADS_PRECO - meta
        if base <= 0:
            continue
        p = max(de, (custo + fixo) / base)
        p = -(-round(p * 100, 6) // 1) / 100  # arredonda para cima, no centavo
        if p <= ate:
            achados.append((de, ate, p))
    if not achados:
        return None
    if perto_de is None:
        return achados[0][2]
    minimo = None
    for de, ate, p in reversed(achados):
        if de > perto_de:
            continue
        if minimo is None:
            minimo, piso = p, de
        elif minimo == piso and abs(ate - piso) < 0.02:  # a faixa de cima vale inteira: continua descendo
            minimo, piso = p, de
        else:
            break
    return minimo if minimo is not None else achados[0][2]


def linha_preco(canal, loja, anuncio, variacao, sku, preco, custo, faixas, aliquota, meta):
    base = dict(canal=canal, loja=loja, anuncio=anuncio, variacao=variacao, sku=sku, preco=r2(preco), custo=r2(custo))
    if custo is None or faixas is None:
        return dict(base, margem=None, lucro=None, minimo=None, desconto_max=None)
    lucro, margem = resultado_no_preco(faixas, preco, custo, aliquota)
    minimo = preco_minimo(faixas, custo, aliquota, meta, preco)
    return dict(base, margem=r4(margem), lucro=r2(lucro), minimo=r2(minimo), desconto_max=r4(max(0, 1 - minimo / preco)) if minimo else None)


def precos_shopee(caminho, aliquota, meta):
    from openpyxl import load_workbook

    linhas = load_workbook(caminho, data_only=True).worksheets[0].iter_rows(values_only=True)
    cab = {str(c).strip(): i for i, c in enumerate(next(linhas)) if c}
    pega = lambda r, nome: r[cab[nome]]
    saida = []
    for r in linhas:
        if not str(pega(r, "Situação") or "").startswith("Ativo"):
            continue
        preco = pega(r, "Preço de lista proposto (R$)")
        if not isinstance(preco, (int, float)):
            continue
        custo = pega(r, "Custo c/ emb. (R$)")
        custo = float(custo) if isinstance(custo, (int, float)) else None
        saida.append(linha_preco("Shopee", "Cardoso Shop", str(pega(r, "Produto / anúncio")), str(pega(r, "Variação") or ""),
                                 str(pega(r, "SKU") or ""), float(preco), custo, FAIXAS_SHOPEE, aliquota, meta))
    return saida


def precos_ml(caminho, aliquota, meta):
    """{"envio": [[de, ate, valor]], "anuncios": [{anuncio, variacao, sku, preco, custo, comissao}]}"""
    d = json.load(open(caminho, encoding="utf-8"))
    saida = []
    for a in d["anuncios"]:
        com = a.get("comissao")
        custo = None if a.get("custo") is None else a["custo"] + EMBALAGEM
        faixas = None if com is None else [(de, ate, com, valor) for de, ate, valor in d["envio"]]
        saida.append(linha_preco("Mercado Livre", "Cardoso eShop", a["anuncio"], a.get("variacao", ""), a["sku"], a["preco"], custo, faixas, aliquota, meta))
    return saida


def gerar(estado, editaveis, mes=None, shopee=None, ml=None, agora=None):
    params = editaveis.get("params", {})
    aliquota = params.get("aliquota")
    if not aliquota:
        raise SystemExit("Falta a alíquota do mês em editaveis.json (params.aliquota).")
    meta = params.get("meta") or META_PADRAO
    todas = estado["rows"]
    mes = mes or max(r["data"] for r in todas)[:7]
    linhas = [r for r in todas if r["data"][:7] == mes]
    ads = [a for a in estado["ads"] if a["ini"][:7] == mes]
    lojas = sorted({r["loja"] for r in linhas})

    dias = {}
    pedidos_dia = defaultdict(set)
    skus = {}
    pedidos_sku = defaultdict(set)
    for r in linhas:
        ch = (r["data"], r["loja"])
        d = dias.setdefault(ch, dict(data=ch[0], loja=ch[1], pedidos=0, faturamento=0.0, taxas=0.0, imposto=0.0, cmv=0.0, cmv_pendente=False, ads=None, ads_parcial=False))
        if not r["conta"]:
            continue
        sem_custo = r.get("cmv") is None or not r.get("cu")
        cmv = 0.0 if sem_custo else r["cmv"]
        pedidos_dia[ch].add(r["id"])
        s = skus.setdefault((r["loja"], r["sku"]), dict(loja=r["loja"], sku=r["sku"], produto=r["produto"], qtd=0, pedidos=0, faturamento=0.0, taxas=0.0, imposto=0.0, cmv=0.0, cmv_pendente=False))
        pedidos_sku[(r["loja"], r["sku"])].add(r["id"])
        s["qtd"] += r["qtd"]
        for alvo in (d, s):
            alvo["faturamento"] += r["valor"]
            alvo["taxas"] += r["taxas"]
            alvo["imposto"] += r["imp"]
            alvo["cmv"] += cmv
            alvo["cmv_pendente"] = alvo["cmv_pendente"] or sem_custo

    acumulados = defaultdict(float)
    for a in ads:
        if a["ini"] == a["fim"]:
            d = dias.setdefault((a["ini"], a["loja"]), dict(data=a["ini"], loja=a["loja"], pedidos=0, faturamento=0.0, taxas=0.0, imposto=0.0, cmv=0.0, cmv_pendente=False, ads=None, ads_parcial=False))
            d["ads"] = (d["ads"] or 0.0) + a["gasto"]
        else:
            acumulados[(a["loja"], a["ini"], a["fim"])] += a["gasto"]
    for (loja, ini, fim) in acumulados:
        for (data, l), d in dias.items():
            if l == loja and ini <= data <= fim:
                d["ads_parcial"] = True

    for ch, d in dias.items():
        d["pedidos"] = len(pedidos_dia[ch])
    for ch, s in skus.items():
        s["pedidos"] = len(pedidos_sku[ch])
    arred = lambda o: {k: (r2(v) if isinstance(v, float) else v) for k, v in o.items()}

    despesas = defaultdict(float)
    for x in editaveis.get("despesas", []):  # data, competência, loja, categoria, descrição, valor...
        if str(x[1] or "") == f"{mes[5:]}/{mes[:4]}" and isinstance(x[5], (int, float)) and x[4] is not None:
            if str(x[3] or "").upper() not in ("DAS", "IMPOSTOS", "INVESTIMENTO", "FLUXO DE CAIXA"):
                despesas[x[2] or "Compartilhada"] += x[5]

    return dict(
        versao=1,
        gerado_em=(agora or dt.datetime.now(ZoneInfo("America/Bahia"))).isoformat(timespec="seconds"),
        mes=mes,
        aliquota=round(aliquota, 8),
        meta=meta,
        despesas_confirmadas=params.get("despesas_ok") == "Sim",
        lojas=lojas,
        dias=[arred(dias[k]) for k in sorted(dias)],
        ads_acumulado=[dict(loja=l, inicio=i, fim=f, gasto=r2(v)) for (l, i, f), v in sorted(acumulados.items())],
        despesas=[dict(loja=l, valor=r2(v)) for l, v in sorted(despesas.items())],
        skus=[arred(skus[k]) for k in sorted(skus, key=lambda k: -skus[k]["faturamento"])],
        precos=(precos_shopee(shopee, aliquota, meta) if shopee else []) + (precos_ml(ml, aliquota, meta) if ml else []),
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--estado", required=True)
    ap.add_argument("--editaveis", required=True)
    ap.add_argument("--saida", required=True)
    ap.add_argument("--mes")
    ap.add_argument("--tabela-shopee")
    ap.add_argument("--precos-ml")
    a = ap.parse_args()
    ler = lambda p: json.load(open(p, encoding="utf-8"))
    d = gerar(ler(a.estado), ler(a.editaveis), a.mes, a.tabela_shopee, a.precos_ml)
    with open(a.saida, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{a.saida}: {len(d['dias'])} dias-loja, {len(d['skus'])} SKUs, {len(d['precos'])} preços")


if __name__ == "__main__":
    main()
