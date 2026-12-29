"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronsLeft, ChevronsRight, Settings } from "lucide-react";
import { NAV_ITEMS, GRUPOS_NAV } from "./navigation";
import { normalizarAbas } from "@/lib/acesso";
import { useSidebarMobile } from "./SidebarMobileContext";

export function Sidebar({ abas, abasOperador = null }: { abas: string[]; /** 11.8: turno de operador — só as telas dele. */ abasOperador?: string[] | null }) {
  const pathname = usePathname();
  const [recolhida, setRecolhida] = useState(false);
  const { aberta, fechar } = useSidebarMobile();

  const liberadas = abasOperador ? normalizarAbas(abas).filter((a) => abasOperador.includes(a)) : normalizarAbas(abas);

  // Os grupos são só apresentação (ver comentário em `navigation.ts`): cada um filtra pelas
  // abas liberadas e some da tela quando fica vazio, em vez de aparecer com um título sem
  // nada embaixo.
  const grupos = GRUPOS_NAV.map((grupo) => ({
        label: grupo.label,
        itens: NAV_ITEMS.filter((item) => grupo.itens.includes(item.id) && liberadas.includes(item.id)),
    })).filter((grupo) => grupo.itens.length > 0);

  // Lido do localStorage após montar (evita mismatch de hidratação SSR vs cliente).
  useEffect(() => {
    try {
      const saved = localStorage.getItem("painel:sidebar-recolhida");
      if (saved === "1") {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- sincroniza com localStorage no mount, padrão aceito para evitar mismatch de SSR
        setRecolhida(true);
      }
    } catch {
      // localStorage indisponível — mantém padrão
    }
  }, []);

  function alternar() {
    setRecolhida((prev) => {
      const proximo = !prev;
      try {
        localStorage.setItem("painel:sidebar-recolhida", proximo ? "1" : "0");
      } catch {
        // ignora falha de escrita
      }
      return proximo;
    });
  }

  const classeItem = (ativo: boolean) =>
    `relative flex items-center gap-2.5 px-3 py-2 rounded-md text-sm transition-colors duration-[--duracao-rapida] ${recolhida ? "justify-center px-0" : ""} ${
      ativo
        ? "bg-marca-realce text-marca-texto font-medium before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-0.5 before:rounded-full before:bg-marca-sol"
        : "text-marca-texto-suave hover:bg-marca-realce/60 hover:text-marca-texto"
    }`;

  return (
    <>
      {aberta && <div className="fixed inset-0 bg-black/40 z-30 md:hidden print:hidden" onClick={fechar} />}
      <aside
        className={`print:hidden shrink-0 bg-marca-fundo text-marca-texto border-r border-marca-borda flex flex-col h-screen fixed md:sticky top-0 left-0 z-40 md:z-auto transition-transform md:transition-[width] duration-200 w-[236px] ${
          recolhida ? "md:w-16" : "md:w-[236px]"
        } ${aberta ? "translate-x-0" : "-translate-x-full"} md:translate-x-0`}
      >
        <Link
          href="/dashboard"
          onClick={fechar}
          title={recolhida ? "Visão geral" : undefined}
          className={`h-14 flex items-center gap-2.5 min-w-0 border-b border-marca-borda ${recolhida ? "justify-center px-2" : "px-5"}`}
        >
          <span aria-hidden className="grid place-items-center w-7 h-7 shrink-0 rounded-md border border-marca-sol/60 text-marca-sol text-sm font-semibold tracking-tight">
            S
          </span>
          {!recolhida && (
            <span className="min-w-0 leading-tight">
              <span className="block font-semibold tracking-tight text-sm truncate">Sertão</span>
              <span className="block text-xs text-marca-texto-suave truncate">Gestão da empresa</span>
            </span>
          )}
        </Link>

        <nav className="flex-1 py-3 px-3 overflow-y-auto space-y-0.5" aria-label="Menu principal">
          {grupos.map((grupo) => (
            <div key={grupo.label ?? "sem-titulo"} className="pb-1">
              {!recolhida && grupo.label && (
                <div className="px-3 pt-3 pb-1.5 text-xs font-medium uppercase tracking-wider text-marca-texto-suave truncate">{grupo.label}</div>
              )}
              {grupo.itens.map((item) => {
                const ativo = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <Link key={item.href} href={item.href} onClick={fechar} title={recolhida ? item.label : undefined} aria-current={ativo ? "page" : undefined} className={classeItem(ativo)}>
                    <Icon size={16} strokeWidth={1.75} className="shrink-0" />
                    {!recolhida && <span className="truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="px-3 py-2 border-t border-marca-borda space-y-0.5">
          <Link
            href="/configuracoes"
            onClick={fechar}
            title={recolhida ? "Configurações" : undefined}
            aria-current={pathname.startsWith("/configuracoes") ? "page" : undefined}
            className={classeItem(pathname.startsWith("/configuracoes"))}
          >
            <Settings size={16} strokeWidth={1.75} className="shrink-0" />
            {!recolhida && "Configurações"}
          </Link>
          <button
            onClick={alternar}
            aria-label={recolhida ? "Expandir menu" : "Recolher menu"}
            aria-expanded={!recolhida}
            title={recolhida ? "Expandir menu" : undefined}
            className={`hidden md:flex w-full items-center gap-2.5 px-3 py-2 rounded-md text-xs text-marca-texto-suave hover:text-marca-texto hover:bg-marca-realce/60 ${recolhida ? "justify-center px-0" : ""}`}
          >
            {recolhida ? <ChevronsRight size={14} /> : <ChevronsLeft size={14} />}
            {!recolhida && "Recolher menu"}
          </button>
        </div>
      </aside>
    </>
  );
}
