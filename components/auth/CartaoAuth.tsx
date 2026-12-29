import type { ReactNode } from "react";
import { BotaoTema } from "@/components/layout/BotaoTema";

/**
 * Casca das telas de autenticação (entrar, código do app, recuperar e redefinir senha).
 *
 * Inspiração: telas de entrada de fintech (Mercury, Stripe). À esquerda, o formulário sem
 * moldura, com bastante respiro; à direita (só em tela grande), um painel escuro com o
 * brilho em gradiente e uma prévia abstrata do painel. Nada de número de verdade na prévia:
 * é decoração, e a tela de login é pública.
 */
export function CartaoAuth({ titulo, descricao, children, rodape }: { titulo: string; descricao?: string; children: ReactNode; rodape?: ReactNode }) {
  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] bg-surface-1">
      <main className="relative flex flex-col px-6 sm:px-12 xl:px-20 py-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span aria-hidden className="grid place-items-center w-8 h-8 rounded-lg bg-accent text-accent-on font-semibold shadow-elev-1">
              S
            </span>
            <span className="font-semibold tracking-tight text-text-primary">Sertão</span>
          </div>
          <BotaoTema />
        </div>

        <div className="flex-1 flex items-center">
          <div className="w-full max-w-[380px] py-12">
            <h1 className="text-[1.75rem] font-semibold tracking-[-0.02em] text-text-primary">{titulo}</h1>
            {descricao ? <p className="mt-2 text-[0.9375rem] text-text-secondary leading-relaxed">{descricao}</p> : null}
            <div className="mt-8 [&_input:not([type=checkbox])]:h-11 [&_input]:text-[0.9375rem] [&_button]:h-11 [&_label]:mb-4 [&_label]:block">{children}</div>
            {rodape && <div className="mt-10 text-xs text-text-tertiary">{rodape}</div>}
          </div>
        </div>

        <p className="text-xs text-text-tertiary">Acesso restrito ao dono da empresa.</p>
      </main>

      <aside aria-hidden className="relative hidden lg:block overflow-hidden bg-marca-fundo m-3 rounded-2xl">
        <Brilho />
        <div className="relative h-full flex flex-col justify-between p-12 xl:p-16 text-marca-texto">
          <div className="max-w-md">
            <p className="text-sm font-medium text-marca-sol">Gestão da empresa · 2027</p>
            <p className="mt-4 text-[2.5rem] leading-[1.1] font-semibold tracking-[-0.03em]">Resultado, caixa e operação. Em um lugar só.</p>
          </div>
          <PreviaPainel />
        </div>
      </aside>
    </div>
  );
}

/** Gradiente "líquido" de fundo: três manchas desfocadas em tons da marca. */
function Brilho() {
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute -top-40 -right-24 w-[34rem] h-[34rem] rounded-full bg-accent opacity-40 blur-[120px]" />
      <div className="absolute top-1/3 -left-32 w-[28rem] h-[28rem] rounded-full bg-marca-sol opacity-20 blur-[120px]" />
      <div className="absolute -bottom-40 right-10 w-[30rem] h-[30rem] rounded-full opacity-20 blur-[140px]" style={{ background: "var(--grafico-2)" }} />
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{ backgroundImage: "linear-gradient(var(--marca-texto) 1px, transparent 1px), linear-gradient(90deg, var(--marca-texto) 1px, transparent 1px)", backgroundSize: "48px 48px" }}
      />
    </div>
  );
}

/** Prévia abstrata (sem dados): três indicadores e um gráfico de barras em vidro fosco. */
function PreviaPainel() {
  const barras = [38, 52, 44, 61, 57, 70, 64, 78, 72, 86, 80, 92];
  return (
    <div className="rounded-xl border border-marca-borda bg-marca-realce/70 backdrop-blur-md p-6 shadow-elev-3 max-w-xl">
      <div className="grid grid-cols-3 gap-4">
        {["Faturamento", "Lucro líquido", "Margem"].map((r) => (
          <div key={r}>
            <div className="text-xs text-marca-texto-suave">{r}</div>
            <div className="mt-2 h-5 w-24 rounded bg-marca-texto/15" />
          </div>
        ))}
      </div>
      <div className="mt-6 flex items-end gap-2 h-32">
        {barras.map((h, i) => (
          <div key={i} className="flex-1 rounded-t bg-gradient-to-t from-accent/50 to-marca-sol/80" style={{ height: `${h}%` }} />
        ))}
      </div>
    </div>
  );
}

/**
 * Mensagem de erro do formulário. `role="alert"` é o que faz o leitor de tela anunciar o
 * problema — antes o erro aparecia só visualmente e era silencioso.
 */
export function ErroAuth({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-negative mb-4">
      {children}
    </p>
  );
}
