import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { hojeIsoBrasil } from "@/lib/format";
import { painelLucroSchema } from "@/lib/validacao";
import { LucroClient } from "./LucroClient";
import { ABAS_LUCRO, type AbaLucro } from "./abas";

export const metadata: Metadata = { title: "Resultado" };

export default async function LucroPage({ searchParams }: { searchParams: Promise<{ mes?: string; aba?: string }> }) {
  const { mes, aba } = await searchParams;
  const supabase = await createClient();
  const { data: meses, error } = await supabase.from("paineis_lucro").select("mes").order("mes", { ascending: false }).limit(60);
  const lista = (meses ?? []).map((m) => m.mes as string);
  const escolhido = mes && lista.includes(mes) ? mes : lista[0];
  const { data } = escolhido ? await supabase.from("paineis_lucro").select("dados").eq("mes", escolhido).maybeSingle() : { data: null };
  // Validado de novo na leitura: a tabela aceita escrita do dono direto pelo PostgREST.
  const painel = painelLucroSchema.safeParse(data?.dados);
  // Mês anterior importado, para a comparação da Visão do mês.
  const anteriorMes = escolhido ? lista.find((m) => m < escolhido) : undefined;
  const { data: dadosAnt } = anteriorMes ? await supabase.from("paineis_lucro").select("dados").eq("mes", anteriorMes).maybeSingle() : { data: null };
  const anterior = painelLucroSchema.safeParse(dadosAnt?.dados);

  return (
    <LucroClient
      key={escolhido ?? "vazio"}
      painel={painel.success ? painel.data : null}
      anterior={anterior.success ? anterior.data : null}
      meses={lista}
      hoje={hojeIsoBrasil()}
      semMigracao={!!error}
      abaInicial={ABAS_LUCRO.some((a) => a.value === aba) ? (aba as AbaLucro) : "mes"}
    />
  );
}
