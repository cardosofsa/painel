"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { ShoppingCart } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { useConfirm } from "@/components/ui/ConfirmModal";
import Link from "next/link";
import { classeValor, formatBRL } from "@/lib/format";
import { GradeProdutos } from "./GradeProdutos";
import { Carrinho, calcularDesconto, calcularSubtotal, type EstadoCarrinho } from "./Carrinho";
import { CheckoutModal, type DadosCheckout } from "./CheckoutModal";
import { ReciboModal } from "./ReciboModal";
import { registrarVenda, registrarVendaOffline, type VendaInput } from "./actions";
import { useFilaOffline } from "./useFilaOffline";
import { ehErroDeRede } from "@/lib/pdv-offline";
import {
  rotuloProduto,
  type ClientePdv,
  type ContaPdv,
  type FormaPagamentoPdv,
  type ItemCarrinho,
  type ProdutoPdv,
} from "./tipos";
import type { DadosComprovante } from "@/lib/comprovante";
import { acaoDoAtalho, ehCampoEditavel, DICA_ATALHOS_PDV } from "@/lib/pdv-atalhos";
import type { PixLoja } from "./PixPagamento";

const CARRINHO_VAZIO: EstadoCarrinho = {
  itens: [],
  descontoTipo: "valor",
  descontoEntrada: 0,
  valorEntrega: 0,
  observacao: "",
};

