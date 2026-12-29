"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { executarComToast } from "@/lib/acao-cliente";
import { cadastrarPelosAnuncios, type ResultadoLote } from "../lote-actions";

const EXEMPLO = ["sku_anuncio;sku_base;quantidade;nome;custo;categoria", "KAOL-200-UN;KAOL-200;1;Polidor de Metais Kaol 200ml;10,80;Limpeza", "KAOL-200-KIT2;KAOL-200;2;Polidor de Metais Kaol 200ml;10,80;Limpeza"].join("\n");

/**
 * Cola uma lista (uma linha por SKU de anúncio), simula e cadastra. Montado só quando aberto:
 * o estado nasce limpo a cada abertura.
 */
export function CadastroLoteModal({ onClose }: { onClose: () => void }) {
  const [texto, setTexto] = useState("");
  const [resultado, setResultado] = useState<ResultadoLote | null>(null);
  const [rodando, setRodando] = useState<"simular" | "gravar" | null>(null);

  async function rodar(simular: boolean) {
    setRodando(simular ? "simular" : "gravar");
    const r = await executarComToast(cadastrarPelosAnuncios(texto, simular), { erro: simular ? "Erro ao simular" : "Erro ao cadastrar" });
    setRodando(null);
    if (!r.ok) return;
    setResultado(r.dado);
    if (!simular) toast.success(`${r.dado.produtosNovos.length} produto(s) novo(s), ${r.dado.anunciosVinculados} anúncio(s) vinculado(s).`);
  }

  const podeGravar = resultado?.simulado && resultado.erros.length === 0 && resultado.anunciosVinculados > 0;

  return (
    <Modal open onClose={onClose} title="Cadastrar pelos anúncios" width="max-w-3xl" sujo={texto.length > 0 && !resultado}>
      <p className="text-sm text-text-secondary mb-3">
        Uma linha por SKU de anúncio. Cada SKU base vira um produto, e cada quantidade vira uma variação dele (vender o kit de 2 baixa 2 do produto). Produto sem custo confirmado fica de fora. Nada é enviado para a Shopee.
      </p>
      <textarea
        aria-label="Lista de anúncios"
        className="w-full h-56 rounded-md border border-border bg-surface-1 p-3 font-mono text-xs text-text-primary outline-none focus:border-accent focus:ring-4 focus:ring-accent/15"
        placeholder={EXEMPLO}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setResultado(null);
        }}
      />

      {resultado && (
        <div className="mt-4 rounded-md border border-border bg-surface-2 p-3 text-sm space-y-2" aria-live="polite">
          <p className="text-text-primary font-medium">
            {resultado.simulado ? "Simulação: " : "Feito: "}
            {resultado.produtosNovos.length} produto(s) novo(s), {resultado.variacoesNovas} variação(ões), {resultado.anunciosVinculados} anúncio(s) vinculado(s)
            {!resultado.simulado && resultado.pedidosRecalculados > 0 && `, ${resultado.pedidosRecalculados} pedido(s) recalculado(s)`}.
          </p>
          {resultado.erros.length > 0 && (
            <ul className="list-disc pl-5 text-negative max-h-32 overflow-y-auto">
              {resultado.erros.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          {resultado.avisos.length > 0 && (
            <ul className="list-disc pl-5 text-text-secondary max-h-32 overflow-y-auto">
              {resultado.avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex gap-2 mt-4">
        <Button variant="secondary" className="flex-1" onClick={onClose}>
          Fechar
        </Button>
        <Button variant="secondary" className="flex-1" onClick={() => rodar(true)} loading={rodando === "simular"} disabled={!texto.trim() || rodando !== null}>
          Simular
        </Button>
        <Button variant="primary" className="flex-1" onClick={() => rodar(false)} loading={rodando === "gravar"} disabled={!podeGravar || rodando !== null}>
          Cadastrar e vincular
        </Button>
      </div>
    </Modal>
  );
}
