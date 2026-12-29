import {
  House,
  ScanBarcode,
  Receipt,
  Tag,
  Package,
  Users,
  Truck,
  ShoppingCart,
  Boxes,
  Wallet,
  BookOpen,
  Settings,
  Sparkles,
  ChartNoAxesCombined,
} from "lucide-react";
import type { ComponentType } from "react";
import { IconeLampiao } from "@/components/ui/IconeLampiao";
import { ABAS, type AbaId } from "@/lib/acesso";

/** Ícone de cada aba. O catálogo em si (id, rótulo, rota) mora em `lib/acesso.ts`,
 * que o middleware também usa e por isso não pode importar ícone nenhum. */
/** Ícone lucide ou desenhado à mão (Vixe): os dois aceitam size/strokeWidth/className. */
export type IconeNav = ComponentType<{ size?: number | string; strokeWidth?: number; className?: string }>;

const ICONES: Record<AbaId, IconeNav> = {
  dashboard: House,
  pdv: ScanBarcode,
  vendas: Receipt,
  precificacao: Tag,
  produtos: Package,
  anuncio: Sparkles,
  clientes: Users,
  fornecedores: Truck,
  compras: ShoppingCart,
  estoque: Boxes,
  financeiro: Wallet,
  lucro: ChartNoAxesCombined,
  catalogo: BookOpen,
  vixe: IconeLampiao,
  configuracoes: Settings,
};

export const NAV_ITEMS: { id: AbaId; href: string; label: string; icon: IconeNav }[] = ABAS.map((aba) => ({
  id: aba.id,
  href: aba.href,
  label: aba.label,
  icon: ICONES[aba.id],
}));

/**
 * Menu de uso pessoal (2027), por área da empresa, na ordem de um relatório gerencial:
 * resultado primeiro, operação depois. Puramente de apresentação.
 *
 * Fora do menu (as telas continuam existindo pela URL e voltam com uma linha aqui):
 * `clientes`, `vixe` e `anuncio`. `configuracoes` é desenhado à parte, sempre por último.
 */
export const GRUPOS_NAV: { label: string | null; itens: AbaId[] }[] = [
  { label: "Resultado", itens: ["dashboard", "lucro", "financeiro"] },
  { label: "Vendas", itens: ["vendas", "pdv", "catalogo"] },
  { label: "Produtos", itens: ["produtos", "precificacao", "estoque"] },
  { label: "Compras", itens: ["compras", "fornecedores"] },
];