export function PdvClient({
  produtos,
  clientes,
  formasPagamento,
  contas,
  freteConectado = false,
  creditoTroca = null,
  userId = null,
  operadorId = null,
  pix = null,
  caixaHoje = null,
}: {
  /** Vendas de hoje (sem canceladas); null = não deu para ler. */
  caixaHoje?: { vendas: number; total: number; lucro: number } | null;
  /** Pix da loja (perfil_negocio) para o QR no pagamento; null = não configurado. */
  pix?: PixLoja | null;
  /** 11.8: turno atual (vai com a venda guardada sem internet). */
  operadorId?: string | null;
  /** Dono das vendas guardadas sem internet (11.4). */
  userId?: string | null;
  freteConectado?: boolean;
  /** Crédito de uma troca (11.3): paga a venda como forma de pagamento (0083), não desconto. */
  creditoTroca?: { id: string; numero: string; valor: number } | null;
  produtos: ProdutoPdv[];
  clientes: ClientePdv[];
  formasPagamento: FormaPagamentoPdv[];
  contas: ContaPdv[];
}) {
  const [pending, startTransition] = useTransition();
  const { confirm, ConfirmDialog } = useConfirm();
  const offline = useFilaOffline(userId, operadorId);
  // Chave e hora da venda em andamento (ver `confirmarVenda`).
  const tentativaVenda = useRef<{ chave: string; feitaEm: string } | null>(null);
  // Estoque na tela já descontando o que foi vendido sem internet e ainda não subiu.
  const produtosNaTela = useMemo(
    () => (offline.reservado.size ? produtos.map((p) => ({ ...p, estoque: Math.max(0, p.estoque - (offline.reservado.get(p.id) ?? 0)) })) : produtos),
    [produtos, offline.reservado],
  );
  const [estado, setEstado] = useState<EstadoCarrinho>(() =>
    creditoTroca ? { ...CARRINHO_VAZIO, observacao: `Troca ${creditoTroca.numero}` } : CARRINHO_VAZIO,
  );
  // O crédito vale para UMA venda: depois dela, some (o banco também não deixa usar de novo).
  const [credito, setCredito] = useState(creditoTroca);
  const [carrinhoAberto, setCarrinhoAberto] = useState(false);
  const [checkoutAberto, setCheckoutAberto] = useState(false);
  const [recibo, setRecibo] = useState<DadosComprovante | null>(null);
  const [whatsappRecibo, setWhatsappRecibo] = useState<string | null>(null);
  const [vendaIdRecibo, setVendaIdRecibo] = useState<string | null>(null);
  /**
   * Contador de venda, usado só como `key` do checkout. O `CheckoutModal` guarda cliente,
   * forma de pagamento e vencimento em estado próprio; sem remontar, a venda seguinte abria
   * com o cliente da anterior já selecionado — e, se aquele cliente tivesse fiado liberado,
   * o botão "Venda Fiado" vinha habilitado por engano.
   */
  const [vendaSeq, setVendaSeq] = useState(0);
  const [busca, setBusca] = useState("");
  const buscaRef = useRef<HTMLInputElement>(null);
  const [descontoAberto, setDescontoAberto] = useState(false);

  const subtotal = calcularSubtotal(estado.itens);
  const desconto = calcularDesconto(estado, subtotal);
  const total = Math.round((subtotal - desconto + estado.valorEntrega) * 100) / 100;
  const creditoUsado = credito ? Math.min(credito.valor, total) : 0;
  const totalItens = estado.itens.reduce((acc, i) => acc + i.quantidade, 0);

  function quantidadeNoCarrinho(produtoId: string) {
    return estado.itens.find((i) => i.produto_id === produtoId)?.quantidade ?? 0;
  }

  function atualizar(parcial: Partial<EstadoCarrinho>) {
    setEstado((prev) => ({ ...prev, ...parcial }));
  }

  function adicionar(produto: ProdutoPdv) {
    setEstado((prev) => {
      const existente = prev.itens.find((i) => i.produto_id === produto.id);

      // Bloquear aqui é o que o usuário pediu; a RPC valida de novo no banco,
      // porque o estoque pode ter mudado entre o carregamento da página e a venda.
      if (existente && existente.quantidade >= produto.estoque) {
        toast.error(`Estoque insuficiente de "${rotuloProduto(produto)}": só há ${produto.estoque}.`);
        return prev;
      }
      if (!existente && produto.estoque < 1) {
        toast.error(`"${rotuloProduto(produto)}" está sem estoque.`);
        return prev;
      }

      if (existente) {
        return {
          ...prev,
          itens: prev.itens.map((i) =>
            i.produto_id === produto.id ? { ...i, quantidade: i.quantidade + 1 } : i,
          ),
        };
      }

      const novo: ItemCarrinho = {
        produto_id: produto.id,
        nome: rotuloProduto(produto),
        sku: produto.sku,
        preco_unitario: produto.preco_venda,
        quantidade: 1,
        estoque_disponivel: produto.estoque,
        imagem_url: produto.imagem_url,
        garantia_dias: produto.garantia_dias,
      };
      return { ...prev, itens: [...prev.itens, novo] };
    });
  }

  function alterarQuantidade(produtoId: string, quantidade: number) {
    if (quantidade < 1) {
      removerItem(produtoId);
      return;
    }
    setEstado((prev) => ({
      ...prev,
      itens: prev.itens.map((i) =>
        i.produto_id === produtoId ? { ...i, quantidade: Math.min(quantidade, i.estoque_disponivel) } : i,
      ),
    }));
  }

  function alterarPreco(produtoId: string, preco: number) {
    setEstado((prev) => ({
      ...prev,
      itens: prev.itens.map((i) => (i.produto_id === produtoId ? { ...i, preco_unitario: Math.max(preco, 0) } : i)),
    }));
  }

  function alterarGarantia(produtoId: string, dias: number | null) {
    setEstado((prev) => ({
      ...prev,
      itens: prev.itens.map((i) => (i.produto_id === produtoId ? { ...i, garantia_dias: dias } : i)),
    }));
  }

  function removerItem(produtoId: string) {
    setEstado((prev) => ({ ...prev, itens: prev.itens.filter((i) => i.produto_id !== produtoId) }));
  }

  async function limpar() {
    const ok = await confirm({
      title: "Esvaziar carrinho?",
      message: "Todos os itens desta venda serão descartados.",
      confirmLabel: "Esvaziar",
    });
    if (!ok) return;
    tentativaVenda.current = null;
    setEstado(CARRINHO_VAZIO);
    setCarrinhoAberto(false);
  }

  function abrirCheckout() {
    if (estado.itens.length === 0) return;
    setCarrinhoAberto(false);
    setCheckoutAberto(true);
  }

  function confirmarVenda(dados: DadosCheckout) {
    const venda: VendaInput = {
      itens: estado.itens.map((i) => ({
        produto_id: i.produto_id,
        quantidade: i.quantidade,
        preco_unitario: i.preco_unitario,
        garantia_dias: i.garantia_dias,
      })),
      status: dados.status,
      cliente_id: dados.cliente_id,
      conta_id: dados.conta_id,
      forma_pagamento: dados.forma_pagamento,
      desconto,
      valor_entrega: estado.valorEntrega,
      observacao: estado.observacao.trim() || null,
      data_vencimento: dados.data_vencimento,
      entrada_valor: dados.entrada_valor,
      entrada_forma: dados.entrada_forma,
      forma_pagamento_2: dados.forma_pagamento_2,
      parcelas_cartao: dados.parcelas_cartao,
      taxa_maquineta_pct: dados.taxa_maquineta_pct,
      parcelas_fiado: dados.parcelas_fiado,
      dias_entre_parcelas: dados.dias_entre_parcelas,
      credito_troca: creditoUsado,
      troca_devolucao_id: creditoUsado > 0 ? (credito?.id ?? null) : null,
      valor_recebido: dados.valor_recebido,
    };
    // Chave da venda, gerada ANTES de enviar e mantida até a venda dar certo. Antes, a venda ia
    // sem chave: se o servidor gravava e só a resposta se perdia (rede caiu), ela entrava na
    // fila sem internet e era gravada de novo ao reenviar. Com a mesma chave na tentativa
    // online e na fila, `registrar_venda_offline` devolve a venda que já existe (0060).
    const tentativa = (tentativaVenda.current ??= { chave: crypto.randomUUID(), feitaEm: new Date().toISOString() });
    const venderDeNovo = () => (tentativaVenda.current = null);

    // Sem internet: guarda no aparelho e segue vendendo (sobe quando a conexão voltar).
    async function guardarOffline() {
      if (creditoUsado > 0) return void toast.error("Sem internet: venda com crédito de troca precisa de conexão para conferir o crédito.");
      const ok = await offline.enfileirar(
        venda,
        {
          total: subtotal - desconto + estado.valorEntrega,
          itens: estado.itens.map((i) => ({ produto_id: i.produto_id, nome: i.nome, quantidade: i.quantidade })),
        },
        tentativa.chave,
        tentativa.feitaEm,
      );
      if (!ok) return void toast.error("Sem internet e não foi possível guardar a venda neste aparelho.");
      venderDeNovo();
      toast.success("Sem internet: venda guardada neste aparelho. Ela sobe sozinha quando a conexão voltar.");
      setEstado(CARRINHO_VAZIO);
      setCheckoutAberto(false);
      setVendaSeq((n) => n + 1);
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) return void guardarOffline();

    startTransition(async () => {
      let r: Awaited<ReturnType<typeof registrarVenda>>;
      try {
        // Com crédito de troca a venda não vai para a fila (precisa conferir o crédito na hora),
        // então segue pela RPC de sempre; o resto vai pela idempotente, com a chave.
        r = creditoUsado > 0 ? await registrarVenda(venda) : await registrarVendaOffline(tentativa.chave, tentativa.feitaEm, venda);
      } catch (e) {
        if (ehErroDeRede(e)) return void (await guardarOffline());
        console.error("[pdv] venda:", e);
        return void toast.error("Erro ao registrar a venda");
      }
      // Recusa do banco (estoque, limite de fiado): nada foi gravado, a próxima tentativa é nova.
      if (!r.ok) {
        venderDeNovo();
        return void toast.error(r.erro);
      }
      if (r.ok) {
        venderDeNovo();
        const venda = r.dado;
        const cliente = clientes.find((c) => c.id === dados.cliente_id) ?? null;
        // Rótulo pro comprovante local — a RPC compõe o rótulo completo em
        // `vendas.forma_pagamento`, mas não devolve na resposta; monta de novo aqui com a
        // mesma regra (ver 0030) só pra exibição imediata.
        const formaExibida =
          dados.entrada_valor > 0
            ? `${dados.entrada_forma} (entrada) + ${dados.forma_pagamento_2 ?? ""}`.trim()
            : dados.forma_pagamento;
        setRecibo({
          numero: venda.venda_numero,
          itens: estado.itens.map((i) => ({
            nome: i.nome,
            quantidade: i.quantidade,
            preco_unitario: i.preco_unitario,
            garantia_dias: i.garantia_dias,
          })),
          subtotal,
          desconto,
          valorEntrega: estado.valorEntrega,
          total: venda.venda_total,
          formaPagamento: creditoUsado > 0 ? `Crédito de troca ${credito?.numero ?? ""}${formaExibida && creditoUsado < venda.venda_total ? ` + ${formaExibida}` : ""}`.trim() : formaExibida,
          clienteNome: cliente?.nome ?? null,
          creditoTroca: creditoUsado,
          valorRecebido: dados.valor_recebido,
          troco: dados.troco,
        });
        setWhatsappRecibo(cliente?.whatsapp ?? null);
        setVendaIdRecibo(venda.venda_id);

        toast.success(`${venda.venda_numero} registrada — lucro ${formatBRL(venda.venda_lucro)}`);
        if (creditoUsado > 0) setCredito(null);
        setEstado(CARRINHO_VAZIO);
        setCheckoutAberto(false);
        setVendaSeq((n) => n + 1);
      }
    });
  }

  // Atalhos de teclado. A ref guarda o último estado para o listener ser registrado uma vez.
  const atalhoRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    atalhoRef.current = (e: KeyboardEvent) => {
      if (e.repeat && (e.key === "F4" || e.key === "F2" || e.key === "F8")) return;
      const outroModal = !checkoutAberto && !!document.querySelector('[role="dialog"]');
      const acao = acaoDoAtalho({
        key: e.key,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        meta: e.metaKey,
        emCampo: ehCampoEditavel(document.activeElement as HTMLElement | null),
        checkoutAberto,
        outroModalAberto: outroModal,
      });
      // "finalizar" é do CheckoutModal (atalhoFinalizar), que tem os dados do pagamento.
      if (!acao || acao === "finalizar") return;
      e.preventDefault();
      const ultimo = estado.itens[estado.itens.length - 1];
      switch (acao) {
        case "buscar":
          buscaRef.current?.focus();
          buscaRef.current?.select();
          break;
        case "cobrar":
          abrirCheckout();
          break;
        case "desconto":
          if (estado.itens.length === 0) break;
          setDescontoAberto(true);
          // O campo só existe depois do render; pega o visível (o carrinho do desktop).
          requestAnimationFrame(() => {
            const campos = Array.from(document.querySelectorAll<HTMLInputElement>("[data-pdv-desconto]"));
            campos.find((c) => c.offsetParent !== null)?.focus();
          });
          break;
        case "limpar":
          setBusca("");
          break;
        case "mais":
          if (ultimo) alterarQuantidade(ultimo.produto_id, ultimo.quantidade + 1);
          break;
        case "menos":
          if (ultimo) alterarQuantidade(ultimo.produto_id, ultimo.quantidade - 1);
          break;
      }
    };
  });
  useEffect(() => {
    const ouvir = (e: KeyboardEvent) => atalhoRef.current(e);
    window.addEventListener("keydown", ouvir);
    return () => window.removeEventListener("keydown", ouvir);
  }, []);

  const carrinho = (
    <Carrinho
      estado={estado}
      onEstado={atualizar}
      onAlterarQuantidade={alterarQuantidade}
      onAlterarPreco={alterarPreco}
      onAlterarGarantia={alterarGarantia}
      onRemover={removerItem}
      onLimpar={limpar}
      onFinalizar={abrirCheckout}
      freteConectado={freteConectado}
      descontoAberto={descontoAberto}
      onDescontoAberto={setDescontoAberto}
    />
  );

  return (
    <>
      <PageHeader
        eyebrow="Venda presencial"
        title="Ponto de venda"
        descricao="Busque ou leia o código de barras, monte o carrinho e cobre."
        actions={
          caixaHoje && (
            <Link
              href="/vendas"
              title="Ver as vendas"
              className="flex items-stretch divide-x divide-border rounded-md border border-border bg-surface-1 shadow-elev-1 text-sm hover:border-border-forte"
            >
              <span className="px-3 py-1.5">
                <span className="block text-xs uppercase tracking-wider text-text-tertiary">Hoje</span>
                <span className="font-mono font-semibold text-text-primary">
                  {caixaHoje.vendas} {caixaHoje.vendas === 1 ? "venda" : "vendas"}
                </span>
              </span>
              <span className="px-3 py-1.5">
                <span className="block text-xs uppercase tracking-wider text-text-tertiary">Total</span>
                <span className="font-mono font-semibold text-text-primary">{formatBRL(caixaHoje.total)}</span>
              </span>
              <span className="px-3 py-1.5 max-sm:hidden">
                <span className="block text-xs uppercase tracking-wider text-text-tertiary">Lucro</span>
                <span className={`font-mono font-semibold ${classeValor(caixaHoje.lucro)}`}>{formatBRL(caixaHoje.lucro)}</span>
              </span>
            </Link>
          )
        }
      />
      {offline.barra}
      {credito && (
        <p className="mb-4 rounded-md border border-accent/40 bg-accent-soft px-3 py-2 text-sm text-accent">
          Troca {credito.numero}: crédito de {formatBRL(credito.valor)} entra como pagamento desta venda (não sai do caixa). Adicione os produtos novos.
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-5 pb-20 lg:pb-0">
        <GradeProdutos
          produtos={produtosNaTela}
          quantidadeNoCarrinho={quantidadeNoCarrinho}
          onAdicionar={adicionar}
          busca={busca}
          onBusca={setBusca}
          buscaRef={buscaRef}
          dica={DICA_ATALHOS_PDV}
        />

        {/* Desktop: carrinho sempre visível ao lado. */}
        <Card className="hidden lg:flex flex-col sticky top-4 h-[calc(100vh-8rem)]">{carrinho}</Card>
      </div>

      {/* Celular/tablet: barra fixa. No celular (< sm) ela se divide: o carrinho à esquerda e
          "Cobrar" grande à direita, que vai direto ao pagamento. */}
      {totalItens > 0 && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 flex gap-2 bg-surface-1 border-t border-border shadow-elev-2 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-0 sm:border-0">
          <button
            type="button"
            onClick={() => setCarrinhoAberto(true)}
            className="h-14 max-sm:px-4 max-sm:rounded-md max-sm:border max-sm:border-border max-sm:bg-surface-2 max-sm:text-text-primary sm:flex-1 sm:bg-accent sm:text-accent-on font-medium flex items-center justify-center gap-2"
            aria-label={`Ver carrinho: ${totalItens} ${totalItens === 1 ? "item" : "itens"}`}
          >
            <ShoppingCart size={16} />
            <span className="sm:hidden font-mono">{totalItens}</span>
            <span className="max-sm:hidden">
              {totalItens} {totalItens === 1 ? "item" : "itens"} = {formatBRL(total)}
            </span>
          </button>
          <button
            type="button"
            onClick={abrirCheckout}
            className="sm:hidden flex-1 h-14 rounded-md bg-accent text-accent-on text-lg font-semibold flex items-center justify-center gap-2"
          >
            Cobrar <span className="font-mono">{formatBRL(total)}</span>
          </button>
        </div>
      )}

      <Modal open={carrinhoAberto} onClose={() => setCarrinhoAberto(false)} title="Carrinho" width="max-w-lg">
        {carrinho}
      </Modal>

      <CheckoutModal
        key={vendaSeq}
        aberto={checkoutAberto}
        onFechar={() => setCheckoutAberto(false)}
        total={total}
        credito={creditoUsado}
        clientes={clientes}
        formasPagamento={formasPagamento}
        contas={contas}
        salvando={pending}
        pix={pix}
        atalhoFinalizar
        onVoltar={() => {
          setCheckoutAberto(false);
          setCarrinhoAberto(true);
        }}
        onConfirmar={confirmarVenda}
      />
      <ReciboModal
        recibo={recibo}
        vendaId={vendaIdRecibo}
        whatsappCliente={whatsappRecibo}
        onClose={() => setRecibo(null)}
        onNovaVenda={() => setRecibo(null)}
      />
      {ConfirmDialog}
    </>
  );
}
