"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Settings, Menu, UserRound } from "lucide-react";
import Link from "next/link";
import { sairOperador } from "@/app/(painel)/operador/actions";
import { BotaoTema } from "./BotaoTema";
import { useSidebarMobile } from "./SidebarMobileContext";
import { createClient } from "@/lib/supabase/client";
import { AlertasSino, type AlertaSino } from "./AlertasSino";
import { PaletaComandos } from "./PaletaComandos";
import type { MensagemPendente } from "@/lib/whatsapp";

export function TopBar({
  nomeNegocio,
  alertas,
  mensagens = [],
  verVixe = false,
  abas = [],
  operador = null,
  exigeOperador = false,
}: {
  nomeNegocio: string | null;
  alertas: AlertaSino[];
  /** Avisos de WhatsApp pendentes (Vixe → Mensagens), cada um uma notificação no sino. */
  mensagens?: MensagemPendente[];
  /** A aba Vixe está liberada: o sino ganha o link para a central de alertas. */
  verVixe?: boolean;
  /** Abas que a pessoa (ou o operador) pode abrir: a busca Ctrl+K só mostra essas. */
  abas?: string[];
  /** 11.8: quem está operando (turno). */
  operador?: string | null;
  exigeOperador?: boolean;
}) {
  const { alternar: alternarSidebar } = useSidebarMobile();
  const router = useRouter();
  const [menuAberto, setMenuAberto] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClickFora(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuAberto(false);
    }
    document.addEventListener("mousedown", onClickFora);
    return () => document.removeEventListener("mousedown", onClickFora);
  }, []);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null));
  }, []);

  async function sair() {
    const supabase = createClient();
    // A página do PDV guardada para uso sem internet tem dados da loja (11.4).
    navigator.serviceWorker?.controller?.postMessage({ tipo: "limpar" });
    // Encerra o turno do operador junto (11.8).
    await sairOperador().catch(() => undefined);
    // Só este aparelho: sair aqui não pode derrubar a sessão (e o código já dado) dos outros.
    await supabase.auth.signOut({ scope: "local" });
    router.push("/login");
    router.refresh();
  }

  const inicial = email ? email[0].toUpperCase() : "U";

  return (
    <header className="print:hidden h-14 shrink-0 border-b border-border bg-surface-1/80 backdrop-blur-sm flex items-center gap-4 px-4 sm:px-6 sticky top-0 z-10">
      <button
        onClick={alternarSidebar}
        aria-label="Abrir menu"
        className="w-8 h-8 -ml-1 rounded-md flex items-center justify-center text-text-secondary hover:bg-surface-2 hover:text-text-primary md:hidden shrink-0"
      >
        <Menu size={18} />
      </button>

      <div className="flex-1 min-w-0 flex items-center gap-2">
        {nomeNegocio && <span className="truncate text-sm font-semibold tracking-tight text-text-primary">{nomeNegocio}</span>}
      </div>

      <div className="shrink-0 flex items-center justify-end gap-3 sm:gap-4">
        {(operador || exigeOperador) && (
          <Link
            href="/operador"
            className="hidden sm:inline-flex items-center gap-1.5 mr-1 rounded-full border border-border px-2.5 py-1 text-xs text-text-secondary hover:bg-surface-2"
            title="Trocar quem está operando"
          >
            <UserRound size={13} className="text-accent" /> {operador ?? "Ninguém operando"} · trocar
          </Link>
        )}

        <PaletaComandos abas={abas} />

        <AlertasSino alertas={alertas} mensagens={mensagens} verVixe={verVixe} />

        <BotaoTema />

        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuAberto((v) => !v)}
            className="w-8 h-8 rounded-full bg-accent flex items-center justify-center text-accent-on text-xs font-semibold"
          >
            {inicial}
          </button>
          {menuAberto && (
            <div className="absolute right-0 mt-2 w-56 bg-surface-1 border border-border rounded-md shadow-elev-2 py-1 text-sm">
              <div className="px-3 py-2 border-b border-border">
                <div className="text-text-primary font-medium truncate">{email ?? "Usuário"}</div>
                <div className="text-text-tertiary text-xs">Conta do dono</div>
              </div>
              <Link
                href="/configuracoes"
                onClick={() => setMenuAberto(false)}
                className="flex items-center gap-2 px-3 py-2 text-text-secondary hover:bg-surface-2 hover:text-text-primary"
              >
                <Settings size={14} /> Configurações
              </Link>
              <button onClick={sair} className="w-full flex items-center gap-2 px-3 py-2 text-negative hover:bg-negative-soft text-left">
                <LogOut size={14} /> Sair
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
