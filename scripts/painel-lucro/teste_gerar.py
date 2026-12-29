"""python3 scripts/painel-lucro/teste_gerar.py — dados inventados."""
from gerar import FAIXAS_SHOPEE, gerar, preco_minimo, resultado_no_preco

AL = 0.06
L = lambda **k: dict(dict(loja="A", id="1", data="2026-12-03", sku="X-UN", produto="X", qtd=1, valor=100.0, taxas=20.0, imp=5.0, cu=30.0, cmv=30.0, conta=True, cidade="Lugar", uf="BA"), **k)
estado = dict(
    rows=[L(), L(sku="Y-UN", valor=50.0, cu=None, cmv=None), L(id="2", conta=False, valor=999.0), L(id="3", data="2026-12-04")],
    ads=[dict(loja="A", ini="2026-12-03", fim="2026-12-03", gasto=7.0), dict(loja="A", ini="2026-12-04", fim="2026-12-06", gasto=9.0)],
)
d = gerar(estado, dict(params=dict(aliquota=AL), despesas=[["2026-12-01", "12/2026", "A", "Outras", "nome de alguém", 12.5], ["2026-11-01", "11/2026", "A", "Outras", "x", 99]]))
d1, d2 = d["dias"]
assert (d1["pedidos"], d1["faturamento"], d1["cmv"], d1["cmv_pendente"], d1["ads"]) == (1, 150.0, 30.0, True, 7.0), d1
assert d2["ads"] is None and d2["ads_parcial"], "acumulado não pode virar gasto do dia"
assert d["ads_acumulado"] == [dict(loja="A", inicio="2026-12-04", fim="2026-12-06", gasto=9.0)]
assert d["despesas"] == [dict(loja="A", valor=12.5)]
assert "Lugar" not in str(d) and "nome de alguém" not in str(d), "vazou dado de pedido ou despesa"

for custo, atual in [(20.0, 59.9), (40.0, 99.0), (60.0, 150.0), (90.0, 230.0), (300.0, 600.0)]:
    m = preco_minimo(FAIXAS_SHOPEE, custo, AL, 0.15, atual)
    p = m
    while p <= atual:  # nenhum desconto até o mínimo pode furar os 15%
        assert resultado_no_preco(FAIXAS_SHOPEE, p, custo, AL)[1] >= 0.15 - 1e-4, (custo, p)
        p = round(p + 0.01, 2)
assert preco_minimo(FAIXAS_SHOPEE, 20.0, AL, 0.15, 59.9) == 45.91
print("gerar.py: ok")
