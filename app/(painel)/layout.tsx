import { Suspense } from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import { TopBarReserva, TopBarServidor } from "@/components/layout/TopBarServidor";
import { SidebarMobileProvider } from "@/components/layout/SidebarMobileContext";
import { GuardaNumericos } from "@/components/ui/GuardaNumericos";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { acessoAtual } from "@/lib/supabase/acesso-servidor";
import { TODAS_AS_ABAS } from "@/lib/acesso";

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();

  // Papel e abas vêm do middleware (JWT validado + `perfis_acesso` ou o cookie assinado),
  // pelo cabeçalho interno — antes eram `getUser()` + `perfis_acesso` aqui de novo, dois
  // round-trips em série em toda navegação.
  const acesso = await acessoAtual();

  // A marcação de visita (para o painel master saber quem usa de verdade) roda DEPOIS da
  // resposta: o resultado não é usado e esperar por ela atrasava todas as navegações.
  after(async () => {
    await supabase.rpc("tocar_ultimo_acesso");
  });

  // Uso pessoal: a conta dona enxerga todas as telas; só um turno de operador restringe.
  const abasOperador = acesso?.operador && acesso.operador.id !== "dono" ? acesso.operador.abas : null;
  // Vixe saiu do menu em 2027: o sino não busca mais os avisos de WhatsApp dela.
  const veMensagens = false;
  const abasDaPessoa = TODAS_AS_ABAS.filter((a) => !abasOperador || abasOperador.includes(a));
  const operador = acesso?.operador?.nome ?? null;
  const exigeOperador = !!acesso?.exigeOperador;

  return (
    <SidebarMobileProvider>
      <GuardaNumericos />
      <div className="flex min-h-screen bg-background">
        <Sidebar abas={TODAS_AS_ABAS} abasOperador={abasOperador} />
        <div className="flex-1 flex flex-col min-w-0">
          {/* Os dados do cabeçalho chegam em streaming: a página não espera por eles. */}
          <Suspense fallback={<TopBarReserva abas={abasDaPessoa} operador={operador} exigeOperador={exigeOperador} />}>
            <TopBarServidor abas={abasDaPessoa} veMensagens={veMensagens} operador={operador} exigeOperador={exigeOperador} />
          </Suspense>
          <main className="flex-1 px-4 py-5 sm:px-8 sm:py-7 print:p-0 max-w-[1600px] w-full mx-auto">{children}</main>
        </div>
      </div>
    </SidebarMobileProvider>
  );
}
